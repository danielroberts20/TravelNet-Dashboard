"""Invented data for the demo database. Nothing here is copied from real data.

Every table gets one dummy row built from its column types (auto_row), and a
few tables get a small made-up three-day trip on top (TRIP_BUILDERS). The trip
is generic: a fictional "Example City" -> "Sample Harbour" leg placed inside
BOX. To move it, change BOX / START / END only; the leak check rejects any
coordinate outside BOX.
"""
import json
import random
import re
import sqlite3
from datetime import date, datetime, timedelta, timezone

BOX = (10.0, 20.0, -155.0, -145.0)  # lat_min, lat_max, lon_min, lon_max
START = (14.00, -150.00)  # "Example City"
END = (14.60, -149.40)    # "Sample Harbour"
CC, COUNTRY, TZ = "XX", "Exampleland", "Etc/UTC"

# Max rows allowed per table in the demo DB; tables not listed may hold 1 row.
ROW_CAPS = {
    "places": 3, "location_overland": 72, "location_shortcuts": 6, "known_places": 2,
    "place_visits": 2, "journal_entries": 3, "daily_summary": 3, "transactions": 4,
    "fx_rates": 3, "health_quantity": 3, "health_heart_rate": 6, "health_sleep": 3,
    "state_of_mind": 3, "mood_labels": 3, "cron_results": 6, "log_digest": 6,
    "watchdog_heartbeat": 6, "power_daily": 3, "weather_daily": 3, "upload_log": 2,
}


