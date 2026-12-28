"""Location hub routes: the numbers behind the Location page's status cards, Trips and Data quality tabs.

Reads come straight from the database (mounted read-only). The one write, "Scan now", is forwarded to TravelNet.
``register`` is called once from app.py, which passes in its own helpers so this file needs nothing from app.py at
import time. The shared review queue routes live in finance_hub.py and already take ``?domain=location``.

    GET  /api/hub/location          readiness cards and stats in one call
    GET  /api/location/trips        countries, flights and timezone changes
    GET  /api/location/quality      gaps with a likely reason, daily counts, source mix, noise flags, geocode backlog
    POST /api/location/scan         run TravelNet's Location review finders now (relay)
    GET  /api/location/coverage     grid squares ever visited inside the map's bounds, coarser when zoomed out
"""

import math
from bisect import bisect_left, bisect_right
from datetime import datetime, timedelta, timezone

from flask import jsonify, request  # type: ignore

DISTANCE_DAYS = 7
GAP_DAYS = 14
GAP_HOURS = 3.0           # a silence longer than this is listed as a gap
QUALITY_DAYS = 30
MAX_ACCURACY_M = 100.0    # fixes less precise than this are left out of distances
MAX_SPEED_MS = 300.0      # hops faster than a jet are bad fixes, left out of distances
MIN_HOP_M = 10.0          # sub-10 m hops are GPS wobble while standing still
LOW_BATTERY = 5
# The grid of TravelNet's ml_cell_days (ml/location/novelty/model.py): about 100 m squares.
CELL_DEG = 0.0009
MIN_SQUARE_PX = 8         # coverage squares are merged until they are at least this wide on screen
MAX_MERGE = 4096
METRES_PER_PX_ZOOM0 = 78_271.5    # MapLibre (512 px tiles) at the equator


def _iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))


def _haversine_m(lat1, lon1, lat2, lon2) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * 6_371_000 * math.asin(math.sqrt(a))


def _rows(conn, sql, args=()):
    return [dict(r) for r in conn.execute(sql, args).fetchall()]


_TINY_DEG = MIN_HOP_M / 111_320 / 2     # a step this small in both axes cannot reach MIN_HOP_M, so skip the trig


def distance_km(points, split_ts: str | None = None):
    """Path length in km over (timestamp, lat, lon) points in time order, skipping wobble and impossible hops.

    With ``split_ts`` it returns (whole path, path from the first point at or after split_ts), in one pass.
    """
    total = since = 0.0
    prev = None
    for ts, lat, lon in points:
        t = datetime.fromisoformat(ts[:-1] if ts.endswith("Z") else ts).replace(tzinfo=None)   # all UTC, so naive is fine
        if prev is not None and (abs(lat - prev[1]) > _TINY_DEG or abs(lon - prev[2]) > _TINY_DEG):
            metres = _haversine_m(prev[1], prev[2], lat, lon)
            seconds = (t - prev[0]).total_seconds()
            if metres >= MIN_HOP_M and seconds > 0 and metres / seconds <= MAX_SPEED_MS:
                total += metres
                if split_ts is not None and ts >= split_ts and prev[3] >= split_ts:
                    since += metres
        prev = (t, lat, lon, ts)
    if split_ts is None:
        return round(total / 1000, 1)
    return round(total / 1000, 1), round(since / 1000, 1)


def _latest_fix(conn, has):
    best = None
    if has("location_overland"):
        r = conn.execute("SELECT 'overland' AS source, timestamp, latitude, longitude, battery_level AS battery "
                         "FROM location_overland ORDER BY timestamp DESC LIMIT 1").fetchone()
        best = dict(r) if r else None
    if has("location_shortcuts"):
        r = conn.execute("SELECT 'shortcuts' AS source, timestamp, latitude, longitude, battery "
                         "FROM location_shortcuts ORDER BY timestamp DESC LIMIT 1").fetchone()
        if r and (best is None or r["timestamp"] > best["timestamp"]):
            best = dict(r)
    if best and best["source"] == "overland" and best["battery"] is not None and best["battery"] <= 1:
        best["battery"] = round(best["battery"] * 100)      # Overland reports 0-1, Shortcuts 0-100
    return best


def _count_since(conn, has, since):
    out = {}
    for src, table in (("overland", "location_overland"), ("shortcuts", "location_shortcuts")):
        out[src] = conn.execute(f"SELECT COUNT(*) FROM {table} WHERE timestamp >= ?", (since,)).fetchone()[0] if has(table) else 0
    return out


