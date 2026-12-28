"""Health hub routes: the numbers behind the Health page's status cards and tabs, and relays for gap actions and the scan.

Reads come straight from the database (mounted read-only). Writes never do: each one is forwarded to TravelNet, and only
the fields the page is expected to send are passed on. ``register`` is called once from app.py, which passes in its own
helpers so this file needs nothing from app.py at import time. The shared review queue routes live in finance_hub.py and
already take ``?domain=health``.

    GET  /api/hub/health                    readiness cards and the Today numbers in one call
    GET  /api/health/trends                 sleep, steps, exercise and heart rate per day (``?days=14``)
    GET  /api/health/body                   recent workouts, workout totals by type, mood entries
    GET  /api/health/sources                last data per source and per metric
    GET  /api/health/gaps                   gap events (relay; ``?status=open|confirmed|resolved|unrecoverable``)
    POST /api/health/gaps/<id>/exported     check off a manual export (relay)
    POST /api/health/gaps/<id>/dismiss      mark a gap unrecoverable (relay, optional ``note``)
    POST /api/health/scan                   run TravelNet's Health review finders now (relay)

Days are in the current trip time zone (the latest ``transition_timezone`` row, UTC if there is none), so "today" and
"last night" follow where you are rather than UTC.
"""

from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from flask import jsonify, request  # type: ignore

from plain_errors import plain

TREND_DAYS = 14
TREND_MAX_DAYS = 60
WORKOUTS_LIST = 40
MOOD_LIST = 30
GAP_STATUSES = ("open", "confirmed", "resolved", "unrecoverable")
OPEN_STATUSES = ("open", "confirmed")
ASLEEP = "stage != 'Awake'"


def _iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))


def _rows(conn, sql, args=()):
    return [dict(r) for r in conn.execute(sql, args).fetchall()]


def current_tz(conn, table_exists) -> ZoneInfo:
    """The time zone the trip is in now, from the latest timezone transition; UTC when unknown."""
    if table_exists(conn, "transition_timezone"):
        r = conn.execute("SELECT to_tz FROM transition_timezone ORDER BY transitioned_at DESC LIMIT 1").fetchone()
        if r and r[0]:
            try:
                return ZoneInfo(r[0])
            except Exception:  # unknown zone name: fall back
                pass
    return ZoneInfo("UTC")


def local_midnight_utc(now: datetime, tz: ZoneInfo, days_back: int = 0) -> str:
    """UTC timestamp of local midnight, ``days_back`` days before today."""
    local = now.astimezone(tz).replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=days_back)
    return _iso(local.astimezone(timezone.utc))


def _offset_seconds(now: datetime, tz: ZoneInfo) -> int:
    return int(now.astimezone(tz).utcoffset().total_seconds())


def _sleep_issues(conn) -> dict:
    """Nights the owner said the watch only partly recorded, {local date the night ended: issue}. Their totals are
    unknown, not low. TravelNet's ``sleep_night_labels`` view holds the answers; empty before it exists."""
    if not conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'view' AND name = 'sleep_night_labels'").fetchone():
        return {}
    return {r["night"]: r["issue"] for r in conn.execute(
        "SELECT night, issue FROM sleep_night_labels WHERE issue IN ('watch_died', 'watch_off')")}


def _explained_gaps(conn, tz: ZoneInfo, now: datetime) -> int:
    """Open critical watch gaps that a flagged night accounts for: they began on the night's date or in the two days
    before it, and that night was in the last three days. Older than that, an open gap is its own problem again."""
    today = now.astimezone(tz).date()
    nights = [d for d in (date.fromisoformat(n) for n in _sleep_issues(conn)) if 0 <= (today - d).days <= 3]
    if not nights:
        return 0
    starts = [_parse(r["window_start"]).astimezone(tz).date() for r in conn.execute(
        "SELECT window_start FROM health_gap_events WHERE critical = 1 AND status IN ('open', 'confirmed') "
        "AND group_key = 'watch_vitals'")]
    return sum(any(0 <= (night - start).days <= 2 for night in nights) for start in starts)


def _sleep_night(conn, has, end_before: str | None = None):
    """The most recent sleep session: asleep hours by stage, from the latest end back through a 16-hour window."""
    if not has("health_sleep"):
        return None
    where = "WHERE end_ts <= ?" if end_before else ""
    args = (end_before,) if end_before else ()
    last = conn.execute(f"SELECT MAX(end_ts) FROM health_sleep {where}", args).fetchone()[0]
    if not last:
        return None
    start = _iso(_parse(last) - timedelta(hours=16))
    rows = _rows(conn, f"SELECT stage, SUM(duration_hr) AS hours, MIN(start_ts) AS first FROM health_sleep "
                       f"WHERE start_ts >= ? AND end_ts <= ? GROUP BY stage", (start, last))
    asleep = [r for r in rows if r["stage"] != "Awake"]
    if not asleep:
        return None
    return {
        "ended": last, "started": min(r["first"] for r in asleep),
        "hours": round(sum(r["hours"] or 0 for r in asleep), 2),
        "stages": {r["stage"]: round(r["hours"] or 0, 2) for r in asleep},
    }


