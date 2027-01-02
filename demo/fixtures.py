"""Invented data for the demo database. Nothing here is copied from real data.

Every table gets one dummy row built from its column types (auto_row), and a
few tables get a small made-up five-day trip on top (TRIP_BUILDERS). The trip
is generic: a fictional "Example City" -> "Sample Harbour" leg placed inside
BOX. It ends yesterday; today's hourly location points are added up to an hour
before the build time, so "last location" is never in the future. To move it, change BOX / START / END only; the leak check rejects any
coordinate outside BOX.
"""
import json
import math
import random
import re
import sqlite3
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

BOX = (10.0, 20.0, -155.0, -145.0)  # lat_min, lat_max, lon_min, lon_max
START = (14.00, -150.00)  # "Example City"
END = (14.60, -149.40)    # "Sample Harbour"
CC, COUNTRY, TZ = "XX", "Exampleland", "Etc/UTC"

# Max rows allowed per table in the demo DB; tables not listed may hold 1 row.
ROW_CAPS = {
    "places": 3, "ml_location_segments": 8, "location_overland": 144, "location_shortcuts": 6, "known_places": 2,
    "place_visits": 2, "journal_entries": 4, "daily_summary": 5, "transactions": 4, "spend_notes": 3,
    "fx_rates": 5, "health_quantity": 15, "health_heart_rate": 6, "health_sleep": 15,
    "state_of_mind": 5, "mood_labels": 5, "cron_results": 6, "log_digest": 6,
    "watchdog_heartbeat": 6, "power_daily": 5, "weather_daily": 5, "upload_log": 2, "transition_timezone": 2,
    # Feature correlations: one invented run (demo/ml_correlations.json, 120 invented days, 8 features)
    "ml_runs": 4, "ml_feature_correlations": 300, "ml_daily_features": 1000,
    # Movement novelty: 60 invented days
    "ml_model_status": 9, "ml_day_facts": 60, "ml_cell_days": 180, "ml_predictions": 1300,
    # Trip phases: three invented runs over the same 60 days
    "ml_segments": 3,
    # Transport mode: invented journey answers
    "ml_labels": 20,
    # Place types: the two demo places, and a stop at one of them on each of the 60 days
    "ml_place_types": 2, "ml_place_groupings": 1, "ml_stay_points": 60,
    # Learned trip phases: two invented types of day over the same 60 days
    "ml_trip_states": 2, "ml_trip_days": 60,
    # Settling in: two invented moves, each measure after each
    "ml_settling_curves": 14,
    # Destination profiles: two invented legs
    "ml_destination_profiles": 2,
    # Day types: the 60 invented days on a map, in two groups
    "ml_day_embeddings": 60, "ml_day_groups": 2,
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


def _overland(days, now=None):
    """Hourly points for every trip day, plus today's hours up to an hour before `now` (staying at the harbour)."""
    rng, rows, n = random.Random(7), [], 0
    last = len(days) - 1
    for di, d in enumerate(days):
        for h in range(24):
            t = (di * 24 + h) / (len(days) * 24 - 1)
            if di < 2:
                lat, lon = START
            elif di == 2:
                lat, lon = _lerp(START, END, h / 23)
            else:
                lat, lon = END
            n += 1
            rows.append({"id": n, "device_id": "demo-device", "timestamp": _ts(d, h),
                         "latitude": round(lat + rng.uniform(-0.002, 0.002), 5),
                         "longitude": round(lon + rng.uniform(-0.002, 0.002), 5),
                         "altitude": 5.0, "speed": 0.0 if di != 2 else 8.0, "horizontal_accuracy": 10.0,
                         "motion": "stationary" if di != 2 else "driving", "battery_level": round(0.9 - t * 0.4, 2),
                         "place_id": 1 if di < 2 else 2 if di > 2 else None, "inserted_at": _ts(d, h)})
    today = days[last] + timedelta(days=1)
    if now is not None and now.date() == today:
        for h in range(24):
            if datetime(today.year, today.month, today.day, h, tzinfo=timezone.utc) > now - timedelta(hours=1):
                break
            n += 1
            rows.append({"id": n, "device_id": "demo-device", "timestamp": _ts(today, h),
                         "latitude": round(END[0] + rng.uniform(-0.002, 0.002), 5),
                         "longitude": round(END[1] + rng.uniform(-0.002, 0.002), 5),
                         "altitude": 5.0, "speed": 0.0, "horizontal_accuracy": 10.0, "motion": "stationary",
                         "battery_level": 0.5, "place_id": 2, "inserted_at": _ts(today, h)})
    return rows


def _shortcuts(days):
    days = days[-3:]
    return [{"id": i + 1, "timestamp": _ts(days[i // 2], 9 + 6 * (i % 2)), "latitude": START[0] if i < 2 else END[0],
             "longitude": START[1] if i < 2 else END[1], "device": "demo-phone", "battery": 80, "place_id": 1 if i < 2 else 2,
             "created_at": _ts(days[i // 2], 9)} for i in range(6)]


def _known_places(days):
    return [{"id": 1, "label": "Demo Home Base", "latitude": START[0], "longitude": START[1], "place_id": 1,
             "first_seen": _ts(days[0]), "visit_count": 1, "total_time_mins": 2880},
            {"id": 2, "label": "Demo Harbour", "latitude": END[0], "longitude": END[1], "place_id": 2,
             "first_seen": _ts(days[-2]), "visit_count": 1, "total_time_mins": 1440}]


def _place_visits(days):
    return [{"id": 1, "known_place_id": 1, "arrived_at": _ts(days[0], 0), "departed_at": _ts(days[2], 0), "duration_mins": 2880},
            {"id": 2, "known_place_id": 2, "arrived_at": _ts(days[-2], 0), "duration_mins": 1440}]


JOURNAL_TEXTS = [
    "Settled into Example City. A slow morning, a long walk by the water and a very good coffee. Nothing was planned, "
    "which was the plan. (Invented demo text.)",
    "Spent the day sorting the route ahead: packed, repacked, and found a market with excellent fruit. Early night. "
    "(Invented demo text.)",
    "Left Example City by road. Stopped at Midway Point for lunch and watched the ferries for an hour. Tired but happy. "
    "(Invented demo text.)",
    "Written the morning after: we reached Sample Harbour in the evening. The harbour lights are what I remember most. "
    "(Invented demo text.)",
]


def _journal(days):
    where = [(START, 1), (START, 1), ((14.30, -149.70), 3), (END, 2)]
    rows = []
    for i, text in enumerate(JOURNAL_TEXTS):
        d, retro = days[i], i == 3
        (lat, lon), place = where[i]
        rows.append({"id": f"demo-entry-{i + 1}", "ts_utc": _ts(days[i + 1], 9) if retro else _ts(d, 20),
                     "local_date": d.isoformat(), "tz": TZ, "utc_offset": "+00:00",
                     "covers_start": d.isoformat() if retro else None, "covers_end": d.isoformat() if retro else None,
                     "lag_days": 1 if retro else 0, "source": "retro" if retro else "quick",
                     "provenance": "retro" if retro else "contemporaneous", "text": text, "rating": 6 + i % 3,
                     "energy": 3, "tags": "demo", "mood_self": 4, "latitude": lat, "longitude": lon, "place_id": place,
                     "created_at": _ts(days[i + 1], 9) if retro else _ts(d, 20)})
    return rows


PHOTO_DAY = 3   # index into the trip: the day with the retro journal entry, at Sample Harbour


def _photo_metadata(days):
    """One invented photo (id 1) on a journal day, so the day view, gallery and lightbox have something to show."""
    d = days[PHOTO_DAY]
    return [{"id": 1, "file_path": "demo/harbour.svg", "filename": "harbour.svg", "file_extension": "svg",
             "taken_at": _ts(d, 18, 30), "local_date": d.isoformat(), "latitude": END[0], "longitude": END[1],
             "media_type": "photo", "width": 640, "height": 480, "is_screenshot": 0, "is_screen_recording": 0}]


def _daily_summary(days):
    rows = []
    for i, d in enumerate(days):
        rows.append({"id": i + 1, "date": d.isoformat(), "timezone": TZ, "utc_offset": "+00:00", "country_code": CC,
                     "country": COUNTRY, "city": ("Example City", "Example City", "Midway Point", "Sample Harbour", "Sample Harbour")[i],
                     "dominant_place_id": (1, 1, 3, 2, 2)[i], "location_points": 24, "overland_points": 24, "distinct_places": 1,
                     "was_in_transit": int(i == 2), "steps": 6000 + 1500 * i, "distance_km": 4.5 + i, "resting_hr": 58.0,
                     "sleep_hours": 7.2, "avg_valence": 0.4, "mood_entries": 1, "mood_classification": "Pleasant",
                     "spend_gbp": 20.0 + 5 * i, "spend_currency": "GBP", "transaction_count": 1, "temp_max_c": 28.0,
                     "temp_min_c": 22.0, "photo_count": int(i == PHOTO_DAY), "journal_written": int(i < 4), "journal_entry_count": int(i < 4),
                     "journal_complete": int(i < 4), "health_complete": 1, "location_complete": 1, "pi_complete": 1,
                     "spend_complete": 1, "weather_complete": 1, "health_data_ok": 1, "computed_at": _ts(d, 23, 30)})
    return rows


def _transactions(days):
    items = [("Demo Cafe", -4.5), ("Demo Market", -18.2), ("Demo Ferry", -12.0), ("Demo Top-up", 50.0)]
    return [{"id": f"demo-tx-{i + 1}", "source": "demo", "bank": "Demo Bank", "timestamp": _ts(days[-3:][min(i, 2)], 10 + i),
             "amount": a, "currency": "GBP", "amount_gbp": a, "description": name, "merchant": name,
             "transaction_type": "card", "state": "completed", "category": "Demo", "raw": "{}"}
            for i, (name, a) in enumerate(items)]


def _spend_notes(days):
    """Three invented spend notes: one paired with a demo transaction, one waiting, one needing review."""
    when = lambda i: _ts(days[-3:][min(i, 2)], 10 + i, 1)  # noqa: E731  (just after the demo transaction it describes)
    rows = [("demo-note-1", "Demo Cafe", 4.5, "flat white, first of the day", "matched", "demo-tx-1"),
            ("demo-note-2", "Demo Market", 18.2, "picnic things for the harbour", "pending", None),
            ("demo-note-3", "Demo Ferry", 12.0, "ferry to the island", "ambiguous", None)]
    return [{"id": nid, "bank": "demo", "noted_at": when(i), "received_at": when(i), "description": text,
             "parse_status": "parsed", "amount": amount, "currency": "GBP", "merchant": merchant, "status": status,
             "matched_tx_id": tx, "matched_tx_source": "demo" if tx else None,
             "matched_tx_currency": "GBP" if tx else None, "matched_table": "transactions" if tx else None}
            for i, (nid, merchant, amount, text, status, tx) in enumerate(rows)]


def _fx(days):
    return [{"id": i + 1, "date": d.isoformat(), "source_currency": "GBP", "target_currency": "USD", "rate": 1.25 + i * 0.001,
             "timestamp": _ts(d, 0), "created_at": _ts(d, 0)} for i, d in enumerate(days)]


def _quantity(days):
    """Metric names as Apple Health sends them: the Health pages ask for these exact strings."""
    metrics = (("Step Count", "count", 6000.0, 1500), ("Apple Exercise Time", "min", 20.0, 8),
               ("Resting Heart Rate", "count/min", 56.0, 1))
    return [{"id": len(metrics) * i + j + 1, "timestamp": _ts(d, 23), "metric": metric, "value": start + step * i,
             "unit": unit, "source": "demo", "created_at": _ts(d, 23)}
            for i, d in enumerate(days) for j, (metric, unit, start, step) in enumerate(metrics)]


def _heart_rate(days):
    days = days[-3:]
    return [{"id": i + 1, "timestamp": _ts(days[i // 2], 8 + 8 * (i % 2)), "min_bpm": 52.0, "avg_bpm": 68.0, "max_bpm": 110.0,
             "source": "demo", "created_at": _ts(days[i // 2], 8)} for i in range(6)]


def _sleep(days):
    """One night per day in the watch's stage names, 23:00 to 06:30."""
    rows = []
    for d in days:
        start = datetime.fromisoformat(_ts(d - timedelta(days=1), 23).replace("Z", "+00:00"))
        for stage, hours in (("Core", 4.5), ("Deep", 1.25), ("REM", 1.75)):
            end = start + timedelta(hours=hours)
            rows.append({"id": len(rows) + 1, "start_ts": start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                         "end_ts": end.strftime("%Y-%m-%dT%H:%M:%SZ"), "stage": stage, "duration_hr": hours,
                         "source": "demo", "created_at": _ts(d, 7)})
            start = end
    return rows


def _workouts(days):
    d = days[-1]
    return [{"id": "demo-workout-1", "name": "Walking", "start_ts": _ts(d, 12), "end_ts": _ts(d, 12, 35),
             "duration_s": 2100, "is_indoor": 0, "active_energy_kcal": 140.0, "distance_m": 2800.0, "hr_avg": 104.0,
             "hr_max": 128.0}]


def _mood(days):
    return [{"id": f"demo-som-{i + 1}", "kind": "daily_mood", "start_ts": _ts(d, 20), "end_ts": _ts(d, 20, 1), "valence": 0.4,
             "classification": "Pleasant", "uploaded_at": _ts(d, 20, 2)} for i, d in enumerate(days)]


def _mood_labels(days):
    return [{"id": i + 1, "som_id": f"demo-som-{i + 1}", "label": "Content"} for i in range(len(days))]


def _crons(days):
    days = days[-3:]
    jobs = ["demo_daily_summary", "demo_fx_update", "demo_backup"]
    return [{"id": i + 1, "job_name": jobs[i % 3], "ran_at": _ts(days[i // 2], 4), "date": days[i // 2].isoformat(),
             "success": 1, "duration_s": 3.2, "metrics": json.dumps({"rows": 1})} for i in range(6)]


def _logs(days):
    days = days[-3:]
    msgs = [("INFO", "Demo service started"), ("INFO", "Demo upload received"), ("WARNING", "Demo: slow response (invented)"),
            ("INFO", "Demo backup completed"), ("ERROR", "Demo: example error for display (invented)"), ("INFO", "Demo job finished")]
    return [{"id": i + 1, "ts": _ts(days[i // 2], 6 + i), "level": lv, "logger": "demo", "module": "demo", "lineno": 1,
             "message": m} for i, (lv, m) in enumerate(msgs)]


def _heartbeat(days):
    days = days[-3:]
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
             "period_end": days[-1].isoformat(), "row_count": 4, "inferred": 0, "uploaded_at": _ts(days[-1], 9)} for i in range(2)]


# ------------------------------------------------- feature correlations (ML page)
ML_FIXTURE = Path(__file__).with_name("ml_correlations.json")
_ML_COLUMNS = ("view", "lag", "feature_x", "feature_y", "n", "n_eff", "spearman_rho", "pearson_r", "ci_low", "ci_high",
               "p_value", "q_value", "split_half_ok", "structural", "robust")


def _ml_fixture():
    return json.loads(ML_FIXTURE.read_text())


def _ml_shift(days):
    """Days to add to the fixture's dates so its last day is the demo's last trip day."""
    return (days[-1] - date.fromisoformat(_ml_fixture()["last_date"])).days


def _ml_runs(days):
    fx = _ml_fixture()
    return [{"id": 1, "model": "feature_correlations", "version": fx["version"], "status": "success",
             "compute_host": "demo", "started_at": _ts(days[-1], 9, 40), "finished_at": _ts(days[-1], 9, 41),
             "days_used": fx["days_used"], "features_used": len(fx["notes"]["features"]),
             "params_json": json.dumps(fx["params"]), "notes": json.dumps(fx["notes"])},
            {"id": 2, "model": "loc_transport", "version": "1", "status": "success", "compute_host": "demo",
             "started_at": _ts(days[-1], 9, 45), "finished_at": _ts(days[-1], 9, 46), "serving": 1,
             "params_json": json.dumps({"classes": ["car", "train", "walk"]}),
             "scores_json": json.dumps({
                 "model": {"mode_f1": 0.81, "f1_car": 0.78, "n_car": 14, "f1_train": 0.72, "n_train": 11,
                           "f1_walk": 0.93, "n_walk": 21},
                 "simple": {"mode_f1": 0.52, "f1_car": 0.61, "n_car": 14, "f1_train": 0.0, "n_train": 11,
                            "f1_walk": 0.95, "n_walk": 21}})},
            {"id": 3, "model": "loc_embeddings", "version": "1", "status": "success", "compute_host": "demo",
             "started_at": _ts(days[-1], 9, 47), "finished_at": _ts(days[-1], 9, 48), "serving": 1,
             "params_json": json.dumps({"method": "pca"}),
             "scores_json": json.dumps({
                 "model": {"rebuild_error": 0.47, "steadiness": 0.58, "groups": 2, "grouped_share": 0.8},
                 "simple": {"rebuild_error": 0.42, "steadiness": 0.71, "groups": 2, "grouped_share": 0.9}})},
            {"id": 4, "model": "categoriser_eval", "version": "1", "status": "success", "compute_host": "demo",
             "started_at": _ts(days[-1], 9, 55), "finished_at": _ts(days[-1], 9, 56),
             "notes": json.dumps(_categoriser_report(days))}]


def _categoriser_report(days):
    """Invented: how two ways of naming a transaction's category did on 40 reviewed ones."""
    def method(key, name, right, coverage):
        per = {"Food": {"support": 24, "precision": right, "recall": right, "f1": right},
               "Transport": {"support": 16, "precision": right, "recall": right, "f1": right}}
        return {"key": key, "name": name, "accuracy_sub": right, "accuracy_cat": min(right + 0.05, 1),
                "interval_sub": [right - 0.08, right + 0.08], "coverage": coverage, "openai_share": 0.2,
                "new_names": {"accuracy_sub": right - 0.1}, "per_category": per,
                "confusion": {"Food": {"Food": 21, "Transport": 3}, "Transport": {"Transport": 14, "Food": 2}},
                "calibration": {"ece": 0.04, "bins": [{"from": 0.6, "confidence": 0.65, "n": 10, "accuracy": 0.6},
                                                      {"from": 0.8, "confidence": 0.9, "n": 30, "accuracy": 0.87}]}}
    return {"generated_at": _ts(days[-1], 9, 56), "llm": None, "shadow": None,
            "holdout": {"n": 40, "new_names": 7, "from": (days[-1] - timedelta(days=20)).isoformat(), "to": days[-1].isoformat()},
            "methods": [method("live", "What the live flow does today", 0.88, 1.0),
                        method("layered", "Memory, then the local model, then OpenAI", 0.9, 1.0),
                        method("memory_live", "Merchant memory as it is today", 0.62, 0.7)]}


def _ml_labels(days):
    """Twenty invented journey answers, one a day."""
    dates = _novelty_dates(days)[-20:]
    return [{"id": i + 1, "kind": "ml_journey_mode", "ref_key": f"{d}T09:00:00Z", "start_ts": f"{d}T09:00:00Z",
             "end_ts": f"{d}T09:20:00Z", "value": ("walk", "car", "walk", "train", "bus")[i % 5], "source": "review"}
            for i, d in enumerate(dates)]


def _ml_correlations(days):
    return [{"run_id": 1, **{c: r[c] for c in _ML_COLUMNS}} for r in _ml_fixture()["correlations"]]


def _ml_daily_features(days):
    shift = timedelta(days=_ml_shift(days))
    return [{"run_id": 1, "date": (date.fromisoformat(d) + shift).isoformat(), "feature": f, "value": v, "baseline": b,
             "country_code": cc} for d, f, v, b, cc in _ml_fixture()["daily_features"]]


def _compute_power(days):
    """One invented wake of the GPU PC with a power-guard report (shadow mode, 24 h limit, a lease)."""
    now = datetime.now(timezone.utc).replace(microsecond=0)
    iso = lambda d: d.strftime("%Y-%m-%dT%H:%M:%SZ")
    boot = now - timedelta(hours=2)
    hb = {"guard_version": "2", "mode": "shadow", "boot_time": iso(boot), "situation": "wake", "reason": "lease",
          "deadline": iso(now + timedelta(hours=26)), "humans": [], "wsl_up": True, "action": "none",
          "lease_source": "online", "ssh_logins": []}
    return [{"id": 1, "woken_at": iso(boot), "source": "dashboard", "lease_until": iso(now + timedelta(hours=26)),
             "lease_reason": "demo training run", "lease_set_at": iso(boot), "last_heartbeat_at": iso(now - timedelta(minutes=4)),
             "last_heartbeat_json": json.dumps(hb), "booted_at": iso(boot), "notified_json": "{}"}]


def _timezones(days):
    """Two invented zones so the Dashboard's trip-time switch shows a change: the trip starts on UTC and moves to UTC+2
    on the travel day. Etc/ zones have no city, so nothing points at a real place."""
    return [{"id": 1, "transitioned_at": _ts(days[0], 0), "from_tz": None, "to_tz": TZ, "from_offset": None,
             "to_offset": "+00:00"},
            {"id": 2, "transitioned_at": _ts(days[2], 14), "from_tz": TZ, "to_tz": "Etc/GMT-2", "from_offset": "+00:00",
             "to_offset": "+02:00"}]


# ------------------------------------------- movement novelty (ML and Patterns pages)
NOVELTY_DAYS = 60


def _novelty_dates(days):
    return [(days[-1] - timedelta(days=NOVELTY_DAYS - 1 - i)).isoformat() for i in range(NOVELTY_DAYS)]


def _ml_model_status(days):
    return [{"model": "loc_place_clusters", "mode": "shadow", "can_train": 1, "can_show": 1, "metric": "place_match",
             "reason": "Groups stops into places; shown beside the places you named.", "model_score": 0.78,
             "simple_score": 0.64, "last_run_at": _ts(days[-1], 9, 50)},
            {"model": "loc_novelty", "mode": "shadow", "can_train": 0, "can_show": 1, "metric": "mae",
             "reason": "A count of new ground, so there is nothing to train.", "last_run_at": _ts(days[-1], 9, 50)},
            {"model": "loc_routine", "mode": "shadow", "can_train": 1, "can_show": 1, "metric": "log_loss",
             "reason": "Predicts each waking hour from earlier days only.", "model_score": 0.41, "simple_score": 0.46,
             "serving_run_id": 1, "last_run_at": _ts(days[-1], 9, 50)},
            {"model": "loc_place_types", "mode": "shadow", "can_train": 0, "can_show": 1, "metric": "family_match",
             "reason": "Guessing by a rule until enough places are answered.", "last_run_at": _ts(days[-1], 9, 50)},
            {"model": "loc_transport", "mode": "shadow", "can_train": 1, "can_show": 1, "metric": "mode_f1",
             "reason": "Learns how you travelled from your answers and workouts.", "model_score": 0.81,
             "simple_score": 0.52, "last_run_at": _ts(days[-1], 9, 50)},
            {"model": "loc_embeddings", "mode": "shadow", "can_train": 1, "can_show": 1, "metric": "rebuild_error",
             "reason": "A prototype: the groups are provisional until 365 days (60 so far).", "model_score": 0.47,
             "simple_score": 0.42, "serving_run_id": 3, "last_run_at": _ts(days[-1], 9, 50)},
            {"model": "loc_destinations", "mode": "shadow", "can_train": 0, "can_show": 1, "metric": "mae",
             "reason": "Medians of each leg, so there is nothing to train. Legs are grouped once there are 8 (2 now).",
             "last_run_at": _ts(days[-1], 9, 50)},
            {"model": "loc_phases", "mode": "shadow", "can_train": 1, "can_show": 1, "metric": "phase_agreement",
             "reason": "Finds types of day from the daily measures; the rule still sets every phase.",
             "last_run_at": _ts(days[-1], 9, 50)},
            {"model": "loc_settling", "mode": "shadow", "can_train": 1, "can_show": 1, "metric": "move_error_ratio",
             "reason": "A curve needs a move of 4 or more days before a number is given.",
             "last_run_at": _ts(days[-1], 9, 50)}]


def _day_group(i):
    """Invented: every third day is a day out."""
    return 1 if i % 3 == 0 else 0


def _ml_day_embeddings(days):
    rng, dates = random.Random(15), _novelty_dates(days)
    rows = []
    for i, d in enumerate(dates):
        group = _day_group(i)
        similar = dates[i - 3] if i >= 3 else dates[i + 3]
        matches = [{"key": "steps", "label": "steps", "this": 14000 if group else 5000, "that": 13500 if group else 5200}]
        rows.append({"date": d, "embedding_json": "[0.0]", "umap_x": 4 * group + rng.gauss(0, 0.7),
                     "umap_y": 2 * group + rng.gauss(0, 0.7), "reconstruction_error": 0.3,
                     "cluster_label": str(group), "confidence": 0.9, "similar_json": json.dumps({"date": similar, "matches": matches}),
                     "model_version": "run-3"})
    return rows


def _ml_day_groups(days):
    out = lambda label, group, usual, higher: {"key": "steps", "label": label, "group": group, "usual": usual,
                                               "higher": higher}
    return [{"group_id": g, "n_days": sum(_day_group(i) == g for i in range(NOVELTY_DAYS)), "missing_share": 0.05,
             "stands_out_json": json.dumps([out("steps", 14000 if g else 5000, 8000, bool(g))]), "active": 1,
             "run_id": 3, "name": "Out and about" if g else None} for g in (0, 1)]


def _ml_day_facts(days):
    return [{"date": d, "country_code": CC, "feature_version": 1} for d in _novelty_dates(days)]


def _ml_cell_days(days):
    """Grid squares (TravelNet's ~100 m grid) around the demo trip: most days at one end, a few on the way between."""
    rng, rows, dates = random.Random(11), [], _novelty_dates(days)

    def square(lat, lon):
        lat_i = math.floor(lat / 0.0009)
        return lat_i, math.floor(lon / (0.0009 / math.cos(math.radians((lat_i + 0.5) * 0.0009))))

    for i, d in enumerate(dates):
        if 20 <= i < 24:          # the journey, a stretch of it each day
            squares = [square(*_lerp(START, END, ((i - 20) * 3 + n + 0.5) / 12)) for n in range(3)]
        else:                     # the square you sleep in, and two streets near it
            lat, lon = START if i < 20 else END
            near = [square(lat + a * 0.0009, lon + b * 0.00093) for a in range(-3, 4) for b in range(-3, 4) if a or b]
            squares = [square(lat, lon), *rng.sample(near, 2)]
        rows += [{"lat_i": lat_i, "lon_i": lon_i, "date": d, "n_points": rng.randint(1, 40)} for lat_i, lon_i in squares]
    return rows


def _ml_predictions(days):
    """Novelty falls away through the warm-up, then jumps now and again on a day out."""
    rng, rows = random.Random(12), []
    for i, d in enumerate(_novelty_dates(days)):
        new = max(0.05, 0.9 - i * 0.03) if i < 28 else rng.choice((0.05, 0.1, 0.15, 0.2, 0.6))
        occasional = round((1 - new) * rng.uniform(0.2, 0.5), 3)
        split = (("model", "new", new), ("model", "occasional", occasional), ("model", "routine", 1 - new - occasional),
                 ("simple", "new", min(1.0, new + 0.08)))
        rows += [{"model": "loc_novelty", "ts_key": d, "key": key, "value": round(value, 3), "source": source}
                 for source, key, value in split]
    return rows + _routine_predictions(days)


def _routine_predictions(days):
    """A month of invented hour chances (out in the daytime on weekdays) and each finished day's surprise."""
    rng, rows = random.Random(13), []
    dates = _novelty_dates(days)[-30:]
    for i, d in enumerate(dates):
        finished, weekday = i < len(dates) - 1, date.fromisoformat(d).weekday() < 5
        surprises = []
        for hour in range(7, 23):
            chance = round((0.8 if weekday and 9 <= hour < 17 else 0.15) + rng.uniform(-0.07, 0.07), 3)
            away = int(rng.random() < chance) if finished else None
            for source, value in (("model", chance), ("simple", round(min(0.96, chance + 0.06), 3))):
                surprise = None if away is None else round(-math.log(value if away else 1 - value), 3)
                rows.append({"model": "loc_routine", "ts_key": f"{d}T{hour:02d}", "key": "", "value": value,
                             "actual": away, "surprise": surprise, "source": source})
                if source == "model" and surprise is not None:
                    surprises.append(surprise)
        if finished:
            rows.append({"model": "loc_routine", "ts_key": d, "key": "day", "value": None, "source": "simple",
                         "actual": round(sum(surprises) / len(surprises), 3), "surprise": round(rng.random(), 2)})
    return rows


def _ml_stay_points(days):
    rows = []
    for i, d in enumerate(_novelty_dates(days)):
        place = 1 if i % 5 else 2
        rows.append({"start_ts": f"{d}T10:00:00Z", "end_ts": f"{d}T14:00:00Z", "local_date": d, "tz": "UTC",
                     "lat": START[0], "lon": START[1], "duration_mins": 240 + 30 * (i % 4), "known_place_id": place,
                     "feature_version": 1})
    return rows


def _ml_place_types(days):
    first = f"{_novelty_dates(days)[0]}T00:00:00Z"
    return [{"id": 1, "known_place_id": 1, "family": "sleep", "confidence": 1.0, "source": "label", "valid_from": first},
            {"id": 2, "known_place_id": 2, "family": "outdoors", "confidence": 0.7, "source": "rule", "valid_from": first}]


def _ml_place_groupings(days):
    return [{"week": "2030-W01", "method": "kmeans-4", "n_groups": 4, "n_places": 24, "steadiness": 0.72,
             "agreement": 0.8, "groups_json": "{}"}]


def _ml_segments(days):
    dates = _novelty_dates(days)
    rows = []
    for label, first, last, extra in (("moving", 0, 11, {}),
                                      ("settled", 12, 47, {"open": False, "away_nights": 2, "name": "Demo stay", "purpose": "working"}),
                                      ("moving", 48, NOVELTY_DAYS - 1, {})):
        detail = {"first": dates[first], "last": dates[last], "days": last - first + 1, **extra}
        rows.append({"start_ts": f"{dates[first]}T00:00:00Z", "end_ts": f"{dates[last]}T23:59:59Z", "label": label,
                     "source": "rule", "country_code": CC, "base_place_id": 1 if extra else None,
                     "confirmed_at": _ts(days[-1], 9) if extra else None, "detail_json": json.dumps(detail)})
    return rows


def _ml_trip_states(days):
    averages = lambda away, changed: json.dumps({"hours_away": away, "base_changed": changed})
    return [{"state_id": 1, "proposed": "Based in one place", "name": "Demo days", "default_phase": "settled",
             "averages_json": averages(4.0, 0.0), "n_days": 36, "active": 1},
            {"state_id": 2, "proposed": "On the road", "default_phase": "moving",
             "averages_json": averages(11.0, 0.6), "n_days": 24, "active": 1}]


def _ml_trip_days(days):
    return [{"date": d, "past_state": 1 if 14 <= i < 50 else 2, "full_state": 1 if 12 <= i < 48 else 2}
            for i, d in enumerate(_novelty_dates(days))]


def _ml_settling_curves(days):
    """Invented curves: every measure starts off its usual level after a move and wears off."""
    usual = {"sleep_midpoint": 3.5, "sleep_hours": 7.2, "resting_hr": 58, "hrv": 65, "steps": 11000, "spend": 30,
             "hours_away": 5}
    rng, rows = random.Random(13), []
    for move, shift in ((_novelty_dates(days)[30], -7.0), (_novelty_dates(days)[0], -5.0)):
        for measure, level in usual.items():
            points = [round(level * (1 + 0.2 * math.exp(-d / 5) + rng.uniform(-0.05, 0.05)), 2) for d in range(30)]
            rows.append({"move_date": move, "measure": measure, "usual": level, "jump": None, "tau_days": None,
                         "tau_low": None, "tau_high": None, "n_days": 30, "counts": 0, "shift_hours": shift,
                         "points_json": json.dumps(points)})
    return rows


def _ml_destination_profiles(days):
    """Two invented legs, a stay in one place and then a week or more on the move."""
    dates = _novelty_dates(days)
    keys = ("hours_away", "distance_km", "places_visited", "new_places", "max_km_from_base", "minutes_walking",
            "sleep_hours", "mood", "steps", "active_kcal")
    legs = (("base", dates[0], dates[39], (3, 5, 2, 0.4, 1.5, 80, 7.3, 0.3, 9000, 500), 45.0),
            ("road", dates[40], None, (7, 40, 4, 1.8, 12, 110, 7.0, 0.5, 13000, 800), 80.0))
    rows = []
    for i, (kind, start, end, typical, spend) in enumerate(legs):
        n = 37 if kind == "base" else 17
        other = legs[1 - i]
        features = {
            "kind": kind, "days": n + 3, "used_days": n, "first_country": CC,
            "measures": {k: {"value": v, "low": None if k == "new_places" else round(v * 0.8, 2),
                             "high": None if k == "new_places" else round(v * 1.2, 2), "n": n}
                         for k, v in zip(keys, typical)},
            "spend": {"days": n, "per_day": spend,
                      "categories": {"Food & Dining": spend * 0.4, "Groceries": spend * 0.35,
                                     "Transportation": spend * 0.25}},
            "costs": {name: {"median": round(price * (1 + 0.2 * i), 2), "n": 12, "vs_first": 1 + 0.2 * i}
                      for name, price in (("groceries", 12), ("eating_out", 14), ("drinks", 6), ("transport", 3))},
            "closest": [{"country_code": CC, "start": other[1], "distance": 1.4, "differs": "distance_km"}],
        }
        rows.append({"country_code": CC, "leg_start_date": start, "leg_end_date": end,
                     "features_json": json.dumps(features), "model_version": "1"})
    return rows


# Invented journeys for the travel log: (trip day, from, to, mode, source, minutes, metres, start, end, bend). ``bend``
# bows the line so it does not look ruled. The line is kept beside the features, as the demo has no fine-grained GPS.
def _ml_location_segments(days):
    near = lambda p, dlat, dlon: (p[0] + dlat, p[1] + dlon)
    trips = [
        (2, (8, 5), (10, 40), "train", "label", 155, 91800, START, END, 0.12),
        (2, (12, 10), (12, 31), "walk", "rule", 21, 1500, END, near(END, 0.008, -0.007), 0.002),
        (2, (18, 2), (18, 24), "road", "rule", 22, 7400, near(END, 0.008, -0.007), near(END, -0.025, 0.03), 0.009),
        (3, (9, 0), (9, 34), "walk", "label", 34, 2600, END, near(END, 0.014, 0.009), 0.004),
        (3, (13, 20), (13, 52), "cycle", "rule", 32, 8100, near(END, 0.014, 0.009), near(END, -0.03, -0.02), 0.012),
        (4, (10, 15), (10, 33), "walk", "rule", 18, 1300, END, near(END, -0.007, 0.007), 0.002),
        (4, (15, 40), (16, 25), "unknown", "rule", 45, 12600, near(END, -0.007, 0.007), near(END, 0.06, 0.05), 0.02),
    ]
    rows = []
    for n, (day, start, end, mode, source, mins, metres, a, b, bend) in enumerate(trips, 1):
        line = []
        for i in range(21):
            lat, lon = _lerp(a, b, i / 20)
            bow = bend * math.sin(math.pi * i / 20)
            line.append([round(lon - bow, 5), round(lat + bow, 5)])
        rows.append({"id": n, "start_ts": _ts(days[day], *start), "end_ts": _ts(days[day], *end), "mode": mode,
                     "distance_m": metres, "duration_mins": mins, "mean_speed_kph": round(metres / mins * 0.06, 1),
                     "source": source, "features_json": json.dumps({"rule_mode": mode, "demo_line": line})})
    return rows


TRIP_BUILDERS = {
    "ml_location_segments": _ml_location_segments,
    "ml_destination_profiles": _ml_destination_profiles,
    "ml_day_embeddings": _ml_day_embeddings, "ml_day_groups": _ml_day_groups,
    "ml_settling_curves": _ml_settling_curves,
    "ml_trip_states": _ml_trip_states, "ml_trip_days": _ml_trip_days,
    "ml_segments": _ml_segments, "ml_labels": _ml_labels,
    "ml_stay_points": _ml_stay_points, "ml_place_types": _ml_place_types, "ml_place_groupings": _ml_place_groupings,
    "places": _places, "location_overland": _overland, "location_shortcuts": _shortcuts, "known_places": _known_places,
    "place_visits": _place_visits, "journal_entries": _journal, "daily_summary": _daily_summary,
    "transactions": _transactions, "spend_notes": _spend_notes, "fx_rates": _fx, "health_quantity": _quantity, "health_heart_rate": _heart_rate,
    "health_sleep": _sleep, "workouts": _workouts, "state_of_mind": _mood, "mood_labels": _mood_labels, "cron_results": _crons,
    "log_digest": _logs, "watchdog_heartbeat": _heartbeat, "power_daily": _power, "weather_daily": _weather,
    "upload_log": _upload_log, "ml_model_status": _ml_model_status, "ml_day_facts": _ml_day_facts,
    "ml_cell_days": _ml_cell_days, "ml_predictions": _ml_predictions, "ml_runs": _ml_runs, "ml_feature_correlations": _ml_correlations,
    "ml_daily_features": _ml_daily_features, "compute_power": _compute_power,
    "transition_timezone": _timezones, "photo_metadata": _photo_metadata,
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
    "ml_baselines": {"scope": "phase", "scope_key": f"{CC}|settled"},    # CHECK (kind, country, phase)
    "visit_sub_places": {"source": "auto"},
    "category_feedback": {"verdict": "confirmed"},
    "review_queue": {"domain": "finance", "status": "open", "kind": "unique_amount", "title": "Unusual amount"},
    "transaction_aliases": {"merchant_key": "demo cafe", "friendly_name": "Demo Cafe"},
    "merchant_groups": {"name": "Demo Cafe"},
    "merchant_group_keys": {"merchant_key": "demo cafe", "group_id": 1, "excluded": 0},
    "transaction_merchants": {"id": "demo-tx-1", "source": "demo", "currency": "GBP", "group_id": 1, "merchant_key": "demo cafe"},
    "transaction_annotations": {"origin": "manual", "display_name": "Demo Cafe"},
    "bank_accounts": {"mode": "off"},    # CHECK (off, shadow, live): a demo account is never synced
    "periods": {"name": "Demo trip", "kind": "travel", "journal_cadence": "daily"},   # CHECK (travel, home, other) / (daily, weekly, off)
    "photo_files": {"path": "harbour.svg", "thumb_path": "harbour.svg", "width": 640, "height": 480},
    # One invented text description of the demo photo (real ones are written by a vision model on the owner's PC).
    "photo_descriptions": {"model": "demo", "prompt_version": "demo", "status": "ok", "is_current": 1,
                           "summary": "Small boats moored in a calm harbour at sunset, with a quiet waterfront path along the quay.",
                           "place_type": "harbour", "group_size": "none",
                           "keywords_json": '["harbour", "boats", "sunset", "waterfront", "quay"]'},
}


def _check_choice(conn, table, column):
    """The first allowed value of a column declared `CHECK (column IN ('a','b',...))`, else None. A new table with such a
    column then gets a valid demo row without an entry in OVERRIDES."""
    row = conn.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", (table,)).fetchone()
    m = re.search(r"CHECK\s*\(\s*" + re.escape(column) + r"\s+IN\s*\(\s*'([^']*)'", (row[0] if row else "") or "", re.I)
    return m.group(1) if m else None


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
            choice = _check_choice(conn, table, name)
            row[name] = choice if choice is not None else _auto_value(name, decl, anchor)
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


def populate(conn: sqlite3.Connection, anchor: date | None = None, now: datetime | None = None) -> None:
    """Fill an empty demo schema. The trip covers the five days ending at `anchor` (default: yesterday).

    With the default anchor, today's hourly location points up to an hour before `now` are added too.
    """
    if anchor is None:
        now = now or datetime.now(timezone.utc)
        anchor = now.date() - timedelta(days=1)
    days = [anchor - timedelta(days=4 - i) for i in range(5)]
    builders = {**TRIP_BUILDERS, "location_overland": lambda d: _overland(d, now)}
    conn.execute("PRAGMA foreign_keys = ON")
    for table in _insert_order(conn):
        if table in builders:
            _insert(conn, table, builders[table](days))
        else:
            _insert(conn, table, [auto_row(conn, table, anchor)])
    conn.commit()