def build_summary(conn, table_exists, now: datetime | None = None) -> dict:
    """Everything the Location hub's status strip and stat tiles show. Tolerates tables that do not exist yet."""
    now = now or datetime.now(timezone.utc)
    has = lambda t: table_exists(conn, t)  # noqa: E731
    today = now.strftime("%Y-%m-%dT00:00:00Z")
    out: dict = {"generated_at": _iso(now)}

    out["latest"] = _latest_fix(conn, has)
    today_counts = _count_since(conn, has, today)
    out["points_today"] = {**today_counts, "total": sum(today_counts.values())}
    week_counts = _count_since(conn, has, _iso(now - timedelta(days=7)))
    out["source_mix_7d"] = week_counts

    out["geocode_backlog"] = (
        conn.execute("SELECT COUNT(*) FROM places WHERE (geocoded_at IS NULL OR raw_json IS NULL) AND lat_snap IS NOT NULL").fetchone()[0]
        if has("places") else 0)

    country = None
    if has("country_transitions"):
        r = conn.execute("SELECT country_code, country, entered_at, departed_at FROM country_transitions "
                         "ORDER BY entered_at DESC LIMIT 1").fetchone()
        if r:
            country = dict(r)
            country["days"] = max(0, (now - _parse(r["entered_at"])).days)
    out["country"] = country
    tz = conn.execute("SELECT to_tz, transitioned_at FROM transition_timezone ORDER BY transitioned_at DESC LIMIT 1").fetchone() \
        if has("transition_timezone") else None
    out["timezone"] = dict(tz) if tz else None

    km_today = km_week = 0.0
    if has("location_overland"):
        noise = "AND NOT EXISTS (SELECT 1 FROM location_noise n WHERE n.overland_id = o.id)" if has("location_noise") else ""
        pts = [(r[0], r[1], r[2]) for r in conn.execute(
            f"SELECT o.timestamp, o.latitude, o.longitude FROM location_overland o WHERE o.timestamp >= ? "
            f"AND COALESCE(o.horizontal_accuracy, 0) <= ? {noise} ORDER BY o.timestamp",
            (_iso(now - timedelta(days=DISTANCE_DAYS)), MAX_ACCURACY_M)).fetchall()]
        km_week, km_today = distance_km(pts, today)
    out["distance_km"] = {"today": km_today, "week": km_week, "days": DISTANCE_DAYS}

    places = {"known": 0, "unnamed": 0, "visited_30d": 0, "current": None}
    if has("known_places"):
        places["known"] = conn.execute("SELECT COUNT(*) FROM known_places WHERE deleted_at IS NULL AND merged_into IS NULL").fetchone()[0]
        places["unnamed"] = conn.execute(
            "SELECT COUNT(*) FROM known_places WHERE deleted_at IS NULL AND merged_into IS NULL "
            "AND (label IS NULL OR TRIM(label) = '') AND visit_count >= 1").fetchone()[0]
    if has("place_visits"):
        places["visited_30d"] = conn.execute(
            "SELECT COUNT(DISTINCT known_place_id) FROM place_visits WHERE superseded_by IS NULL AND arrived_at >= ?",
            (_iso(now - timedelta(days=30)),)).fetchone()[0]
        if has("known_places"):
            cur = conn.execute(
                "SELECT k.id, k.label, v.arrived_at FROM place_visits v JOIN known_places k ON k.id = v.known_place_id "
                "WHERE v.departed_at IS NULL AND v.superseded_by IS NULL ORDER BY v.arrived_at DESC LIMIT 1").fetchone()
            places["current"] = dict(cur) if cur else None
    out["places"] = places

    queue = {"total": 0, "kinds": {}}
    if has("review_queue"):
        for r in conn.execute("SELECT kind, COUNT(*) AS n FROM review_queue WHERE domain = 'location' AND status = 'open' "
                              "GROUP BY kind"):
            queue["kinds"][r["kind"]] = r["n"]
            queue["total"] += r["n"]
    out["queue"] = queue
    return out


