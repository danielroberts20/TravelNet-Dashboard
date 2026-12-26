"""The Health hub routes: summary numbers, per-day trends, workouts and mood, sources, and the gap and scan relays.

Reads run against a real SQLite file built from demo/schema.sql. Writes are checked by catching what the Dashboard
would forward to TravelNet, and everything sits behind the login. The test trip is in Melbourne (UTC+11 in December), so
"today" starts at 13:00 UTC the day before (23 hours before NOW).
"""
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pytest

import app as dashboard
import health_hub

TOKEN = os.environ["DASHBOARD_TOKEN"]
XHR = {"X-Requested-With": "XMLHttpRequest"}
SCHEMA = Path(__file__).resolve().parents[1] / "demo" / "schema.sql"
NOW = datetime(2026, 12, 18, 12, 0, tzinfo=timezone.utc)      # 23:00 on 18 December in Melbourne


def ts(hours_ago):
    return (NOW - timedelta(hours=hours_ago)).strftime("%Y-%m-%dT%H:%M:%SZ")


@pytest.fixture
def db(tmp_path):
    path = tmp_path / "travel.db"
    conn = sqlite3.connect(path)
    conn.executescript(SCHEMA.read_text())
    conn.execute("INSERT INTO transition_timezone (transitioned_at, to_tz, to_offset) VALUES (?, 'Australia/Melbourne', '+11:00')", (ts(24 * 60),))
    conn.commit()
    with patch.object(dashboard, "DB_PATH", str(path)):
        yield conn
    conn.close()


@pytest.fixture
def client():
    dashboard.app.config["TESTING"] = True
    c = dashboard.app.test_client()
    c.set_cookie("tn_auth", TOKEN)
    return c


def q(db, metric, value, hours_ago, unit="count", source="Watch"):
    db.execute("INSERT INTO health_quantity (timestamp, metric, value, unit, source) VALUES (?,?,?,?,?)", (ts(hours_ago), metric, value, unit, source))


def hr(db, hours_ago, lo, avg, hi, source="Watch"):
    db.execute("INSERT INTO health_heart_rate (timestamp, min_bpm, avg_bpm, max_bpm, source) VALUES (?,?,?,?,?)", (ts(hours_ago), lo, avg, hi, source))


def sleep(db, start_h, end_h, stage, hours, source="Watch"):
    db.execute("INSERT INTO health_sleep (start_ts, end_ts, stage, duration_hr, source) VALUES (?,?,?,?,?)", (ts(start_h), ts(end_h), stage, hours, source))


def run(db, fn, *args):
    db.commit()
    conn = dashboard.get_db()
    try:
        return fn(conn, dashboard.table_exists, *args)
    finally:
        conn.close()


def summary(db):
    return run(db, health_hub.build_summary, NOW)


# ───────────────────────────── summary ─────────────────────────────

def test_summary_on_an_empty_database_is_all_zeros(tmp_path):
    path = tmp_path / "empty.db"
    conn = sqlite3.connect(path)
    conn.executescript(SCHEMA.read_text())
    conn.commit()
    with patch.object(dashboard, "DB_PATH", str(path)):
        s = run(conn, health_hub.build_summary, NOW)
    assert s["timezone"] == "UTC" and s["latest"]["heart_rate"] is None
    assert s["today"]["steps"] == 0 and s["today"]["sleep"] is None and s["today"]["resting_hr"] is None
    assert s["workouts"]["week_count"] == 0 and s["mood"]["last"] is None
    assert s["queue"] == {"total": 0, "kinds": {}}


def test_today_follows_the_trip_time_zone(db):
    q(db, "Step Count", 1000, 11)       # 12:00 on the 18th in Melbourne: today (local midnight was 23 hours ago)
    q(db, "Step Count", 500, 25)        # 22:00 on the 17th in Melbourne: yesterday
    q(db, "Step Count", 7000, 30)       # inside the 7 days before today
    q(db, "Step Count", 70000, 24 * 9)  # too old for the average
    s = summary(db)
    assert s["timezone"] == "Australia/Melbourne"
    assert s["today"]["steps"] == 1000
    assert s["today"]["steps_avg_7d"] == round((500 + 7000) / 7)


