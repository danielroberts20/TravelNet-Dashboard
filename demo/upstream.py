"""Stand-in for every service the real Dashboard talks to (TravelNet API, Prefect, Trevor, Watchdog).

demo_app.py replaces the `requests` module inside app.py with FakeRequests, so the real route code runs unchanged
but its upstream calls are answered here, from invented data or from the demo database. Any URL that is not
recognised raises ConnectionError, so nothing can reach the network even by accident.
"""
import copy
import json
import math
import re
import sqlite3
from datetime import date, datetime, timedelta, timezone
from urllib.parse import parse_qs, unquote, urlparse

import requests as _real  # only for its exception classes

NOW = lambda: datetime.now(timezone.utc)  # noqa: E731
ISO = lambda d: d.strftime("%Y-%m-%dT%H:%M:%S.000000+00:00")  # noqa: E731


class FakeResponse:
    def __init__(self, body, status=200, headers=None, raw=None):
        self.status_code = status
        self.ok = status < 400
        self.headers = {"Content-Type": "application/json", **(headers or {})}
        self.content = raw if raw is not None else json.dumps(body).encode()
        self.text = self.content.decode()
        self._body = body

    def json(self):
        if self._body is None:
            raise ValueError("no JSON")
        return self._body

    def raise_for_status(self):
        if not self.ok:
            raise _real.HTTPError(f"{self.status_code}", response=self)

    def iter_content(self, chunk_size=8192):
        yield self.content


# ------------------------------------------------------------------ category review (invented rows)
_REVIEW_CATEGORIES = {
    "Groceries": ["Supermarket", "Convenience Store"],
    "Food & Dining": ["Restaurant", "Cafe", "Delivery"],
    "Transportation": ["Public Transport", "Ride-share"],
}


def _review_sample():
    base = NOW().replace(hour=10, minute=0, second=0, microsecond=0)
    rows = [("Demo Market", "Groceries", "Supermarket", 0.95, -18.2), ("Demo Cafe", "Food & Dining", "Cafe", 0.72, -4.5),
            ("Demo Ferry", "Transportation", "Public Transport", 0.58, -12.0)]
    return [{"id": f"demo-review-{i + 1}", "source": "demo", "currency": "GBP", "timestamp": (base - timedelta(days=i)).isoformat(),
             "amount": a, "amount_gbp": a, "description": name, "merchant": name, "payee": None, "transaction_type": "DEBIT",
             "transaction_detail": "CARD_PAYMENT", "category": c, "sub_category": s, "confidence": conf}
            for i, (name, c, s, conf, a) in enumerate(rows)]


# ------------------------------------------------------------------ review queue (invented items)
def _action(action_id, label, needs=(), consequence="", **extra):
    return {"id": action_id, "label": label, "needs": list(needs), "defaults": {}, "consequence": consequence, "reversible": True, **extra}


def _later(consequence="Hides it for a day or a week. It returns by itself."):
    return [_action("snooze", "Snooze", ["until"], consequence, defaults={"until": "7d"}, untils=["1d", "7d"]),
            _action("ask_later", "Ask me later", consequence="Moves it to the bottom of the list without deciding.")]


def _card(item_id, domain, kind, when, headline, reason, actions, rows=(), suggestion=None, payload=None, **extra):
    """An invented card with a stored explanation, shaped like the real ones."""
    explanation = {"version": 1, "type": kind, "hash": "demo", "headline": headline, "reason": reason, "cause": None,
                   "evidence": {"table": {"columns": ["", ""], "rows": [list(r) for r in rows]}, "truncated": 0}, "context": {},
                   "actions": actions, "suggestion": suggestion or {"action": None, "confidence": "low", "reason": ""}, **extra}
    return {"id": item_id, "domain": domain, "kind": kind, "ref_key": f"demo-{item_id}", "title": headline, "status": "open",
            "resolution": None, "created_at": when.strftime("%Y-%m-%dT%H:%M:%SZ"), "resolved_at": None, "payload": payload or {},
            "severity": None, "snoozed_until": None, "deferred_at": None, "explanation": explanation}


def _location_review_items(base):
    day = (base - timedelta(days=2)).strftime("%Y-%m-%d")
    track = [[51.47, -0.45], [53.6, -8.0], [63.99, -22.62]]
    flight = {"origin_iata": "LHR", "destination_iata": "KEF", "departed_at": f"{day}T09:10", "arrived_at": f"{day}T11:05"}
    return [
        _card(103, "location", "detected_flight", base, "Did you fly from Sample City to Sample Harbour?",
              "The GPS moved 1,890 km in 1 h 55 min.",
              [_action("add_flight", "Yes, add it", consequence="Adds the flight. Reversible."),
               _action("edit_flight", "Fix details", ["flight"], "Adds the flight with your details. Reversible.", defaults=flight),
               _action("not_a_flight", "Not a flight", consequence="Nothing is added, and it is not asked again.")] + _later(),
              rows=[["From", "Sample City (LHR)"], ["Left", f"{day} 09:10"], ["To", "Sample Harbour (KEF)"], ["Landed", f"{day} 11:05"]],
              suggestion={"action": "add_flight", "confidence": "medium", "reason": "", "params": {}},
              cause={"code": "plane_speed", "text": "Only a flight moves that fast. The airports are the nearest to each end."},
              map={"circles": [], "track": track, "open": True, "points": [track[0] + ["Left"], track[-1] + ["Landed"]]}),
        _card(101, "location", "unnamed_place", base - timedelta(days=1), "An unnamed place near Sample Harbour",
              "The map has a circle here but no name yet.",
              [_action("dismiss", "Dismiss with a reason", ["reason"], "Closes this card.", reasons=["not_a_place", "other"])] + _later(),
              rows=[["Visits", "3"], ["Time there", "4 h 0 min"]], payload={"known_place_id": 2}),
        _card(104, "location", "ml_journey_mode", base - timedelta(days=2), "How did you travel from Sample Harbour to Sample Hills?",
              "A 34 km journey the model is not sure about.",
              [_action(f"mode_{m}", label, chip=True, highlight=m == "bus") for m, label in
               (("walk", "Walk"), ("bus", "Bus"), ("car", "Car"), ("train", "Train"), ("boat", "Boat"))]
              + [_action("mode_mixed", "More than one", ["modes"], chip=True,
                         options=[["walk", "Walk"], ["bus", "Bus"], ["car", "Car"], ["train", "Train"]])] + _later(),
              rows=[["Left", f"{day} 13:20"], ["Took", "48 min"], ["Model guess", "bus (46%)"]]),
        {"id": 102, "domain": "location", "kind": "suspicious_jump", "ref_key": "9001", "title": "GPS jumped 840 km in 6 min",
         "status": "open", "resolution": None, "created_at": (base - timedelta(days=3)).isoformat(), "resolved_at": None,
         "payload": {"overland_id": 9001, "timestamp": (base - timedelta(days=3)).isoformat(), "distance_km": 840.0,
                     "speed_kmh": 8400, "latitude": 0.0, "longitude": 0.0}},
    ]