def build_trips(conn, table_exists, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    has = lambda t: table_exists(conn, t)  # noqa: E731
    countries = []
    if has("country_transitions"):
        for r in _rows(conn, "SELECT id, country_code, country, entered_at, departed_at FROM country_transitions "
                             "ORDER BY entered_at DESC"):
            end = _parse(r["departed_at"]) if r["departed_at"] else now
            r["days"] = max(0, (end - _parse(r["entered_at"])).days)
            r["current"] = r["departed_at"] is None
            countries.append(r)
    flights = _rows(conn, "SELECT id, origin_iata, destination_iata, origin_city, destination_city, departed_at, arrived_at, "
                          "duration_mins, distance_km, airline FROM flights ORDER BY departed_at DESC") if has("flights") else []
    timezones = _rows(conn, "SELECT transitioned_at, from_tz, to_tz, to_offset FROM transition_timezone "
                            "ORDER BY transitioned_at DESC LIMIT 20") if has("transition_timezone") else []
    return {"countries": countries, "flights": flights, "timezones": timezones,
            "flight_km": round(sum(f["distance_km"] or 0 for f in flights))}


def _gap_reason(gap, flights, annotations):
    for f in flights:
        if f["departed_at"] <= gap["end"] and gap["start"] <= f["arrived_at"]:
            return "In flight"
    for a in annotations:
        if a["start_ts"] <= gap["end"] and gap["start"] <= a["end_ts"]:
            return a["reason"]
    b = gap["battery"]
    if b is not None and b <= LOW_BATTERY:
        return "Battery was low at the last fix"
    return "Unknown"


def build_quality(conn, table_exists, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    has = lambda t: table_exists(conn, t)  # noqa: E731
    since_gap = _iso(now - timedelta(days=GAP_DAYS))
    since_q = _iso(now - timedelta(days=QUALITY_DAYS))

    fixes = []
    if has("location_overland"):
        fixes += [(r[0], r[1] * 100 if r[1] is not None and r[1] <= 1 else r[1]) for r in conn.execute(
            "SELECT timestamp, battery_level FROM location_overland WHERE timestamp >= ?", (since_gap,))]
    if has("location_shortcuts"):
        fixes += [(r[0], r[1]) for r in conn.execute("SELECT timestamp, battery FROM location_shortcuts WHERE timestamp >= ?", (since_gap,))]
    fixes.sort()
    flights = _rows(conn, "SELECT departed_at, arrived_at FROM flights WHERE arrived_at >= ?", (since_gap,)) if has("flights") else []
    notes = _rows(conn, "SELECT start_ts, end_ts, reason FROM gap_annotations WHERE end_ts >= ?", (since_gap,)) if has("gap_annotations") else []
    gaps = []
    for (t0, b0), (t1, _b1) in zip(fixes, fixes[1:]):
        hours = (_parse(t1) - _parse(t0)).total_seconds() / 3600
        if hours >= GAP_HOURS:
            g = {"start": t0, "end": t1, "hours": round(hours, 1), "battery": b0}
            g["reason"] = _gap_reason(g, flights, notes)
            gaps.append(g)
    gaps.sort(key=lambda g: g["start"], reverse=True)

    daily: dict[str, dict] = {}
    for src, table in (("overland", "location_overland"), ("shortcuts", "location_shortcuts")):
        if has(table):
            for r in conn.execute(f"SELECT substr(timestamp, 1, 10) AS day, COUNT(*) AS n FROM {table} "
                                  "WHERE timestamp >= ? GROUP BY 1", (since_q,)):
                daily.setdefault(r["day"], {"day": r["day"], "overland": 0, "shortcuts": 0})[src] = r["n"]
    noise = {"total": 0, "by_reason": []}
    if has("location_noise"):
        noise["by_reason"] = _rows(conn, "SELECT tier, reason, COUNT(*) AS n FROM location_noise WHERE flagged_at >= ? "
                                         "GROUP BY tier, reason ORDER BY n DESC", (since_q,))
        noise["total"] = sum(r["n"] for r in noise["by_reason"])
    unnamed = _rows(
        conn,
        "SELECT k.id, k.visit_count, k.total_time_mins, k.last_visited, "
        "COALESCE(NULLIF(p.locality, ''), NULLIF(p.city, ''), NULLIF(p.suburb, ''), p.country) AS near "
        "FROM known_places k LEFT JOIN places p ON p.id = k.place_id "
        "WHERE k.deleted_at IS NULL AND k.merged_into IS NULL AND (k.label IS NULL OR TRIM(k.label) = '') AND k.visit_count >= 1 "
        "ORDER BY k.visit_count DESC LIMIT 20") if has("known_places") else []
    return {
        "gap_hours": GAP_HOURS, "gap_days": GAP_DAYS, "quality_days": QUALITY_DAYS,
        "gaps": gaps[:50], "gap_total_hours": round(sum(g["hours"] for g in gaps), 1),
        "daily": sorted(daily.values(), key=lambda d: d["day"]),
        "noise": noise, "unnamed_places": unnamed,
        "geocode_backlog": conn.execute(
            "SELECT COUNT(*) FROM places WHERE (geocoded_at IS NULL OR raw_json IS NULL) AND lat_snap IS NOT NULL").fetchone()[0]
        if has("places") else 0,
    }


def _lon_step(lat_j: int, k: int) -> float:
    """Degrees of longitude across a square in row ``lat_j`` of the grid merged ``k`` times."""
    return CELL_DEG * k / max(math.cos(math.radians((lat_j + 0.5) * CELL_DEG * k)), 0.01)


def merge_factor(zoom: float, lat: float) -> int:
    """How many grid squares wide a drawn square is (a power of two), so it stays visible at this zoom."""
    metres_per_px = METRES_PER_PX_ZOOM0 * max(math.cos(math.radians(lat)), 0.01) / 2 ** zoom
    k = 1
    while k < MAX_MERGE and CELL_DEG * 111_320 * k / metres_per_px < MIN_SQUARE_PX:
        k *= 2
    return k


_coverage_cache: dict = {}      # (database file, merge) -> (version, rows of the squares, squares), both sorted by row


def _merged_squares(conn, k: int):
    """Every square ever visited at this merge factor, worked out once and kept until ml_cell_days changes.

    The table is written by a daily job, so this is normally built once a day for each factor asked for. Its row count
    and last date are the version: a new day, a late upload or a recount changes one of them.
    """
    version = tuple(conn.execute("SELECT COUNT(*), MAX(date) FROM ml_cell_days").fetchone())
    key = (conn.execute("PRAGMA database_list").fetchone()[2], k)
    cached = _coverage_cache.get(key)
    if cached and cached[0] == version:
        return cached

    dates, placed = {}, {}              # placed: grid square -> the drawn square it falls in
    for lat_i, lon_i, date in conn.execute("SELECT lat_i, lon_i, date FROM ml_cell_days"):
        cell = (lat_i, lon_i)
        drawn = placed.get(cell)
        if drawn is None:
            lat_j = lat_i // k
            drawn = placed[cell] = (lat_j, math.floor((lon_i + 0.5) * _lon_step(lat_i, 1) / _lon_step(lat_j, k)))
        dates.setdefault(drawn, set()).add(date)

    size, rows, squares = CELL_DEG * k, [], []
    for lat_j, lon_j in sorted(dates):
        step, seen = _lon_step(lat_j, k), dates[(lat_j, lon_j)]
        rows.append(lat_j)
        squares.append([round(lon_j * step, 6), round(lat_j * size, 6), round((lon_j + 1) * step, 6),
                        round((lat_j + 1) * size, 6), len(seen), min(seen), max(seen)])
    _coverage_cache[key] = built = (version, rows, squares)
    return built


def build_coverage(conn, table_exists, west: float, south: float, east: float, north: float, zoom: float) -> dict:
    """Squares ever visited that touch the bounds, as [west, south, east, north, days, first date, last date].

    The bounds may run past 180 degrees either way, as a map's do when it spans the Pacific.
    """
    south, north = max(south, -90.0), min(north, 90.0)
    k = merge_factor(zoom, (south + north) / 2)
    out = {"merge": k, "through": None, "squares": []}
    if not table_exists(conn, "ml_cell_days"):
        return out
    (_, out["through"]), rows, squares = _merged_squares(conn, k)

    size, width = CELL_DEG * k, east - west
    in_rows = squares[bisect_left(rows, math.floor(south / size)):bisect_right(rows, math.floor(north / size))]
    out["squares"] = in_rows if width >= 360 else [
        q for q in in_rows if (q[0] - west) % 360 <= width or (west - q[0]) % 360 < q[2] - q[0]]
    return out


def register(app, *, get_db, table_exists, login_required, relay):
    """Add the Location hub routes to ``app``. ``relay(method, path, params=None, json_body=None)`` forwards to TravelNet."""

    def _db_json(fn):
        try:
            conn = get_db()
            try:
                return jsonify(fn(conn))
            finally:
                conn.close()
        except Exception as e:  # a failed read must not crash the page
            return jsonify({"error": str(e)}), 500

    @app.route("/api/hub/location")
    @login_required
    def hub_location_summary():
        return _db_json(lambda c: build_summary(c, table_exists))

    @app.route("/api/location/trips")
    @login_required
    def location_trips():
        return _db_json(lambda c: build_trips(c, table_exists))

    @app.route("/api/location/quality")
    @login_required
    def location_quality():
        return _db_json(lambda c: build_quality(c, table_exists))

    @app.route("/api/location/coverage")
    @login_required
    def location_coverage():
        try:
            west, south, east, north, zoom = (float(request.args[n]) for n in ("west", "south", "east", "north", "zoom"))
        except (KeyError, ValueError):
            return jsonify({"error": "west, south, east, north and zoom are required numbers"}), 400
        if not all(map(math.isfinite, (west, south, east, north, zoom))) or south >= north or west >= east or not 0 <= zoom <= 24:
            return jsonify({"error": "bounds or zoom out of range"}), 400
        return _db_json(lambda c: build_coverage(c, table_exists, west, south, east, north, zoom))

    @app.route("/api/location/scan", methods=["POST"])
    @login_required
    def location_scan():
        return relay("POST", "/upload/review-queue/scan/location")