def test_heart_rate_resting_and_latest_per_stream(db):
    hr(db, 2, 55, 70, 120); hr(db, 1, 60, 90, 150); hr(db, 40, 40, 50, 60)     # the last is yesterday
    q(db, "Resting Heart Rate", 52, 30, "count/min"); q(db, "Resting Heart Rate", 49, 6, "count/min")
    s = summary(db)
    assert s["today"]["heart_rate"] == {"lo": 55.0, "avg": 80.0, "hi": 150.0, "n": 2}
    assert s["today"]["resting_hr"]["value"] == 49
    assert s["latest"]["heart_rate"] == ts(1)


def test_last_night_counts_asleep_stages_only(db):
    sleep(db, 18, 17, "Core", 1.0); sleep(db, 17, 16.5, "Awake", 0.5); sleep(db, 16.5, 14, "Deep", 2.5); sleep(db, 14, 12, "REM", 2.0)
    sleep(db, 60, 52, "Core", 8.0)                      # an earlier night, outside the 16-hour window
    s = summary(db)["today"]["sleep"]
    assert s["hours"] == 5.5 and s["stages"] == {"Core": 1.0, "Deep": 2.5, "REM": 2.0}
    assert s["ended"] == ts(12) and s["started"] == ts(18)


def test_workouts_mood_gaps_and_queue(db):
    db.execute("INSERT INTO workouts (name, start_ts, end_ts, duration_s) VALUES ('Outdoor Run', ?, ?, 1800)", (ts(24), ts(23.5)))
    db.execute("INSERT INTO workouts (name, start_ts, end_ts, duration_s) VALUES ('Outdoor Walk', ?, ?, 600)", (ts(48), ts(47.8)))
    db.execute("INSERT INTO workouts (name, start_ts, end_ts, duration_s) VALUES ('Old', ?, ?, 600)", (ts(24 * 20), ts(24 * 20 - 1)))
    db.execute("INSERT INTO state_of_mind (id, kind, start_ts, end_ts, valence, classification) VALUES ('a', 'daily_mood', ?, ?, 0.5, 'pleasant')", (ts(30), ts(30)))
    db.execute("INSERT INTO state_of_mind (id, kind, start_ts, end_ts, valence, classification) VALUES ('b', 'daily_mood', ?, ?, -0.5, 'unpleasant')", (ts(6), ts(6)))
    for status, critical in (("open", 1), ("confirmed", 0), ("resolved", 0), ("unrecoverable", 1)):
        db.execute("INSERT INTO health_gap_events (group_key, metrics, window_start, status, critical, first_seen, last_seen) "
                   "VALUES ('sleep', '{}', ?, ?, ?, ?, ?)", (ts(100), status, critical, ts(100), ts(1)))
    db.execute("INSERT INTO review_queue (domain, kind, ref_key, title, status, created_at) VALUES "
               "('health', 'hr_spike', '1', 'x', 'open', ?), ('health', 'sleep_overlap', '2', 'y', 'dismissed', ?), ('finance', 'unique_amount', '3', 'z', 'open', ?)", (ts(1), ts(1), ts(1)))
    s = summary(db)
    assert s["workouts"]["week_count"] == 2 and s["workouts"]["week_minutes"] == 40 and s["workouts"]["last"]["name"] == "Outdoor Run"
    assert s["mood"]["last"]["classification"] == "unpleasant" and s["mood"]["avg_14d"] == 0.0
    assert s["gaps"]["open"] == 1 and s["gaps"]["confirmed"] == 1 and s["gaps"]["resolved"] == 1 and s["gaps"]["unrecoverable"] == 1
    assert s["gaps"]["critical_open"] == 1 and s["gaps"]["oldest_open"] == ts(100)
    assert s["queue"] == {"total": 1, "kinds": {"hr_spike": 1}}