def _health_review_items(base):
    night = (base - timedelta(days=1)).strftime("%Y-%m-%d")
    return [
        _card(204, "health", "health_spot_check", base, f"Does Apple Health also show 7h 32m of sleep for {night}?",
              "A monthly check that what is stored matches the phone.",
              [_action("matches", "It matches", chip=True),
               _action("different", "It differs", ["value"], chip=True, defaults={"placeholder": "e.g. 7h 32m"}),
               _action("cant_check", "Skip", chip=True, consequence="Closes this card.")] + _later()),
        _card(203, "health", "low_sleep", base - timedelta(days=1), f"Only 2h 50m of sleep recorded for {night}",
              "Say whether the watch recorded the whole night.",
              [_action("watch_died", "Watch battery died", consequence="The night is left out of averages."),
               _action("watch_off", "Watch was off", consequence="The night is left out of averages."),
               _action("real_short", "It really was short", consequence="Kept as a real night.")] + _later(),
              rows=[["In bed", "23:40 to 02:30"], ["Battery last seen", "4%"]]),
        _card(201, "health", "sleep_overlap", base - timedelta(days=2), "Two sleep records overlap for 95 minutes",
              "Two sleep records cover the same time, so that night may be counted twice.",
              [_action("remove_duplicates", "Remove the duplicates", confirm=True,
                       consequence="Removes the two records that repeat another. A snapshot is taken first and Undo restores them."),
               _action("dismiss", "Dismiss with a reason", ["reason"], "Closes this card.", reasons=["known_quirk", "other"])] + _later(),
              rows=[["Night", night], ["Overlapping", "95 min"], ["Sources", "Demo Watch, Demo Phone"]],
              suggestion={"action": "remove_duplicates", "confidence": "high", "reason": "The same stages are recorded twice.", "params": {}}),
        {"id": 202, "domain": "health", "kind": "hr_spike", "ref_key": "9002", "title": "Implausible heart rate: 238 bpm high",
         "status": "open", "resolution": None, "created_at": (base - timedelta(days=3)).isoformat(), "resolved_at": None,
         "payload": {"id": 9002, "timestamp": (base - timedelta(days=3)).isoformat(), "min_bpm": 70, "avg_bpm": 120, "max_bpm": 238,
                     "source": "Demo Watch"}},
    ]


def _demo_category_check(base):
    return _card(30, "finance", "category_check", base - timedelta(days=2),
                 "The model filed Demo Ferry (-12.00 GBP) under Transportation / Public Transport. Is that right?",
                 "A rolling spot check of automatic categories: rows the model was unsure about come up more often.",
                 [_action("confirm_category", "Looks right", consequence="Counts it as a correct guess. Reversible."),
                  _action("set_category", "Set another category", ["category", "sub_category"], "Changes the category. Reversible."),
                  _action("dismiss", "Skip with a reason", ["reason"], "Takes it out of the check.", reasons=["not_sure", "other"])] + _later(),
                 rows=[["Merchant", "Demo Ferry"], ["Amount", "-12.00 GBP"], ["Model chose", "Transportation / Public Transport"],
                       ["Model confidence", "58%"]],
                 suggestion={"action": "confirm_category", "confidence": "medium", "reason": "It matches what you decided before.", "params": {}})


def _health_gap_events():
    now = NOW()
    return [
        {"id": 1, "status": "confirmed", "critical": 1, "metrics": ["Heart Rate Variability", "heart_rate"],
         "window_start": (now - timedelta(days=2, hours=6)).isoformat(), "window_end": (now - timedelta(days=2)).isoformat(),
         "exported_at": None, "pulled_at": None, "pull_attempts": 0,
         "export_range": [(now - timedelta(days=2, hours=8)).isoformat(), (now - timedelta(days=1, hours=22)).isoformat()]},
        {"id": 2, "status": "open", "critical": 0, "metrics": ["Step Count"],
         "window_start": (now - timedelta(hours=9)).isoformat(), "window_end": None,
         "exported_at": None, "pulled_at": None, "pull_attempts": 0,
         "export_range": [(now - timedelta(hours=11)).isoformat(), now.isoformat()]},
    ]


def _demo_mismatch(base):
    """An invented finance mismatch with a stored explanation, shaped like the real ones (the demo's writes are refused)."""
    def side(src, i, day, amt, extra=None):
        return {"id": i, "source": src, "timestamp": day, "amount": amt, "currency": "GBP", "description": "Demo Bakery",
                "merchant": "Demo Bakery", **(extra or {})}
    day = (base - timedelta(days=3)).strftime("%Y-%m-%dT10:00:00Z")
    api, man = side("demo_api", "api-1", day, -10.0), side("demo", "stmt-1", day, -10.2)
    rows = [{"field": f, "api": a, "manual": m, "differs": a != m} for f, a, m in (
        ("Date", day[:10], day[:10]), ("Amount", -10.0, -10.2), ("Currency", "GBP", "GBP"), ("Description", "Demo Bakery", "Demo Bakery"),
        ("Merchant", "Demo Bakery", "Demo Bakery"), ("Source", "demo_api", "demo"), ("Id", "api-1", "stmt-1"))]
    actions = [
        {"id": "accept_api", "label": "Accept the API version", "reversible": True, "needs": [], "defaults": {},
         "consequence": "Records that the bank API's figure is right and closes this item. Your ledger still comes from the statement upload, so no money rows change. Reversible."},
        {"id": "accept_statement", "label": "Accept the statement version", "reversible": True, "needs": [], "defaults": {},
         "consequence": "Records that the statement's figure is right and the API row is intentionally different; closes this item. No money rows change. Reversible."},
        {"id": "edit", "label": "Edit the ledger row", "reversible": True, "needs": ["amount", "timestamp", "description"],
         "defaults": {"amount": -10.0}, "consequence": "Updates the ledger amount from -10.20 to -10.00 GBP (GBP recomputed). Takes a database snapshot first and stores the old values."},
        {"id": "dismiss", "label": "Dismiss with a reason", "reversible": True, "needs": ["reason"], "defaults": {},
         "consequence": "Closes this item and it is never raised again. The reason is kept in the history. Reversible."},
        {"id": "snooze", "label": "Snooze", "reversible": True, "needs": ["until"], "defaults": {"until": "next_upload"},
         "consequence": "Hides it until the date you pick, or until the next statement upload for this account. It returns by itself."},
        {"id": "ask_later", "label": "Ask me later", "reversible": True, "needs": [], "defaults": {},
         "consequence": "Moves it to the bottom of the list without deciding."}]
    explanation = {
        "version": 1, "type": "amount_mismatch", "hash": "demo",
        "headline": "The bank API says you paid 10.00 GBP at Demo Bakery on " + f"{(base - timedelta(days=3)).day} {(base - timedelta(days=3)):%b %Y}" + "; your statement shows 10.20 GBP.",
        "reason": "Same merchant and day, but the amounts differ by 0.20 (2.0%), and the statement's fee does not account for it.",
        "cause": None, "evidence": {"rows": rows, "diff": {"amount": -0.2, "percent": -2.0, "days": 0},
                                    "more": {"api": {"booking_date": day[:10], "bank_code": "CARD"}, "manual": {}}},
        "context": {"same_day": [], "same_amount": [], "same_merchant": [
            {"side": "statement", "id": "stmt-0", "date": (base - timedelta(days=9)).strftime("%Y-%m-%d"), "amount": -9.8, "currency": "GBP", "text": "Demo Bakery"}],
            "conversion_legs": []},
        "account": {"id": 1, "name": "Demo account", "mode": "shadow"}, "scope": {"source": "demo", "currency": "GBP"},
        "actions": actions, "severity": 0.2, "group_key": "amount_mismatch|demo|none|<3%",
        "suggestion": {"action": "ask_later", "confidence": "low", "code": "no_known_cause",
                       "reason": "No known pattern fits this one, so it needs a look by hand.", "params": {}}}
    return {"id": 10, "domain": "finance", "kind": "txn_mismatch", "ref_key": "amount_mismatch|api-1|demo|GBP",
            "title": "amount mismatch", "status": "open", "resolution": None, "created_at": (base - timedelta(days=1)).isoformat(),
            "resolved_at": None, "payload": {"type": "amount_mismatch", "api": api, "manual": man}, "severity": 0.2,
            "suggested_action": "ask_later", "confidence": "low", "reason_code": "no_known_cause", "snoozed_until": None,
            "deferred_at": None, "resolved_by": None, "explanation": explanation}