def build_summary(conn, table_exists, now: datetime | None = None) -> dict:
    """Everything the Health hub's status strip and Today tab show. Tolerates tables that do not exist yet."""
    now = now or datetime.now(timezone.utc)
    has = lambda t: table_exists(conn, t)  # noqa: E731
    tz = current_tz(conn, table_exists)
    today = local_midnight_utc(now, tz)
    week = _iso(now - timedelta(days=7))
    out: dict = {"generated_at": _iso(now), "timezone": str(tz)}

    # newest data per stream
    latest = {"heart_rate": None, "quantity": None, "sleep": None, "workout": None, "mood": None}
    if has("health_heart_rate"):
        latest["heart_rate"] = conn.execute("SELECT MAX(timestamp) FROM health_heart_rate").fetchone()[0]
    if has("health_quantity"):
        latest["quantity"] = conn.execute("SELECT MAX(timestamp) FROM health_quantity").fetchone()[0]
    if has("health_sleep"):
        latest["sleep"] = conn.execute("SELECT MAX(end_ts) FROM health_sleep").fetchone()[0]
    if has("workouts"):
        latest["workout"] = conn.execute("SELECT MAX(start_ts) FROM workouts").fetchone()[0]
    if has("state_of_mind"):
        latest["mood"] = conn.execute("SELECT MAX(start_ts) FROM state_of_mind").fetchone()[0]
    out["latest"] = latest

    # gaps
    gaps = {"open": 0, "confirmed": 0, "resolved": 0, "unrecoverable": 0, "critical_open": 0, "oldest_open": None}
    if has("health_gap_events"):
        for r in conn.execute("SELECT status, COUNT(*) AS n FROM health_gap_events GROUP BY status"):
            if r["status"] in gaps:
                gaps[r["status"]] = r["n"]
        gaps["critical_open"] = conn.execute(
            "SELECT COUNT(*) FROM health_gap_events WHERE critical = 1 AND status IN ('open', 'confirmed')").fetchone()[0]
        gaps["oldest_open"] = conn.execute(
            "SELECT MIN(window_start) FROM health_gap_events WHERE status IN ('open', 'confirmed')").fetchone()[0]
        gaps["explained"] = _explained_gaps(conn, tz, now)
        gaps["critical_open"] -= gaps["explained"]        # still open and listed, but not a reason to turn the card red
    out["gaps"] = gaps

    # today
    t = {"steps": 0, "steps_avg_7d": 0, "heart_rate": None, "resting_hr": None, "sleep": None}
    if has("health_quantity"):
        t["steps"] = round(conn.execute(
            "SELECT COALESCE(SUM(value), 0) FROM health_quantity WHERE metric = 'Step Count' AND timestamp >= ?", (today,)).fetchone()[0])
        prior = conn.execute(
            "SELECT COALESCE(SUM(value), 0) FROM health_quantity WHERE metric = 'Step Count' AND timestamp >= ? AND timestamp < ?",
            (local_midnight_utc(now, tz, 7), today)).fetchone()[0]
        t["steps_avg_7d"] = round(prior / 7)
        r = conn.execute("SELECT value, timestamp FROM health_quantity WHERE metric = 'Resting Heart Rate' "
                         "ORDER BY timestamp DESC LIMIT 1").fetchone()
        t["resting_hr"] = dict(r) if r else None
    if has("health_heart_rate"):
        r = conn.execute("SELECT MIN(min_bpm) AS lo, ROUND(AVG(avg_bpm)) AS avg, MAX(max_bpm) AS hi, COUNT(*) AS n "
                         "FROM health_heart_rate WHERE timestamp >= ?", (today,)).fetchone()
        t["heart_rate"] = dict(r) if r and r["n"] else None
    t["sleep"] = _sleep_night(conn, has)
    if t["sleep"]:
        night = _parse(t["sleep"]["ended"]).astimezone(tz).date().isoformat()
        t["sleep"]["issue"] = _sleep_issues(conn).get(night)
    out["today"] = t

    # workouts and mood
    w = {"week_count": 0, "week_minutes": 0, "last": None}
    if has("workouts"):
        r = conn.execute("SELECT COUNT(*) AS n, COALESCE(SUM(duration_s), 0) AS secs FROM workouts WHERE start_ts >= ?", (week,)).fetchone()
        w["week_count"], w["week_minutes"] = r["n"], round(r["secs"] / 60)
        last = conn.execute("SELECT name, start_ts, duration_s, distance_m FROM workouts ORDER BY start_ts DESC LIMIT 1").fetchone()
        w["last"] = dict(last) if last else None
    out["workouts"] = w
    mood = {"last": None, "avg_14d": None}
    if has("state_of_mind"):
        last = conn.execute("SELECT kind, valence, classification, start_ts FROM state_of_mind ORDER BY start_ts DESC LIMIT 1").fetchone()
        mood["last"] = dict(last) if last else None
        avg = conn.execute("SELECT AVG(valence) FROM state_of_mind WHERE start_ts >= ?", (_iso(now - timedelta(days=14)),)).fetchone()[0]
        mood["avg_14d"] = round(avg, 2) if avg is not None else None
    out["mood"] = mood

    queue = {"total": 0, "kinds": {}}
    if has("review_queue"):
        for r in conn.execute("SELECT kind, COUNT(*) AS n FROM review_queue WHERE domain = 'health' AND status = 'open' GROUP BY kind"):
            queue["kinds"][r["kind"]] = r["n"]
            queue["total"] += r["n"]
    out["queue"] = queue
    return out