# ───────────────────────────── trends, body, sources ─────────────────────────────

def test_trends_give_one_row_per_local_day_with_gaps_left_empty(db):
    q(db, "Step Count", 1000, 11); q(db, "Step Count", 500, 25)
    q(db, "Apple Exercise Time", 20, 11, "min")
    hr(db, 11, 60, 80, 100)
    sleep(db, 18, 14, "Deep", 4.0); sleep(db, 14, 12, "REM", 2.0)       # ended on the 18th, local
    t = run(db, health_hub.build_trends, 3, NOW)
    assert [d["day"] for d in t["days"]] == ["2026-12-16", "2026-12-17", "2026-12-18"]
    today = t["days"][-1]
    assert today["steps"] == 1000 and today["exercise_min"] == 20 and today["avg_hr"] == 80.0
    assert today["sleep_h"] == 6.0 and today["deep_h"] == 4.0 and today["rem_h"] == 2.0
    assert t["days"][1]["steps"] == 500
    assert "steps" not in t["days"][0]


def test_trends_clamp_the_number_of_days(db):
    assert len(run(db, health_hub.build_trends, 9999, NOW)["days"]) == health_hub.TREND_MAX_DAYS
    assert len(run(db, health_hub.build_trends, 0, NOW)["days"]) == 1


def test_body_lists_workouts_types_and_mood_with_labels(db):
    db.execute("INSERT INTO workouts (name, start_ts, end_ts, duration_s, distance_m) VALUES ('Outdoor Walk', ?, ?, 1200, 1500)", (ts(10), ts(9)))
    db.execute("INSERT INTO workouts (name, start_ts, end_ts, duration_s, distance_m) VALUES ('Outdoor Walk', ?, ?, 1800, 2500)", (ts(30), ts(29)))
    db.execute("INSERT INTO state_of_mind (id, kind, start_ts, end_ts, valence, classification) VALUES ('s1', 'daily_mood', ?, ?, 0.3, 'slightly_pleasant')", (ts(5), ts(5)))
    db.execute("INSERT INTO mood_labels (som_id, label) VALUES ('s1', 'Calm'), ('s1', 'Content')")
    b = run(db, health_hub.build_body, NOW)
    assert [w["name"] for w in b["workouts"]] == ["Outdoor Walk", "Outdoor Walk"]
    assert b["types"] == [{"name": "Outdoor Walk", "n": 2, "minutes": 50.0, "km": 4.0}]
    assert b["mood"][0]["labels"] == ["Calm", "Content"] and b["mood_avg_14d"] == 0.3


def test_sources_merge_streams_and_list_metrics(db):
    q(db, "Step Count", 10, 5, source="Phone"); q(db, "VO2 Max", 40, 200, "mL/min.kg", source="Watch")
    hr(db, 1, 60, 70, 90, source="Watch"); sleep(db, 10, 8, "Core", 2.0, source="Watch")
    s = run(db, health_hub.build_sources)
    by = {x["source"]: x for x in s["sources"]}
    assert by["Watch"]["rows"] == 3 and sorted(by["Watch"]["streams"]) == ["heart rate", "measurements", "sleep"]
    assert by["Phone"]["rows"] == 1
    assert s["sources"][0]["source"] == "Watch"                         # newest first
    assert {m["metric"] for m in s["metrics"]} == {"Step Count", "VO2 Max"}


# ───────────────────────────── routes ─────────────────────────────

def test_routes_need_a_login(db):
    anon = dashboard.app.test_client()
    for path in ("/api/hub/health", "/api/health/trends", "/api/health/body", "/api/health/sources", "/api/health/gaps"):
        assert anon.get(path).status_code == 401, path
    for path in ("/api/health/gaps/1/exported", "/api/health/gaps/1/dismiss", "/api/health/scan"):
        assert anon.post(path, headers=XHR).status_code == 401, path