def _demo_zero_entry(base, n):
    """An invented zero-amount bank entry with no statement row (one of a group the demo can bulk-dismiss)."""
    item = copy.deepcopy(_demo_mismatch(base))
    day = (base - timedelta(days=n + 4)).strftime("%Y-%m-%d")
    ex = item["explanation"]
    ex.update(type="missing_in_manual", group_key="missing_in_manual|demo|zero_amount|-", severity=0.0,
              headline=f"The bank API has a 0.00 GBP entry at Demo Bakery on {day}, with no matching statement row.",
              reason="A zero-amount entry is usually a card check or a declined attempt, so nothing is missing from the statement.",
              cause={"code": "zero_amount", "text": "A zero-amount entry: a card check or a declined attempt."},
              suggestion={"action": "dismiss", "confidence": "high", "code": "zero_amount", "params": {"reason": "zero_amount"},
                          "reason": "Nothing was paid, so there is nothing to reconcile."})
    ex["actions"] = [a for a in ex["actions"] if a["id"] in ("accept_statement", "dismiss", "snooze", "ask_later")]
    ex["evidence"]["rows"] = [{"field": f, "api": a, "manual": None, "differs": True} for f, a in
                              (("Date", day), ("Amount", 0.0), ("Currency", "GBP"), ("Description", "Demo Bakery"))]
    ex["evidence"]["diff"] = {"amount": None, "percent": None, "days": None}
    item.update(id=10 + n, kind="txn_mismatch", severity=0.0, suggested_action="dismiss", confidence="high", reason_code="zero_amount",
                payload={"type": "missing_in_manual", "api": {"id": f"api-z{n}", "source": "demo_api", "timestamp": day + "T10:00:00Z",
                                                               "amount": 0.0, "currency": "GBP", "description": "Demo Bakery"}, "manual": None})
    return item


def _review_queue_items(qs):
    domain = (qs.get("domain") or ["finance"])[0]
    if domain not in ("finance", "location", "health") or (qs.get("status") or ["open"])[0] not in ("open", "all"):
        return []
    if (qs.get("snoozed") or ["hide"])[0] == "only":
        return []
    base = NOW().replace(hour=9, minute=0, second=0, microsecond=0)
    if domain == "location":
        return _location_review_items(base)
    if domain == "health":
        return _health_review_items(base)
    return [_demo_mismatch(base), _demo_zero_entry(base, 1), _demo_zero_entry(base, 2), _demo_category_check(base)] + [{"id": i + 1, "domain": "finance", "kind": "unique_amount", "ref_key": f"demo-{i + 1}|demo|GBP",
             "title": "Unusual amount for Demo Cafe", "status": "open", "resolution": None,
             "created_at": (base - timedelta(days=i)).isoformat(), "resolved_at": None,
             "payload": {"id": f"demo-{i + 1}", "source": "demo", "currency": "GBP", "amount": -240.0 - i,
                         "timestamp": (base - timedelta(days=i)).isoformat(), "merchant": "Demo Cafe",
                         "usual_amount": -4.5, "alias_id": 1}} for i in range(2)]


# ------------------------------------------------------------------ Prefect
_DEPLOYMENTS = [
    ("11111111-0000-4000-8000-000000000001", "daily-summary", "Daily summary", "Build the daily summary rows", "0 3 * * *"),
    ("11111111-0000-4000-8000-000000000002", "fx-update", "FX update", "Fetch exchange rates", "30 6 * * *"),
    ("11111111-0000-4000-8000-000000000003", "weather-fetch", "Weather fetch", "Fetch weather for the day", "0 4 * * *"),
    ("11111111-0000-4000-8000-000000000004", "backup", "Backup", "Back up the database", "0 2 * * *"),
    ("11111111-0000-4000-8000-000000000005", "restore-test", "Restore test", "Monthly restore check", "0 4 5 * *"),
]


def _prefect_deployments():
    return [{"id": i, "name": n, "flow_name": f, "description": d, "paused": False, "status": "READY",
             "schedules": [{"active": True, "schedule": {"cron": c, "timezone": "UTC"}}]}
            for i, n, f, d, c in _DEPLOYMENTS]


def _prefect_runs():
    base = NOW().replace(hour=3, minute=0, second=0, microsecond=0) - timedelta(days=1)
    return [{"id": f"22222222-0000-4000-8000-{k:012d}", "name": f"demo-run-{k}", "deployment_id": i,
             "auto_scheduled": True, "start_time": ISO(base + timedelta(minutes=k)), "end_time": ISO(base + timedelta(minutes=k, seconds=9)),
             "total_run_time": 9.0 + k, "state": {"type": "COMPLETED", "name": "Completed"}}
            for k, (i, *_rest) in enumerate(_DEPLOYMENTS)]


# ------------------------------------------------------------------ TravelNet API (FastAPI)
CONFIG = {
    "LOCATION_CHANGE_RADIUS_M": (150, 150, "Radius before a move counts as a new place", "Location", "int"),
    "STALE_DAYS": (3, 3, "Days before a backup is flagged stale", "Backups", "int"),
    "JOURNAL_RETRO_COUNT_DAYS": (3, 3, "Days a retro entry still counts", "Journal", "int"),
    "WEATHER_ENABLED": (True, True, "Fetch weather daily", "Weather", "bool"),
    "FX_BASE_CURRENCY": ("GBP", "GBP", "Base currency for spending", "Finance", "str"),
    "LOG_DIGEST_HOUR": (7, 7, "Hour the daily error digest is sent", "Notifications", "int"),
}


def _config():
    return {k: {"value": v, "default": d, "overridden": False, "description": desc, "group": g, "type": t,
                "module": "demo"} for k, (v, d, desc, g, t) in CONFIG.items()}


def _backup(name, mb, hours_ago, count=5):
    t = NOW() - timedelta(hours=hours_ago)
    return {"filename": name, "size_mb": mb, "modified_ts": int(t.timestamp()),
            "modified": t.strftime("%Y-%m-%d %H:%M UTC"), "stale": False, "count": count}


def _backups():
    return {"local": {"db": _backup("demo-backup.db.zst", 12.5, 6), "fx": _backup("demo-fx.json", 0.1, 5),
                      "health": _backup("demo-health.jsonl", 0.4, 5), "workouts": _backup("demo-workouts.jsonl", 0.1, 30),
                      "location": {"shortcut": _backup("demo-shortcuts.csv", 0.2, 5), "overland": _backup("demo-overland.jsonl", 0.3, 5)},
                      "revolut": _backup("demo-revolut.csv", 0.1, 48), "wise": _backup("demo-wise.zip", 0.1, 48),
                      "commbank": None},
            "remote": _backup("demo-backup.db.zst.age", 12.5, 6, 14), "stale_days": 3}



def _system_status():
    """A calm canned "System OK?" read for the demo (fixed ages, one source a little late)."""
    rows = [("overland", "Overland location", "ok", 0.3), ("shortcuts_location", "Shortcuts location", "ok", 2.0),
            ("health", "Health Auto Export", "ok", 5.0), ("bank_api", "Bank APIs", "ok", 1.0),
            ("fx", "FX rates", "ok", 30.0), ("watchdog", "Watchdog heartbeat", "ok", 0.0)]
    return {"state": "ok", "mode": "full", "as_of": "2026-01-01T12:00:00Z",
            "sources": [{"key": k, "label": l, "state": st, "last_seen": None, "age_hours": a,
                         "amber_after_hours": None, "red_after_hours": None} for k, l, st, a in rows]}