def build_trends(conn, table_exists, days: int = TREND_DAYS, now: datetime | None = None) -> dict:
    """One row per local day for the last ``days`` days: sleep, steps, exercise minutes, average and resting heart rate."""
    now = now or datetime.now(timezone.utc)
    has = lambda t: table_exists(conn, t)  # noqa: E731
    days = max(1, min(int(days), TREND_MAX_DAYS))
    tz = current_tz(conn, table_exists)
    offset = _offset_seconds(now, tz)
    since = local_midnight_utc(now, tz, days - 1)
    today_local = now.astimezone(tz).date()
    series = {(today_local - timedelta(days=i)).isoformat(): {"day": (today_local - timedelta(days=i)).isoformat()}
              for i in range(days)}

    def fill(sql, args, fields):
        for r in conn.execute(sql, args):
            row = series.get(r["day"])
            if row is not None:
                for f in fields:
                    row[f] = r[f]

    day = f"date(datetime(timestamp, '{offset:+d} seconds'))"
    if has("health_quantity"):
        fill(f"SELECT {day} AS day, ROUND(SUM(value)) AS steps FROM health_quantity WHERE metric = 'Step Count' AND timestamp >= ? GROUP BY 1",
             (since,), ("steps",))
        fill(f"SELECT {day} AS day, ROUND(SUM(value)) AS exercise_min FROM health_quantity WHERE metric = 'Apple Exercise Time' AND timestamp >= ? GROUP BY 1",
             (since,), ("exercise_min",))
        fill(f"SELECT {day} AS day, ROUND(AVG(value), 1) AS resting_hr FROM health_quantity WHERE metric = 'Resting Heart Rate' AND timestamp >= ? GROUP BY 1",
             (since,), ("resting_hr",))
    if has("health_heart_rate"):
        fill(f"SELECT {day} AS day, ROUND(AVG(avg_bpm), 1) AS avg_hr FROM health_heart_rate WHERE timestamp >= ? GROUP BY 1",
             (since,), ("avg_hr",))
    if has("health_sleep"):
        sleep_day = f"date(datetime(end_ts, '{offset:+d} seconds'))"
        stage_rows = conn.execute(
            f"SELECT {sleep_day} AS day, stage, SUM(duration_hr) AS h FROM health_sleep WHERE end_ts >= ? AND {ASLEEP} GROUP BY 1, 2", (since,))
        for r in stage_rows:
            row = series.get(r["day"])
            if row is not None:
                row["sleep_h"] = round(row.get("sleep_h", 0) + (r["h"] or 0), 2)
                key = {"Deep": "deep_h", "REM": "rem_h", "Core": "core_h"}.get(r["stage"])
                if key:
                    row[key] = round(row.get(key, 0) + (r["h"] or 0), 2)
        for night, issue in _sleep_issues(conn).items():    # a partly recorded night is left out, not drawn as short
            if night in series:
                for key in ("sleep_h", "deep_h", "rem_h", "core_h"):
                    series[night].pop(key, None)
                series[night]["sleep_issue"] = issue
    return {"days": [series[k] for k in sorted(series)], "timezone": str(tz)}