def _ts(d: date, hour=12, minute=0) -> str:
    return datetime(d.year, d.month, d.day, hour, minute, tzinfo=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _lerp(a, b, t):
    return a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t


# ---------------------------------------------------------------- trip tables
def _places(days):
    base = {"country_code": CC, "country": COUNTRY, "timezone": TZ, "created_at": _ts(days[0])}
    return [
        {"id": 1, "lat_snap": START[0], "lon_snap": START[1], "locality": "Example City", "city": "Example City",
         "display_name": "Example City, Exampleland", **base},
        {"id": 2, "lat_snap": END[0], "lon_snap": END[1], "locality": "Sample Harbour", "city": "Sample Harbour",
         "display_name": "Sample Harbour, Exampleland", **base},
        {"id": 3, "lat_snap": 14.30, "lon_snap": -149.70, "locality": "Midway Point", "city": "Midway Point",
         "display_name": "Midway Point, Exampleland", **base},
    ]


def _overland(days):
    rng, rows, n = random.Random(7), [], 0
    for di, d in enumerate(days):
        for h in range(24):
            t = (di * 24 + h) / (len(days) * 24 - 1)
            if di == 0:
                lat, lon = START
            elif di == 2:
                lat, lon = END
            else:
                lat, lon = _lerp(START, END, h / 23)
            n += 1
            rows.append({"id": n, "device_id": "demo-device", "timestamp": _ts(d, h),
                         "latitude": round(lat + rng.uniform(-0.002, 0.002), 5),
                         "longitude": round(lon + rng.uniform(-0.002, 0.002), 5),
                         "altitude": 5.0, "speed": 0.0 if di != 1 else 8.0, "horizontal_accuracy": 10.0,
                         "motion": "stationary" if di != 1 else "driving", "battery_level": round(0.9 - t * 0.4, 2),
                         "place_id": 1 if di == 0 else 2 if di == 2 else None, "inserted_at": _ts(d, h)})
    return rows


def _shortcuts(days):
    return [{"id": i + 1, "timestamp": _ts(days[i // 2], 9 + 6 * (i % 2)), "latitude": START[0] if i < 2 else END[0],
             "longitude": START[1] if i < 2 else END[1], "device": "demo-phone", "battery": 80, "place_id": 1 if i < 2 else 2,
             "created_at": _ts(days[i // 2], 9)} for i in range(6)]


def _known_places(days):
    return [{"id": 1, "label": "Demo Home Base", "latitude": START[0], "longitude": START[1], "place_id": 1,
             "first_seen": _ts(days[0]), "visit_count": 1, "total_time_mins": 1440},
            {"id": 2, "label": "Demo Harbour", "latitude": END[0], "longitude": END[1], "place_id": 2,
             "first_seen": _ts(days[2]), "visit_count": 1, "total_time_mins": 600}]


def _place_visits(days):
    return [{"id": 1, "known_place_id": 1, "arrived_at": _ts(days[0], 0), "departed_at": _ts(days[1], 0), "duration_mins": 1440},
            {"id": 2, "known_place_id": 2, "arrived_at": _ts(days[2], 0), "duration_mins": 600}]


def _journal(days):
    texts = ["Demo entry: a quiet morning in Example City. Nothing here is real.",
             "Demo entry: travelled to Midway Point and stopped for lunch.",
             "Demo entry: arrived in Sample Harbour. This text is invented for the demo."]
    return [{"id": f"demo-entry-{i + 1}", "ts_utc": _ts(d, 20), "local_date": d.isoformat(), "tz": TZ, "utc_offset": "+00:00",
             "source": "quick", "provenance": "contemporaneous", "text": texts[i], "rating": 4, "energy": 3,
             "latitude": (START, START, END)[i][0], "longitude": (START, START, END)[i][1], "place_id": (1, 3, 2)[i],
             "created_at": _ts(d, 20)} for i, d in enumerate(days)]


def _daily_summary(days):
    rows = []
    for i, d in enumerate(days):
        rows.append({"id": i + 1, "date": d.isoformat(), "timezone": TZ, "utc_offset": "+00:00", "country_code": CC,
                     "country": COUNTRY, "city": ("Example City", "Midway Point", "Sample Harbour")[i],
                     "dominant_place_id": (1, 3, 2)[i], "location_points": 24, "overland_points": 24, "distinct_places": 1,
                     "was_in_transit": int(i == 1), "steps": 6000 + 1500 * i, "distance_km": 4.5 + i, "resting_hr": 58.0,
                     "sleep_hours": 7.2, "avg_valence": 0.4, "mood_entries": 1, "mood_classification": "Pleasant",
                     "spend_gbp": 20.0 + 5 * i, "spend_currency": "GBP", "transaction_count": 1, "temp_max_c": 28.0,
                     "temp_min_c": 22.0, "photo_count": 0, "journal_written": 1, "journal_entry_count": 1,
                     "journal_complete": 1, "health_complete": 1, "location_complete": 1, "pi_complete": 1,
                     "spend_complete": 1, "weather_complete": 1, "health_data_ok": 1, "computed_at": _ts(d, 23, 30)})
    return rows


def _transactions(days):
    items = [("Demo Cafe", -4.5), ("Demo Market", -18.2), ("Demo Ferry", -12.0), ("Demo Top-up", 50.0)]
    return [{"id": f"demo-tx-{i + 1}", "source": "demo", "bank": "Demo Bank", "timestamp": _ts(days[min(i, 2)], 10 + i),
             "amount": a, "currency": "GBP", "amount_gbp": a, "description": name, "merchant": name,
             "transaction_type": "card", "state": "completed", "category": "Demo", "raw": "{}"}
            for i, (name, a) in enumerate(items)]


def _fx(days):
    return [{"id": i + 1, "date": d.isoformat(), "source_currency": "GBP", "target_currency": "USD", "rate": 1.25 + i * 0.001,
             "timestamp": _ts(d, 0), "created_at": _ts(d, 0)} for i, d in enumerate(days)]


def _steps(days):
    return [{"id": i + 1, "timestamp": _ts(d, 23), "metric": "step_count", "value": 6000.0 + 1500 * i, "unit": "count",
             "source": "demo", "created_at": _ts(d, 23)} for i, d in enumerate(days)]


def _heart_rate(days):
    return [{"id": i + 1, "timestamp": _ts(days[i // 2], 8 + 8 * (i % 2)), "min_bpm": 52.0, "avg_bpm": 68.0, "max_bpm": 110.0,
             "source": "demo", "created_at": _ts(days[i // 2], 8)} for i in range(6)]


def _sleep(days):
    return [{"id": i + 1, "start_ts": _ts(d - timedelta(days=1), 23), "end_ts": _ts(d, 6, 30), "stage": "asleep",
             "duration_hr": 7.5, "source": "demo", "created_at": _ts(d, 7)} for i, d in enumerate(days)]


def _mood(days):
    return [{"id": f"demo-som-{i + 1}", "kind": "daily_mood", "start_ts": _ts(d, 20), "end_ts": _ts(d, 20, 1), "valence": 0.4,
             "classification": "Pleasant", "uploaded_at": _ts(d, 20, 2)} for i, d in enumerate(days)]


def _mood_labels(days):
    return [{"id": i + 1, "som_id": f"demo-som-{i + 1}", "label": "Content"} for i in range(3)]


def _crons(days):
    jobs = ["demo_daily_summary", "demo_fx_update", "demo_backup"]
    return [{"id": i + 1, "job_name": jobs[i % 3], "ran_at": _ts(days[i // 2], 4), "date": days[i // 2].isoformat(),
             "success": 1, "duration_s": 3.2, "metrics": json.dumps({"rows": 1})} for i in range(6)]


def _logs(days):
    msgs = [("INFO", "Demo service started"), ("INFO", "Demo upload received"), ("WARNING", "Demo: slow response (invented)"),
            ("INFO", "Demo backup completed"), ("ERROR", "Demo: example error for display (invented)"), ("INFO", "Demo job finished")]
    return [{"id": i + 1, "ts": _ts(days[i // 2], 6 + i), "level": lv, "logger": "demo", "module": "demo", "lineno": 1,
             "message": m} for i, (lv, m) in enumerate(msgs)]


def _heartbeat(days):
    return [{"id": i + 1, "received_at": _ts(days[i // 2], 6 + i), "timestamp": _ts(days[i // 2], 6 + i), "internet_ok": 1,
             "tailscale_ok": 1, "api_ok": 1, "prefect_ok": 1, "consecutive_failures": 0} for i in range(6)]


def _power(days):
    return [{"id": i + 1, "date": d.isoformat(), "min_w": 2.5, "max_w": 5.5, "avg_w": 3.4, "readings": 1440, "start_wh": 100.0,
             "end_wh": 181.6, "created_at": _ts(d, 23, 59)} for i, d in enumerate(days)]


def _weather(days):
    return [{"id": i + 1, "fetched_at": _ts(d, 1), "date": d.isoformat(), "latitude": START[0], "longitude": START[1],
             "precipitation_sum_mm": 0.0, "temp_max_c": 28.0, "temp_min_c": 22.0} for i, d in enumerate(days)]


def _upload_log(days):
    return [{"id": i + 1, "source": ("demo_bank", "demo_health")[i], "period_start": days[0].isoformat(),
             "period_end": days[2].isoformat(), "row_count": 4, "inferred": 0, "uploaded_at": _ts(days[2], 9)} for i in range(2)]


TRIP_BUILDERS = {
    "places": _places, "location_overland": _overland, "location_shortcuts": _shortcuts, "known_places": _known_places,
    "place_visits": _place_visits, "journal_entries": _journal, "daily_summary": _daily_summary,
    "transactions": _transactions, "fx_rates": _fx, "health_quantity": _steps, "health_heart_rate": _heart_rate,
    "health_sleep": _sleep, "state_of_mind": _mood, "mood_labels": _mood_labels, "cron_results": _crons,
    "log_digest": _logs, "watchdog_heartbeat": _heartbeat, "power_daily": _power, "weather_daily": _weather,
    "upload_log": _upload_log,
}


# ------------------------------------------------------- one dummy row per table
def _tokens(name):
    return name.lower().split("_")


def _auto_value(name, decl, anchor):
    toks, decl = _tokens(name), (decl or "").upper()
    if "lat" in toks or "latitude" in toks:
        return START[0]
    if "lon" in toks or "longitude" in toks:
        return START[1]
    if name.endswith("date"):
        return anchor.isoformat()
    if name.endswith(("_at", "_ts", "timestamp", "_start", "_end", "_seen")) or name in ("ts", "ts_utc"):
        return _ts(anchor)
    if name == "country_code":
        return CC
    if "currency" in toks:
        return "GBP"
    if name.endswith("json") or name in ("raw", "metrics", "payload", "tags"):
        return "{}"
    if decl in ("INTEGER", "BOOLEAN"):
        return 1 if any(t in toks for t in ("count", "attempts")) else 0
    if decl == "REAL":
        return 1.0
    return "demo"


# Columns whose values are constrained (CHECK / enum): table -> {column: value}
OVERRIDES = {
    "journal_entries": {"source": "quick", "provenance": "contemporaneous"},
    "flights": {"source": "manual", "origin_iata": "AAA", "destination_iata": "BBB"},
    "health_gap_events": {"status": "open"},
    "location_noise": {"reason": "accuracy_threshold", "tier": 1},
    "ml_location_segments": {"source": "model"},
    "photo_files": {"path": "placeholder.svg", "thumb_path": "placeholder.svg"},
}


def auto_row(conn, table, anchor):
    """One plausible-looking row, using only the NOT NULL columns of `table`."""
    fks = {r[3]: (r[2], r[4]) for r in conn.execute(f'PRAGMA foreign_key_list("{table}")')}
    row = {}
    for _, name, decl, notnull, _, pk in conn.execute(f'PRAGMA table_info("{table}")'):
        if name in OVERRIDES.get(table, {}):
            row[name] = OVERRIDES[table][name]
        elif name in fks and notnull:
            parent, to = fks[name]
            to = to or next(r[1] for r in conn.execute(f'PRAGMA table_info("{parent}")') if r[5])
            row[name] = conn.execute(f'SELECT "{to}" FROM "{parent}" LIMIT 1').fetchone()[0]
        elif pk and (decl or "").upper() == "INTEGER" and sum(1 for r in conn.execute(f'PRAGMA table_info("{table}")') if r[5]) == 1:
            continue  # autoincrement id
        elif pk and (decl or "").upper() != "INTEGER":
            row[name] = f"demo-{table}"
        elif notnull:
            row[name] = _auto_value(name, decl, anchor)
    return row


def _insert(conn, table, rows):
    for row in rows:
        cols = list(row)
        conn.execute(f'INSERT INTO "{table}" ({",".join(cols)}) VALUES ({",".join("?" * len(cols))})', [row[c] for c in cols])


def _insert_order(conn):
    """Tables ordered so every foreign key's parent comes first.

    Nullable foreign keys that form a cycle (known_places <-> place_visits) are
    ignored when no table is otherwise ready.
    """
    tables = [r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    all_deps, hard_deps = {}, {}
    for t in tables:
        notnull = {r[1] for r in conn.execute(f'PRAGMA table_info("{t}")') if r[3]}
        fks = [(r[2], r[3]) for r in conn.execute(f'PRAGMA foreign_key_list("{t}")') if r[2] != t]
        all_deps[t] = {p for p, _ in fks}
        hard_deps[t] = {p for p, c in fks if c in notnull}
    ordered = []
    while len(ordered) < len(tables):
        todo = [t for t in tables if t not in ordered]
        ready = [t for t in todo if all_deps[t] <= set(ordered)] or \
                [t for t in todo if hard_deps[t] <= set(ordered)][:1]
        if not ready:
            raise RuntimeError("Circular NOT NULL foreign keys; add an override")
        ordered += ready
    return ordered


def populate(conn: sqlite3.Connection, anchor: date | None = None) -> None:
    """Fill an empty demo schema. The trip covers the three days ending at `anchor`."""
    anchor = anchor or datetime.now(timezone.utc).date()
    days = [anchor - timedelta(days=2), anchor - timedelta(days=1), anchor]
    conn.execute("PRAGMA foreign_keys = ON")
    for table in _insert_order(conn):
        if table in TRIP_BUILDERS:
            _insert(conn, table, TRIP_BUILDERS[table](days))
        else:
            _insert(conn, table, [auto_row(conn, table, anchor)])
    conn.commit()