def _status(db):
    rows = {t: db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("location_overland", "health_quantity", "transactions")}
    last = lambda q: (db.execute(q).fetchone() or [None])[0]  # noqa: E731
    return {"uptime": {"pi": "12d 4h 31m", "app": "3d 9h 12m"},
            "db": {"size_mb": 1.2, "free_space_mb": 250000.0, "query_latency_ms": 0.4},
            "last_upload": {"location_shortcuts": last("SELECT MAX(timestamp) FROM location_shortcuts"),
                            "location_overland": last("SELECT MAX(timestamp) FROM location_overland"),
                            "health": last("SELECT MAX(timestamp) FROM health_quantity"),
                            "transactions": last("SELECT MAX(timestamp) FROM transactions"),
                            "fx_rates": last("SELECT MAX(date) FROM fx_rates"), "workouts": last("SELECT MAX(start_ts) FROM workouts")},
            "last_watchdog_heartbeat": last("SELECT MAX(received_at) FROM watchdog_heartbeat"),
            "row_counts": rows, "fx_latest_date": last("SELECT MAX(date) FROM fx_rates"),
            "fx_api_usage": {"service": "exchangerate.host", "count": 3, "month": NOW().strftime("%Y-%m")},
            "pending_digest_records": 1, "generated_at": NOW().strftime("%Y-%m-%d %H:%M:%S UTC")}


def _places(db):
    rows = db.execute("""SELECT kp.id, kp.label, kp.notes, kp.latitude, kp.longitude, kp.first_seen, kp.last_visited,
        kp.visit_count, kp.total_time_mins, kp.radius_m, p.display_name, p.geocoded_at, p.timezone FROM known_places kp
        LEFT JOIN places p ON p.id = kp.place_id WHERE kp.deleted_at IS NULL ORDER BY kp.first_seen""").fetchall()
    # Same shape as the ingest API: effective_radius_m falls back to the default radius (500 m).
    return {"places": [{**dict(r), "effective_radius_m": r["radius_m"] or 500,
                        "sub_place_count": 0, "sub_places_missing_coords": 0,
                        "sub_place_names": []} for r in rows]}


CARD_COLUMNS = ("date", "timezone", "country", "city", "steps", "distance_km", "spend_gbp", "transaction_count",
                "photo_count", "temp_max_c", "temp_min_c", "weathercode", "sleep_hours", "was_in_transit",
                "distinct_places", "new_places_visited", "avg_valence", "mood_entries", "travel_phase", "day_label")


def _entry_brief(r):
    return {k: r[k] for k in ("id", "provenance", "source", "lag_days", "covers_start", "covers_end", "text")}


def _day_photos(db, day):
    """The day's invented photos, shaped like TravelNet's day_photos (ids, whether an image is stored, hidden flag)."""
    lo, hi = f"{day}T00:00:00Z", f"{day}T23:59:59Z"
    return [dict(r) for r in db.execute("""SELECT pm.id, pm.taken_at, pm.latitude, pm.longitude, pf.path IS NOT NULL AS has_file,
        COALESCE(pf.hidden, 0) AS hidden, pf.width, pf.height, NULL AS comment, 0 AS comment_trevor
        FROM photo_metadata pm LEFT JOIN photo_files pf ON pf.photo_id = pm.id
        WHERE pm.taken_at >= ? AND pm.taken_at <= ? AND pm.is_screenshot = 0 AND pm.is_screen_recording = 0
          AND pf.deleted_at IS NULL ORDER BY pm.taken_at""", (lo, hi))]


def _journeys(db, date):
    """What TravelNet's GET /upload/location/journeys answers, from the demo's invented journeys (times are UTC)."""
    days = [r[0] for r in db.execute("SELECT DISTINCT substr(start_ts, 1, 10) FROM ml_location_segments ORDER BY 1")]
    date = date or (days[-1] if days else None)
    places = {r[0]: r[1] for r in db.execute("SELECT id, label FROM known_places")}
    rows = db.execute("SELECT * FROM ml_location_segments WHERE substr(start_ts, 1, 10) = ? ORDER BY start_ts", (date,))
    journeys = []
    for r in rows:
        line = json.loads(r["features_json"] or "{}").get("demo_line", [])
        journeys.append({"start_ts": r["start_ts"], "end_ts": r["end_ts"], "mode": r["mode"], "source": r["source"],
                         "modes": None, "rule_mode": r["mode"], "start": r["start_ts"][11:16], "end": r["end_ts"][11:16],
                         "days_later": 0, "distance_m": r["distance_m"], "duration_mins": r["duration_mins"],
                         "from": places.get(1) if r["distance_m"] > 50000 else places.get(2),
                         "to": places.get(2), "track": line, "correctable": True})
    return {"date": date, "previous": max((d for d in days if date and d < date), default=None),
            "next": min((d for d in days if date and d > date), default=None), "journeys": journeys,
            "track": [p for j in journeys for p in j["track"]],
            "unfinished": [{"date": r[0], "left": r[1]} for r in db.execute(
                "SELECT substr(start_ts, 1, 10), COUNT(*) FROM ml_location_segments WHERE source != 'label' "
                "GROUP BY 1 ORDER BY 1 DESC")]}


def _journal_days(db, mode):
    days = []
    for s in db.execute(f"SELECT {', '.join(CARD_COLUMNS)} FROM daily_summary ORDER BY date DESC"):
        d = s["date"]
        entries = [_entry_brief(r) for r in db.execute(
            "SELECT * FROM journal_entries WHERE local_date = ? ORDER BY ts_utc", (d,))]
        spend = [{"currency": r["currency"], "local": abs(r["l"]), "gbp": abs(r["g"]), "n": r["n"]} for r in db.execute(
            "SELECT currency, SUM(amount) l, SUM(amount_gbp) g, COUNT(*) n FROM transactions WHERE substr(timestamp,1,10)=? AND amount < 0 GROUP BY currency", (d,))]
        shown = [p["id"] for p in _day_photos(db, d) if p["has_file"] and not p["hidden"]]
        card = {**dict(s), "counted": bool(entries), "spend": spend, "photos": shown[:4], "photos_total": len(shown), "entries": entries}
        if mode == "all" or not entries:
            days.append(card)
    return {"mode": mode, "count": len(days), "days": days}


def _journal_day(db, day):
    s = db.execute(f"SELECT {', '.join(CARD_COLUMNS)} FROM daily_summary WHERE date = ?", (day,)).fetchone()
    lo, hi = f"{day}T00:00:00Z", f"{day}T23:59:59Z"
    track = [[r["longitude"], r["latitude"]] for r in db.execute(
        "SELECT longitude, latitude FROM location_unified WHERE timestamp >= ? AND timestamp <= ? ORDER BY timestamp", (lo, hi))]
    visits = [dict(r) for r in db.execute("""SELECT v.arrived_at, v.departed_at, v.duration_mins, k.label, k.latitude, k.longitude,
        p.city, p.locality FROM place_visits v JOIN known_places k ON k.id = v.known_place_id LEFT JOIN places p ON p.id = k.place_id
        WHERE substr(v.arrived_at,1,10) = ? ORDER BY v.arrived_at""", (day,))]
    tx = [dict(r) for r in db.execute("""SELECT timestamp, merchant, description, amount, currency, amount_gbp, category
        FROM transactions WHERE substr(timestamp,1,10) = ? ORDER BY timestamp""", (day,))]
    entries = [dict(r) for r in db.execute("""SELECT id, provenance, source, lag_days, covers_start, covers_end, text, mood_self, rating,
        energy, tags FROM journal_entries WHERE local_date = ? ORDER BY ts_utc""", (day,))]
    return {"date": day, "utc_start": lo, "utc_end": hi, "summary": dict(s) if s else {"date": day}, "track": track,
            "visits": visits, "transactions": tx, "spend": [], "photos": _day_photos(db, day), "flights": [], "entries": entries}