def test_read_routes_return_json(client, db):
    q(db, "Step Count", 10, 1)
    db.commit()
    for path in ("/api/hub/health", "/api/health/trends?days=5", "/api/health/trends?days=abc", "/api/health/body", "/api/health/sources"):
        r = client.get(path)
        assert r.status_code == 200, path
        assert isinstance(r.get_json(), dict)


def upstream(status=200, body=b"{}"):
    return SimpleNamespace(status_code=status, content=body, headers={"Content-Type": "application/json"})


def test_gap_list_is_relayed_and_validates_the_status(client):
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b"[]")) as req:
        assert client.get("/api/health/gaps?status=open").status_code == 200
    assert req.call_args.args[1].endswith("/metadata/health-gaps") and req.call_args.kwargs["params"] == {"status": "open"}
    assert client.get("/api/health/gaps?status=bogus").status_code == 400


def test_gap_actions_forward_only_the_expected_fields(client):
    with patch.object(dashboard.requests, "request", return_value=upstream()) as req:
        assert client.post("/api/health/gaps/7/exported", headers=XHR, json={"evil": 1}).status_code == 200
        assert req.call_args.args[:2][0] == "POST" and req.call_args.args[1].endswith("/metadata/health-gaps/7/exported")
        assert req.call_args.kwargs["json"] is None
        client.post("/api/health/gaps/7/dismiss", headers=XHR, json={"note": "watch was off", "evil": 1})
        assert req.call_args.args[1].endswith("/metadata/health-gaps/7/dismiss")
        assert req.call_args.kwargs["json"] == {"note": "watch was off"}
        client.post("/api/health/gaps/7/dismiss", headers=XHR, json={})
        assert req.call_args.kwargs["json"] == {}


def test_scan_is_relayed_to_travelnet(client):
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"hr_spikes": {"raised": 0}}')) as req:
        r = client.post("/api/health/scan", headers=XHR)
    assert r.status_code == 200
    assert req.call_args.args[0] == "POST" and req.call_args.args[1].endswith("/upload/review-queue/scan/health")


def test_a_partly_recorded_night_is_marked_and_left_out_of_trends(db):
    sleep(db, 9, 7, "Core", 2.0)
    ended = summary(db)["today"]["sleep"]["ended"]
    night = ended[:10]
    db.execute("CREATE TABLE fake_labels (night TEXT, issue TEXT)")
    db.execute("CREATE VIEW sleep_night_labels AS SELECT night, issue FROM fake_labels")
    db.execute("INSERT INTO fake_labels VALUES (?, 'watch_died')", (night,))
    assert summary(db)["today"]["sleep"]["issue"] == "watch_died"
    row = next(r for r in run(db, health_hub.build_trends, 14, NOW)["days"] if r["day"] == night)
    assert row["sleep_issue"] == "watch_died" and "sleep_h" not in row


def test_a_flagged_night_accounts_for_a_recent_watch_gap(db):
    db.execute("CREATE TABLE fake_labels (night TEXT, issue TEXT)")
    db.execute("CREATE VIEW sleep_night_labels AS SELECT night, issue FROM fake_labels")
    for start_h, group in ((30, "watch_vitals"), (24 * 9, "watch_vitals"), (30, "other")):
        db.execute("INSERT INTO health_gap_events (group_key, metrics, window_start, status, critical, first_seen, last_seen) "
                   "VALUES (?, '{}', ?, 'open', 1, ?, ?)", (group, ts(start_h), ts(start_h), ts(start_h)))
    assert summary(db)["gaps"]["critical_open"] == 3
    db.execute("INSERT INTO fake_labels VALUES (?, 'watch_died')", (ts(8)[:10],))
    gaps = summary(db)["gaps"]
    assert (gaps["critical_open"], gaps["explained"], gaps["open"]) == (2, 1, 3)