def build_body(conn, table_exists, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    has = lambda t: table_exists(conn, t)  # noqa: E731
    out: dict = {"workouts": [], "types": [], "mood": [], "mood_avg_14d": None}
    if has("workouts"):
        out["workouts"] = _rows(
            conn, "SELECT id, name, start_ts, duration_s, is_indoor, distance_m, active_energy_kcal, hr_avg, hr_max FROM workouts "
                  "ORDER BY start_ts DESC LIMIT ?", (WORKOUTS_LIST,))
        out["types"] = _rows(
            conn, "SELECT name, COUNT(*) AS n, ROUND(SUM(duration_s) / 60.0) AS minutes, ROUND(SUM(COALESCE(distance_m, 0)) / 1000.0, 1) AS km "
                  "FROM workouts WHERE start_ts >= ? GROUP BY name ORDER BY minutes DESC", (_iso(now - timedelta(days=30)),))
    if has("state_of_mind"):
        labels = {}
        if has("mood_labels"):
            for r in conn.execute("SELECT som_id, label FROM mood_labels"):
                labels.setdefault(r["som_id"], []).append(r["label"])
        for r in _rows(conn, "SELECT id, kind, start_ts, valence, classification FROM state_of_mind ORDER BY start_ts DESC LIMIT ?", (MOOD_LIST,)):
            r["labels"] = labels.get(r["id"], [])
            out["mood"].append(r)
        avg = conn.execute("SELECT AVG(valence) FROM state_of_mind WHERE start_ts >= ?", (_iso(now - timedelta(days=14)),)).fetchone()[0]
        out["mood_avg_14d"] = round(avg, 2) if avg is not None else None
    return out


def build_sources(conn, table_exists) -> dict:
    """Last data per source (a watch, a phone) and per metric, with row counts."""
    has = lambda t: table_exists(conn, t)  # noqa: E731
    sources: dict[str, dict] = {}

    def add(rows):
        for r in rows:
            name = r["source"] or "Unlabelled"
            s = sources.setdefault(name, {"source": name, "rows": 0, "last": None, "streams": []})
            s["rows"] += r["n"]
            if r["last"] and (s["last"] is None or r["last"] > s["last"]):
                s["last"] = r["last"]
            s["streams"].append(r["stream"])

    if has("health_quantity"):
        add(_rows(conn, "SELECT source, COUNT(*) AS n, MAX(timestamp) AS last, 'measurements' AS stream FROM health_quantity GROUP BY source"))
    if has("health_heart_rate"):
        add(_rows(conn, "SELECT source, COUNT(*) AS n, MAX(timestamp) AS last, 'heart rate' AS stream FROM health_heart_rate GROUP BY source"))
    if has("health_sleep"):
        add(_rows(conn, "SELECT source, COUNT(*) AS n, MAX(end_ts) AS last, 'sleep' AS stream FROM health_sleep GROUP BY source"))
    metrics = _rows(conn, "SELECT metric, unit, COUNT(*) AS n, MAX(timestamp) AS last FROM health_quantity GROUP BY metric, unit "
                          "ORDER BY last DESC") if has("health_quantity") else []
    return {"sources": sorted(sources.values(), key=lambda s: s["last"] or "", reverse=True), "metrics": metrics}


def register(app, *, get_db, table_exists, login_required, relay):
    """Add the Health hub routes to ``app``. ``relay(method, path, params=None, json_body=None)`` forwards to TravelNet."""

    def _db_json(fn):
        try:
            conn = get_db()
            try:
                return jsonify(fn(conn))
            finally:
                conn.close()
        except Exception as e:  # a failed read must not crash the page
            return jsonify({"error": plain(e)}), 500

    @app.route("/api/hub/health")
    @login_required
    def hub_health_summary():
        return _db_json(lambda c: build_summary(c, table_exists))

    @app.route("/api/health/trends")
    @login_required
    def health_trends():
        try:
            days = int(request.args.get("days", TREND_DAYS))
        except ValueError:
            days = TREND_DAYS
        return _db_json(lambda c: build_trends(c, table_exists, days))

    @app.route("/api/health/body")
    @login_required
    def health_body():
        return _db_json(lambda c: build_body(c, table_exists))

    @app.route("/api/health/sources")
    @login_required
    def health_sources():
        return _db_json(lambda c: build_sources(c, table_exists))

    @app.route("/api/health/gaps")
    @login_required
    def health_gaps_list():
        status = request.args.get("status")
        if status and status not in GAP_STATUSES:
            return jsonify({"error": "Unknown status"}), 400
        return relay("GET", "/metadata/health-gaps", params={"status": status})

    @app.route("/api/health/gaps/<int:event_id>/exported", methods=["POST"])
    @login_required
    def health_gap_exported(event_id):
        return relay("POST", f"/metadata/health-gaps/{event_id}/exported")

    @app.route("/api/health/gaps/<int:event_id>/dismiss", methods=["POST"])
    @login_required
    def health_gap_dismiss(event_id):
        body = request.get_json(silent=True) or {}
        note = body.get("note")
        return relay("POST", f"/metadata/health-gaps/{event_id}/dismiss",
                     json_body={"note": str(note)[:500]} if note else {})

    @app.route("/api/health/scan", methods=["POST"])
    @login_required
    def health_scan():
        return relay("POST", "/upload/review-queue/scan/health")