def _journal_brief(db, day):
    d = _journal_day(db, day)
    visits = [f"{v['arrived_at'][11:16]}  {v['label'] or v['city'] or 'somewhere'} ({v['duration_mins']} min)" for v in d["visits"]]
    spend = [f"{t['merchant'] or t['description']}: {abs(t['amount']):.2f} {t['currency']}" for t in d["transactions"] if t["amount"] < 0]
    s = d["summary"]
    sections = [{"title": "Day", "lines": [f"Date: {day}", "Local timezone: Etc/UTC", f"Steps: {s.get('steps', 'n/a')}"]},
                {"title": "Timeline (local time)", "lines": visits or ["Stayed around Example City (invented)."]},
                {"title": "Spending (local currency first)", "lines": spend or ["Nothing recorded (invented)."]}]
    flags = ["A day in transit between two places (invented)."] if s.get("was_in_transit") else []
    places = [{"id": r["id"], "label": r["label"]} for r in db.execute("SELECT id, label FROM known_places WHERE deleted_at IS NULL")]
    return {"date": day, "sections": sections, "flags": flags, "places": places,
            "photos": [{"id": p["id"], "taken_at": p["taken_at"]} for p in _day_photos(db, day) if p["has_file"] and not p["hidden"]],
            "text": "\n\n".join(f"{x['title']}:\n" + "\n".join(x["lines"]) for x in sections)}


def _journal_entries(db, qs):
    q = (qs.get("q") or [""])[0]
    rows = [dict(r) for r in db.execute("""SELECT id, ts_utc, local_date, covers_start, covers_end, source, provenance, lag_days, text,
        rating, energy, tags, mood_self, valence_self, place_id, created_at FROM journal_entries
        WHERE text LIKE ? ORDER BY local_date DESC, ts_utc DESC""", (f"%{q}%",))]
    return {"total": len(rows), "entries": rows}


# ------------------------------------------------------------------ Watchdog
def _openai_budget():
    """Invented credit figures: the demo has no key and never contacts OpenAI."""
    now = datetime.now(timezone.utc)
    return {"configured": True, "currency": "usd", "starting": 25.0, "spent": 9.3712, "remaining": 15.6288,
            "since": "2026-11-20", "low_threshold": 2.0, "low": False, "stale": False,
            "as_of": now.strftime("%Y-%m-%dT%H:%M:%SZ")}


def _compute_lease():
    """An invented PC woken two hours ago with a lease until tomorrow; the demo never wakes or shuts anything down."""
    now = datetime.now(timezone.utc)
    iso = lambda d: d.strftime("%Y-%m-%dT%H:%M:%SZ")
    return {"woken_at": iso(now - timedelta(hours=2)), "lease_until": iso(now + timedelta(hours=26)),
            "lease_reason": "demo training run", "shutdown_requested_at": None, "server_time": iso(now),
            "hard_limit_hours": 24.0, "grace_minutes": 60.0, "lease_max_hours": 168.0, "wake_window_seconds": 600}


_WATCHDOG_DETAILS = {"internet": "", "lan": "192.0.2.1 reachable", "tailscale": "demo node online", "api": "200 in 42 ms",
                     "shelly": "192.0.2.20 on", "cloudflare": "tunnel up", "prefect": "", "ssh_tailscale": "demo", "ssh_lan": "demo"}


def _watchdog_incidents():
    """Three invented incidents; the newest is inside the default day of the uptime strips."""
    t = NOW().timestamp()
    return [{"start": t - 9 * 3600, "duration_s": 780, "signals": ["api"], "host": [], "max_failures": 12, "clock_suspect": False,
             "actions": [{"at": t - 9 * 3600 + 420, "action": "restart-docker"}]},
            {"start": t - 9 * 86400, "duration_s": 240, "signals": ["internet", "cloudflare"], "host": [], "max_failures": 3,
             "clock_suspect": False, "actions": []},
            {"start": t - 21 * 86400, "duration_s": 5400, "signals": ["api", "prefect"], "host": ["overloaded"], "max_failures": 11,
             "restarted": True, "clock_suspect": False, "actions": [{"at": t - 21 * 86400 + 900, "action": "restart-docker"}]}]


def _watchdog_status():
    """The same shape the real Watchdog returns: a healthy moment. Invented details, reserved example addresses."""
    now = NOW()
    checked = (now - timedelta(seconds=20)).strftime("%Y-%m-%dT%H:%M:%SZ")
    out = {"consecutive_failures": 0, "prefect_failures": 0, "maintenance_mode": False, "maintenance_until": None,
           "last_check_at": checked, "timestamp": checked, "action_mode": "live",
           "checks": {k: {"ok": True, "detail": d} for k, d in _WATCHDOG_DETAILS.items()},
           "certs": [{"name": "demo.example.invalid", "status": "ok", "days_remaining": 62,
                      "expiry_date": (now + timedelta(days=62)).strftime("%Y-%m-%d")}],
           "host": {"known": True, "polled_at": now.timestamp() - 45, "storage_trouble": False, "overloaded": False,
                    "metrics": {"cpus": 4, "load1": 0.62, "load5": 0.55, "mem_pct": 41, "swap_pct": 3},
                    "alert_keys": [], "crashed_checks": []},
           "data": {"known": True, "streams": {
               "location_overland": {"age_s": 540, "limit_h": 8}, "health": {"age_s": 14400, "limit_h": 36},
               "workouts": {"age_s": 180000, "limit_h": 336}, "transactions": {"age_s": 86400, "limit_h": 504},
               "fx_rates": {"age_s": 40000, "limit_h": 120}}},
           "incidents": {"open": None, "recent": _watchdog_incidents()},
           "xcheck": {"available": True, "report_usable": True, "probed_at": now.timestamp() - 120, "seen": [], "disagreements": []},
           "coordinator": {"mode": "live", "in_flight": None, "settling": None,
                           "recent": [{"actor": "ladder", "action": "restart-docker", "target": "", "ok": True, "ago_s": 9 * 3600 - 420}]},
           "container_recovery": {"mode": "live", "tracking": {}, "restarts": {}}, "approvals": {"mode": "live", "pending": []},
           "last_action": None}
    for k, d in _WATCHDOG_DETAILS.items():
        out[f"{k}_ok"] = True
        out[f"{k}_detail"] = d
    return out


def _watchdog_history(hours):
    """Every check up, except during the invented incidents."""
    now = NOW().timestamp()
    start = now - hours * 3600
    events = [{"t": start - 60, "s": k, "ok": True} for k in _WATCHDOG_DETAILS]
    for i in _watchdog_incidents():
        for s in i["signals"]:
            if i["start"] > start:
                events += [{"t": i["start"], "s": s, "ok": False}, {"t": i["start"] + i["duration_s"], "s": s, "ok": True}]
    times = [now - 86400 * (1 - n / 95) for n in range(96)]
    return {"now": now, "start": start, "hours": hours, "events": sorted(events, key=lambda e: e["t"]),
            "series": {"t": times, "load_pct": [18 + 9 * math.sin(n / 7) + (n * 7 % 11) for n in range(96)],
                       "mem_pct": [40 + 4 * math.sin(n / 15) for n in range(96)]}}


def _watchdog_own():
    return {"now": NOW().timestamp(), "process_uptime_s": 5 * 86400 + 3600, "uptime_s": 12 * 86400, "mem_pct": 24.5,
            "swap_pct": 0.0, "disk": {"used_pct": 37.3}, "temp_c": 46.2, "ntp_synced": True, "version": "demo",
            "throttled": {"undervoltage_now": False, "undervoltage_occurred": False}}


def _watchdog_actions():
    t = NOW().timestamp()
    return {"entries": [{"t": t - 3600 * 5, "event": "maintenance", "status": "on", "via": "token"},
                        {"t": t - 86400 * 2 + 30, "event": "action", "name": "wake-pc", "status": "ok", "via": None},
                        {"t": t - 86400 * 2, "event": "action", "name": "wake-pc", "status": "started", "via": "tailscale:demo"}]}


_WATCHDOG_SETTINGS = {"ACTION_MODE": "live", "CHECK_INTERVAL_SECONDS": 58, "RECOVERY_COOLDOWN_SECONDS": 300,
                      "MAX_AUTO_POWER_CYCLES": 2, "CERT_WARN_DAYS": 21}


def _watchdog_logs(lines):
    base = NOW()
    msgs = ["Demo: all checks passed", "Demo: internet ok", "Demo: API ok", "Demo: Prefect ok"]
    return {"lines": [f"{(base - timedelta(minutes=i)).strftime('%Y-%m-%d %H:%M:%S')} INFO {msgs[i % 4]}" for i in reversed(range(min(int(lines), 50)))]}


# ------------------------------------------------------------------ Trevor
# Canned chat answers for the Trevor page: (pattern, reply, steps, sources, figures), all invented. They show every
# part of the page: Markdown with a table, the "How Trevor answered" steps, journal, photo and doc sources, a chart.
_WEEKS = ["Week 1", "Week 2", "Week 3", "Week 4", "Week 5", "Week 6", "Week 7", "Week 8"]
_DEMO_SPEND = [52.4, 38.9, 61.2, 44.0, 70.5, 33.1, 48.7, 57.3]
CANNED_ANSWERS = [
    (r"chart|graph|plot|per week",
     "Here is the invented weekly spending for the demo trip. **Week 5** was the most expensive (a ferry and two "
     "dinners out); week 6 the cheapest.\n\nThe chart is drawn from a database query; open *How Trevor answered* "
     "to see it.",
     [{"tool": "create_figure", "what": "bar chart: Spending per week · SELECT week, SUM(amount) AS total FROM transactions GROUP BY week",
       "result": "8 points"}],
     [],
     [{"type": "bar", "title": "Spending per week (GBP, invented)", "x": "week", "y": "total", "series": None,
       "points": [{"x": w, "y": v} for w, v in zip(_WEEKS, _DEMO_SPEND)], "truncated": False}]),
    (r"place|where|countr",
     "The demo trip is an invented route through Exampleland. Time spent at each place:\n\n"
     "| Place | Visits | Hours |\n|---|---:|---:|\n| Example City | 3 | 41.5 |\n| Sample Harbour | 2 | 22.0 |\n"
     "| Midway Point | 1 | 1.5 |\n\nMost of the trip so far has been in **Example City**.",
     [{"tool": "query_db", "what": "SELECT label, COUNT(*) AS visits, SUM(duration_mins)/60.0 AS hours FROM place_visits_cleaned "
       "JOIN known_places ... GROUP BY label ORDER BY hours DESC", "result": "3 rows"}],
     [], []),
    (r"photo|beach|lake|water",
     "One demo photo matches: a placeholder standing in for a day by the water in Sample Harbour. In the real "
     "Dashboard, Trevor searches the descriptions of your photos and shows the ones it found below.",
     [{"tool": "search_photos", "what": "beach lake water", "result": "1 photo"}],
     [{"kind": "photo", "photo_id": 1, "date": "2026-01-01"}], []),
    (r"spen|cost|money",
     "Spending on the demo trip was a few small invented purchases, about **35 GBP** in total.",
     [{"tool": "query_db", "what": "SELECT SUM(amount) FROM transactions", "result": "1 row"}], [], []),
    (r"feel|mood|happy",
     "Mostly good. The invented mood check-ins were pleasant, and the journal is upbeat: a slow morning and a long "
     "walk by the water in Example City<CITE:demo-1>, then a tired but happy day on the road<CITE:demo-2>.\n\n"
     "The lowest point was the travel day, which is usual. <SPEC>The early start probably mattered more than the "
     "drive itself.</SPEC>\n\n<NEXT>How did I sleep that week?</NEXT>\n<NEXT>What did I spend on the road?</NEXT>",
     [{"tool": "search_journal", "what": "how I felt", "result": "2 earlier entries"},
      {"tool": "query_db", "what": "SELECT valence FROM state_of_mind ORDER BY start_ts DESC LIMIT 10", "result": "5 rows"}],
     [{"kind": "journal", "id": "demo-1", "date": "2026-01-01", "place": "Example City",
       "text": "Settled into Example City. Slow morning, coffee by the window, then a long walk along the water until "
               "the light went. (Invented demo entry.)"},
      {"kind": "journal", "id": "demo-2", "date": "2026-01-03", "place": "Midway Point",
       "text": "Left Example City by road before six. Tired but happy; the coast road was worth it. (Invented demo entry.)"},
      {"kind": "doc", "title": "How Trevor reads your journal", "url": f"https://docs.travelnet.dev/trevor/overview/"}], []),
]
DEFAULT_ANSWER = ("This is a demo with invented data, so Trevor answers only a few canned questions. Try one of the "
                  "suggestions: how you have been feeling, a chart of spending, photos by the water, or places.")


INTERVIEW_QUESTIONS = [
    ("<PLAN>Check the day's visits and spending, then ask about the morning, the food and the mood.</PLAN>\n"
     "What was the best part of {date}?",
     [{"tool": "visits", "result": "2 stops found", "what": "visit history for the day (invented)"},
      {"tool": "spending", "result": "1 purchase found", "what": "transactions for the day (invented)"}]),
    ("Was there anything you ate or bought that you would want to remember? "
     "<NOTE place_id=\"{place}\">A good spot for a quiet lunch (invented demo note).</NOTE>", []),
    ("And how were you feeling by the evening?", []),
]
INTERVIEW_DONE = "That's enough to draft from. Press Draft and I will turn this into an entry you can edit."


def _trevor_interview(body, place_id):
    answers = sum(1 for m in (body.get("history") or []) if isinstance(m, dict) and m.get("role") == "user")
    if answers >= len(INTERVIEW_QUESTIONS):
        return {"response": INTERVIEW_DONE, "checked": [], "demo": True}
    text, checked = INTERVIEW_QUESTIONS[answers]
    return {"response": text.format(date=str(body.get("date") or "the day"), place=place_id), "checked": checked, "demo": True}


def _trevor_draft(body):
    said = [str(m.get("content", "")).strip() for m in (body.get("conversation") or [])
            if isinstance(m, dict) and m.get("role") == "user" and m.get("content")]
    first = (said[0][:240] + ".") if said else ""
    text = (f"{first} " if first else "") + ("A calm, ordinary day in Sample Harbour: a walk, something good to eat, and an early "
                                              "night. (This draft is invented for the demo, nothing here is real.)")
    return {"draft": text.strip(), "gaps": [], "rules_used": 0, "demo": True}


# The help box answers from the PUBLIC docs; the demo has a few canned answers that link to the real public pages.
DOCS = "https://docs.travelnet.dev"
HELP_ANSWERS = [
    (r"photo|hidden", "Photos the owner hides never reach the assistant: it can only read photos through a filtered "
     f"view, and its photo search re-checks that view on every search. See [Privacy]({DOCS}/platform/privacy/).",
     [{"title": "Privacy", "url": f"{DOCS}/platform/privacy/"}]),
    (r"backup", "The database is backed up every night on the Pi and weekly off-site. See "
     f"[Scheduled jobs]({DOCS}/travelnet/reference/jobs/).", [{"title": "Scheduled jobs", "url": f"{DOCS}/travelnet/reference/jobs/"}]),
    (r"watchdog|stops answering",
     "The Watchdog is a separate small computer that checks the API about once a minute. After several failed checks "
     "in a row it starts recovering, one step at a time: restart the API, then the whole service stack, then reboot "
     "the server and, as a last resort, power-cycle it. Each step waits to see whether the last one worked, and the "
     "owner gets a push at every step. See "
     f"[Watchdog]({DOCS}/watchdog/overview/).", [{"title": "Watchdog overview", "url": f"{DOCS}/watchdog/overview/"}]),
    (r"correlat|ml|machine", "The ML page compares daily features day to day (each value against its own rolling median), "
     f"so country and season do not fake a relationship. See [Correlations]({DOCS}/travelnet/reference/correlations/).",
     [{"title": "Correlations", "url": f"{DOCS}/travelnet/reference/correlations/"}]),
]
HELP_DEFAULT = (f"This is a demo: the help box answers a few canned questions here (try one of the suggested questions: backups, hidden photos, correlations or the Watchdog). "
                f"The full documentation is at [docs.travelnet.dev]({DOCS}/).")


def _trevor_help(body):
    q = str(body.get("question", "")).lower()
    for pattern, answer, sources in HELP_ANSWERS:
        if re.search(pattern, q):
            return {"answer": answer, "sources": sources, "demo": True}
    return {"answer": HELP_DEFAULT, "sources": [{"title": "Documentation", "url": f"{DOCS}/"}], "demo": True}


def _trevor_chat(body):
    raw = str(body.get("message", ""))
    msg = raw.lower()
    reply, steps, sources, figures = next(((r, st, so, fi) for p, r, st, so, fi in CANNED_ANSWERS if re.search(p, msg)),
                                          (DEFAULT_ANSWER, [], [], []))
    history = [m for m in (body.get("history") or []) if isinstance(m, dict)][-20:]
    history += [{"role": "user", "content": raw[:2000]}, {"role": "assistant", "content": reply}]
    return {"response": reply, "reply": reply, "history": history, "steps": steps, "sources": sources,
            "figures": figures, "demo": True}


# ------------------------------------------------------------------ router
class FakeRequests:
    """Looks like the `requests` module to app.py, but answers from this file."""

    HTTPError = _real.HTTPError
    RequestException = _real.RequestException
    ConnectionError = _real.ConnectionError
    Timeout = _real.Timeout

    def __init__(self, db_path, fastapi_url, prefect_url, trevor_url, watchdog_ip):
        self.db_path = db_path
        self.bases = {"fastapi": fastapi_url.rstrip("/"), "prefect": prefect_url.rstrip("/"), "trevor": trevor_url.rstrip("/"),
                      "watchdog": f"http://{watchdog_ip}:9001" if watchdog_ip else None}
        self.calls = []

    def _db(self):
        db = sqlite3.connect(f"file:{self.db_path}?mode=ro", uri=True)
        db.row_factory = sqlite3.Row
        return db

    def request(self, method, url, params=None, json=None, **_kw):
        self.calls.append((method.upper(), url))
        method = method.upper()
        for service, base in self.bases.items():
            if base and url.startswith(base):
                path = unquote(urlparse(url).path[len(urlparse(base).path):])
                qs = parse_qs(urlparse(url).query)
                qs.update({k: [v] if not isinstance(v, list) else v for k, v in (dict(params) if params else {}).items()})
                body = getattr(self, f"_{service}")(method, path, qs, json)
                if body is not None:
                    return body if isinstance(body, FakeResponse) else FakeResponse(body)
                return FakeResponse({"error": "not available in the demo"}, 404)
        raise _real.ConnectionError(f"demo: no network access ({url})")

    def get(self, url, **kw):
        return self.request("GET", url, **kw)

    def post(self, url, **kw):
        return self.request("POST", url, **kw)

    # --- per service ---
    def _fastapi(self, method, path, qs, body):
        if method != "GET":
            return None
        db = self._db()
        try:
            if path == "/health":
                return {"status": "ok"}
            if path == "/metadata/config":
                return _config()
            if path == "/metadata/status":
                return _status(db)
            if path == "/metadata/system-status":
                return _system_status()
            if path == "/metadata/backups":
                return _backups()
            if path == "/metadata/health-gaps":
                wanted = (qs.get("status") or [None])[0]
                return [g for g in _health_gap_events() if not wanted or g["status"] == wanted]
            if path == "/metadata/openai-budget":
                return _openai_budget()
            if path == "/compute/lease":
                return _compute_lease()
            if path == "/compute/logs":
                return {"connected": False, "last_seen": None, "last_wake": None, "reset": False, "latest": 0, "lines": []}
            if path == "/compute/pc-status":
                return {"active": True}
            if path == "/database/restore/list":
                return {"backups": [{"filename": "demo-backup.db.zst.age", "size_bytes": 13107200}]}
            if path == "/database/restore/status":
                return {"pending": False, "status": None}
            if path == "/database/prune/tables":
                return {"tables": ["log_digest", "cron_results"], "cascade_only": [], "pre_delete": [], "cascade_parents": {}, "default": ["log_digest"]}
            if path == "/upload/places/list":
                return _places(db)
            if path == "/upload/places/sub-place-types":
                return {"types": [dict(r) for r in db.execute("SELECT id, name, category FROM sub_place_types")]}
            if re.fullmatch(r"/upload/places/visits/\d+/sub-places", path):
                return {"sub_places": []}
            if re.fullmatch(r"/upload/places/\d+/sub-places", path):
                return {"sub_places": [], "parent_radius_m": 150}
            if m := re.fullmatch(r"/upload/places/(\d+)/stops", path):
                rows = db.execute("SELECT kp.latitude, kp.longitude, v.arrived_at, v.duration_mins FROM place_visits_cleaned v "
                                  "JOIN known_places kp ON kp.id = v.known_place_id WHERE v.known_place_id = ? "
                                  "AND v.departed_at IS NOT NULL ORDER BY v.arrived_at", (int(m[1]),)).fetchall()
                return {"stops": [{"latitude": r["latitude"] + (i % 5 - 2) * 0.00008, "longitude": r["longitude"] + (i % 3 - 1) * 0.0001,
                                   "from": r["arrived_at"], "minutes": r["duration_mins"] or 10} for i, r in enumerate(rows)]}
            if m := re.fullmatch(r"/upload/places/(\d+)/visits", path):
                rows = db.execute("SELECT id, arrived_at, departed_at, duration_mins, notes FROM place_visits_cleaned "
                                  "WHERE known_place_id = ? ORDER BY arrived_at DESC", (int(m[1]),)).fetchall()
                return {"timezone": "Etc/UTC", "visits": [dict(r) for r in rows]}
            if path == "/upload/transaction/merchants/versions":
                rows = db.execute("SELECT t.merchant, COUNT(*) AS n, ROUND(-SUM(t.amount_gbp), 2) AS gbp, MAX(tm.group_id) AS g "
                                  "FROM transactions t LEFT JOIN transaction_merchants tm ON tm.id = t.id AND tm.source = t.source "
                                  "AND tm.currency = t.currency WHERE t.merchant != '' AND t.amount < 0 AND t.is_internal = 0 "
                                  "GROUP BY t.merchant ORDER BY n DESC")
                return {"versions": [{"key": r["merchant"].lower(), "label": r["merchant"], "count": r["n"],
                                      "spent_gbp": r["gbp"], "group_id": r["g"]} for r in rows],
                        "groups": [dict(r) for r in db.execute("SELECT id, name FROM merchant_groups ORDER BY name")]}
            if path == "/upload/transaction/aliases/similar":
                return {"same": 2, "distant": 0, "unique": 0, "names": ["Demo Cafe"]}
            if path == "/upload/review-queue":
                return {"items": _review_queue_items(qs)}
            m = re.fullmatch(r"/upload/review-queue/(\d+)", path)
            if m:
                found = next((i for d in ("finance", "location", "health") for i in _review_queue_items({"domain": [d]})
                              if i["id"] == int(m[1])), None)
                return {"item": found, "history": []} if found else None
            if path == "/upload/review-queue/rules":
                return {"rules": [{
                    "id": 1, "name": "Dismiss: bank entries missing from the statement on Demo account", "domain": "finance", "kind": "txn_mismatch",
                    "condition": {"group_key": "missing_in_manual|demo|zero_amount|-", "max_severity": 50.0}, "action": "dismiss",
                    "params": {"reason": "zero_amount"}, "enabled": True, "hits": 4, "last_hit_at": (NOW() - timedelta(days=2)).strftime("%Y-%m-%dT05:40:00Z"),
                    "created_at": (NOW() - timedelta(days=9)).strftime("%Y-%m-%dT09:00:00Z"),
                    "description": "When there are bank entries missing from the statement on demo, with likely cause: zero amount, and at most £50 at stake: dismiss (zero amount)."}]}
            if path == "/upload/review-queue/auto-handled":
                return {"days": 7, "total": 2, "items": [{
                    "action_id": 900 + i, "item_id": 20 + i, "action": "dismiss", "source": "rule", "rule_id": 1,
                    "rule_name": "Dismiss: bank entries missing from the statement on Demo account",
                    "handled_at": (NOW() - timedelta(days=2 + i)).strftime("%Y-%m-%dT05:40:00Z"), "undone": False, "undoable": True,
                    "headline": f"The bank API has a 0.00 GBP entry at Demo Bakery on {(NOW() - timedelta(days=3 + i)):%d %b %Y}, with no matching statement row.",
                    "severity": 0.0, "item_status": "dismissed"} for i in range(2)]}
            if path == "/upload/review-queue/groups":
                zeros = [i for i in _review_queue_items({"domain": ["finance"]}) if i["id"] in (11, 12)]
                return {"singles": 1, "groups": [{
                    "key": "missing_in_manual|demo|zero_amount|-", "count": 2, "type": "missing_in_manual", "account": "Demo account",
                    "currency": "GBP", "cause": zeros[0]["explanation"]["cause"]["text"], "severity": 0.0, "truncated": False,
                    "suggestion": {"action": "dismiss", "confidence": "high", "reason": zeros[0]["explanation"]["suggestion"]["reason"],
                                   "params": {"reason": "zero_amount"}},
                    "item_ids": [i["id"] for i in zeros],
                    "examples": [{"id": i["id"], "headline": i["explanation"]["headline"], "severity": 0.0} for i in zeros]}]}
            if path == "/upload/review-queue/recent":
                domain = (qs.get("domain") or ["finance"])[0]
                return {"more": False, "items": [{
                    "kind": "action", "id": 950 + i, "at": (NOW() - timedelta(days=i + 1)).strftime("%Y-%m-%dT09:00:00Z"),
                    "title": f"Demo {domain} card {i + 1}", "what": what, "count": 1, "rule": None, "can_undo": True,
                    "note": None} for i, what in enumerate(("Dismissed: known quirk", "Snoozed"))]}
            if path == "/upload/review-queue/counts":
                out = {}
                for d in ("finance", "location", "health"):
                    kinds = [i["kind"] for i in _review_queue_items({"domain": [d]})]
                    out[d] = {"total": len(kinds), "kinds": {k: kinds.count(k) for k in kinds}, "snoozed": 0}
                return out
            if path == "/upload/transaction/review/sample":
                return {"items": _review_sample()}
            if path == "/upload/transaction/review/categories":
                return {"categories": _REVIEW_CATEGORIES}
            if path == "/upload/transaction/review/stats":
                return {"reviewed": 0, "confirmed": 0, "corrected": 0, "agreement": None, "waiting": 3, "by_category": []}
            if path == "/upload/location/journeys":
                return _journeys(db, (qs.get("date") or [None])[0])
            if path == "/upload/journal/days":
                return _journal_days(db, (qs.get("mode") or ["gaps"])[0])
            if m := re.fullmatch(r"/upload/journal/days/([\d-]+)/brief", path):
                return _journal_brief(db, m[1])
            if m := re.fullmatch(r"/upload/journal/days/([\d-]+)", path):
                return _journal_day(db, m[1])
            if path == "/upload/journal/entries":
                return _journal_entries(db, qs)
            if path == "/upload/journal/style":
                return {"rules": [], "drafts_analysed": 0}
            if path == "/upload/journal/export":
                rows = [dict(r) for r in db.execute("SELECT * FROM journal_entries ORDER BY local_date")]
                return FakeResponse(rows, headers={"Content-Disposition": 'attachment; filename="journal_demo.json"'},
                                    raw=json.dumps(rows, indent=2).encode())
        finally:
            db.close()
        return None

    def _prefect(self, method, path, qs, body):
        if method == "POST" and path == "/deployments/filter":
            return _prefect_deployments()
        if method == "POST" and path == "/flow_runs/filter":
            return _prefect_runs()
        if method == "GET" and (m := re.fullmatch(r"/flow_runs/([\w-]+)", path)):
            return next((r for r in _prefect_runs() if r["id"] == m[1]), None)
        return None

    def _trevor(self, method, path, qs, body):
        if method == "GET" and path == "/health":
            return {"status": "ok", "demo": True}
        if method == "GET" and path == "/audit/summary":
            return {"days": 7, "turns": 12, "llm_calls": 20, "prompt_tokens": 41000, "completion_tokens": 3200, "embedded_chars": 900,
                    "rows_sent": 180, "journal_hits": 14, "photo_hits": 6, "last_call": "2026-01-01T20:00:00Z",
                    "by_endpoint": {"/chat": 12}, "tools": {"query_db": 14, "search_journal": 5}, "tables": {"daily_summary": 6, "places": 4},
                    "models": {"demo": 20}}
        if method == "POST" and path == "/insights/propose-names":
            return {"paused": False, "reason": None, "proposals": {}}
        if method == "GET" and path == "/insights/explain/recent":
            return {"paused": False, "items": []}
        if method == "POST" and path == "/insights/explain":
            return {"status": "ok", "reason": None, "insight": {"id": 1, "subject": "demo", "created_at": "2026-01-02T07:15:30Z", "model": "demo",
                    "explanation": {"summary": "This is a demo explanation: the figures on this card are typical.", "reasons": [], "uncertainty": ""}}}
        if method == "GET" and path == "/insights/brief/latest":
            return {"paused": False, "reason": None, "insight": {
                "id": 1, "subject": "2026-01-01", "created_at": "2026-01-02T07:15:30Z", "model": "demo", "cost_usd": 0,
                "evidence": [], "brief": {"headline": "A quiet, healthy day: everything is reporting.",
                                          "items": [{"text": "Nothing needs your attention.", "fact": "needs_you"}],
                                          "highlight": "This is a demo brief."}}}
        if method == "POST" and path == "/chat":
            return _trevor_chat(body or {})
        if method == "POST" and path == "/journal/interview":
            db = self._db()
            try:
                row = db.execute("SELECT id FROM known_places WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1").fetchone()
            finally:
                db.close()
            return _trevor_interview(body or {}, row[0] if row else 1)
        if method == "POST" and path == "/journal/draft":
            return _trevor_draft(body or {})
        if method == "POST" and path == "/help/ask":
            return _trevor_help(body or {})
        return None

    def _watchdog(self, method, path, qs, body):
        if method == "GET" and path == "/status":
            return _watchdog_status()
        extra = {"/history": lambda: _watchdog_history(float((qs.get("hours") or [24])[0])), "/self": _watchdog_own,
                 "/incidents": lambda: {"incidents": _watchdog_incidents()}, "/actions/log": _watchdog_actions,
                 "/settings": lambda: {"settings": _WATCHDOG_SETTINGS}}
        if method == "GET" and path in extra:
            return extra[path]()
        if method == "GET" and path == "/logs/watchdog":
            return _watchdog_logs((qs.get("lines") or [50])[0])
        return None
