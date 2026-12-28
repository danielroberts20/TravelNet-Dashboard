"""The Location hub routes: summary numbers, trips, data quality, and the scan relay.

Reads run against a real SQLite file built from demo/schema.sql. The scan write is checked by catching what the
Dashboard would forward to TravelNet, and everything sits behind the login.
"""
import math
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pytest

import app as dashboard
import location_hub

TOKEN = os.environ["DASHBOARD_TOKEN"]
XHR = {"X-Requested-With": "XMLHttpRequest"}
SCHEMA = Path(__file__).resolve().parents[1] / "demo" / "schema.sql"
NOW = datetime(2026, 12, 18, 12, 0, tzinfo=timezone.utc)


def ts(hours_ago):
    return (NOW - timedelta(hours=hours_ago)).strftime("%Y-%m-%dT%H:%M:%SZ")


@pytest.fixture
def db(tmp_path):
    path = tmp_path / "travel.db"
    conn = sqlite3.connect(path)
    conn.executescript(SCHEMA.read_text())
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


def fix(conn, hours_ago, lat=-37.8, lon=144.9, *, battery=0.8, accuracy=10.0):
    conn.execute("INSERT INTO location_overland (device_id, timestamp, latitude, longitude, battery_level, "
                 "horizontal_accuracy) VALUES ('d', ?, ?, ?, ?, ?)", (ts(hours_ago), lat, lon, battery, accuracy))


def shortcut(conn, hours_ago, battery=55):
    conn.execute("INSERT INTO location_shortcuts (timestamp, latitude, longitude, device, battery) VALUES (?, -37.8, 144.9, 'p', ?)",
                 (ts(hours_ago), battery))


def summary(db):
    db.commit()
    conn = dashboard.get_db()
    try:
        return location_hub.build_summary(conn, dashboard.table_exists, NOW)
    finally:
        conn.close()


def quality(db):
    db.commit()
    conn = dashboard.get_db()
    try:
        return location_hub.build_quality(conn, dashboard.table_exists, NOW)
    finally:
        conn.close()


# ───────────────────────────── pure helpers ─────────────────────────────

def test_distance_skips_wobble_and_impossible_hops():
    pts = [("2026-12-18T10:00:00Z", 0.0, 0.0),
           ("2026-12-18T10:01:00Z", 0.0, 0.0001),     # about 11 m: counts
           ("2026-12-18T10:02:00Z", 0.0, 0.00011),    # about 1 m: wobble, skipped
           ("2026-12-18T10:03:00Z", 0.0, 5.0),        # 550 km in a minute: bad fix, skipped
           ("2026-12-18T11:03:00Z", 0.0, 5.01)]
    assert 0.0 < location_hub.distance_km(pts) < 1.5
    assert location_hub.distance_km([]) == 0.0


# ───────────────────────────── summary ─────────────────────────────

def test_summary_on_an_empty_database_is_all_zeros(db):
    s = summary(db)
    assert s["latest"] is None and s["points_today"]["total"] == 0 and s["country"] is None
    assert s["distance_km"] == {"today": 0.0, "week": 0.0, "days": 7}
    assert s["places"]["known"] == 0 and s["queue"] == {"total": 0, "kinds": {}}


def test_latest_fix_picks_the_newer_source_and_normalises_battery(db):
    fix(db, 5, battery=0.4)
    shortcut(db, 1, battery=55)
    s = summary(db)
    assert s["latest"]["source"] == "shortcuts" and s["latest"]["battery"] == 55
    fix(db, 0.5, battery=0.4)
    assert summary(db)["latest"]["source"] == "overland" and summary(db)["latest"]["battery"] == 40


def test_points_today_and_source_mix(db):
    fix(db, 1); fix(db, 2); shortcut(db, 3); fix(db, 30)        # the last is yesterday
    s = summary(db)
    assert s["points_today"] == {"overland": 2, "shortcuts": 1, "total": 3}
    assert s["source_mix_7d"] == {"overland": 3, "shortcuts": 1}


def test_distance_leaves_out_noise_and_imprecise_fixes(db):
    fix(db, 3, lon=144.90); fix(db, 2, lon=144.91)                      # about 0.88 km
    fix(db, 1.5, lon=144.95, accuracy=500.0)                            # too imprecise
    fix(db, 1, lon=144.92)                                              # about 0.88 km from the second fix
    db.commit()
    noisy = db.execute("SELECT id FROM location_overland WHERE horizontal_accuracy = 10 AND longitude = 144.92").fetchone()[0]
    s = summary(db)
    assert 1.5 < s["distance_km"]["today"] < 2.0
    db.execute("INSERT INTO location_noise (overland_id, tier, reason) VALUES (?, 1, 'accuracy_threshold')", (noisy,))
    assert summary(db)["distance_km"]["today"] < 1.0


def test_country_timezone_places_geocode_and_queue(db):
    db.execute("INSERT INTO country_transitions (country_code, country, entered_at, created_at) VALUES ('au', 'Australia', ?, ?)",
               (ts(24 * 5), ts(0)))
    db.execute("INSERT INTO transition_timezone (transitioned_at, to_tz, to_offset) VALUES (?, 'Australia/Melbourne', '+11:00')", (ts(24 * 5),))
    db.execute("INSERT INTO places (lat_snap, lon_snap, created_at) VALUES (1, 1, ?)", (ts(1),))      # not geocoded
    db.execute("INSERT INTO places (lat_snap, lon_snap, created_at, geocoded_at, raw_json) VALUES (2, 2, ?, ?, '{}')", (ts(1), ts(1)))
    db.execute("INSERT INTO known_places (id, label, latitude, longitude, first_seen, visit_count) VALUES (1, 'Home', 1, 1, ?, 3)", (ts(500),))
    db.execute("INSERT INTO known_places (id, label, latitude, longitude, first_seen, visit_count) VALUES (2, NULL, 2, 2, ?, 2)", (ts(500),))
    db.execute("INSERT INTO place_visits (known_place_id, arrived_at, departed_at) VALUES (1, ?, ?)", (ts(48), ts(40)))
    db.execute("INSERT INTO place_visits (known_place_id, arrived_at) VALUES (2, ?)", (ts(2),))
    db.execute("INSERT INTO review_queue (domain, kind, ref_key, title, status, created_at) VALUES "
               "('location', 'unnamed_place', '2', 'Unnamed place', 'open', ?), "
               "('location', 'suspicious_jump', '9', 'Jump', 'dismissed', ?), "
               "('finance', 'unique_amount', '1|a|b', 'Amount', 'open', ?)", (ts(1), ts(1), ts(1)))
    s = summary(db)
    assert s["country"]["country"] == "Australia" and s["country"]["days"] == 5
    assert s["timezone"]["to_tz"] == "Australia/Melbourne"
    assert s["geocode_backlog"] == 1
    assert s["places"]["known"] == 2 and s["places"]["unnamed"] == 1 and s["places"]["visited_30d"] == 2
    assert s["places"]["current"]["id"] == 2
    assert s["queue"] == {"total": 1, "kinds": {"unnamed_place": 1}}


# ───────────────────────────── trips ─────────────────────────────

def test_trips_lists_countries_flights_and_timezones(db):
    db.execute("INSERT INTO country_transitions (country_code, country, entered_at, departed_at, created_at) VALUES ('fj', 'Fiji', ?, ?, ?)",
               (ts(24 * 20), ts(24 * 10), ts(0)))
    db.execute("INSERT INTO country_transitions (country_code, country, entered_at, created_at) VALUES ('au', 'Australia', ?, ?)",
               (ts(24 * 10), ts(0)))
    db.execute("INSERT INTO flights (origin_iata, destination_iata, departed_at, arrived_at, distance_km, created_at) "
               "VALUES ('NAN', 'MEL', ?, ?, 3500, ?)", (ts(24 * 10 + 5), ts(24 * 10), ts(0)))
    db.commit()
    conn = dashboard.get_db()
    try:
        t = location_hub.build_trips(conn, dashboard.table_exists, NOW)
    finally:
        conn.close()
    assert [c["country"] for c in t["countries"]] == ["Australia", "Fiji"]
    assert t["countries"][0]["current"] is True and t["countries"][0]["days"] == 10
    assert t["countries"][1]["days"] == 10 and t["flight_km"] == 3500


# ───────────────────────────── data quality ─────────────────────────────

def test_gaps_are_listed_with_a_likely_reason(db):
    fix(db, 100, battery=0.9)
    fix(db, 90, battery=0.03)                    # last fix before a long silence has a nearly flat battery
    fix(db, 80)
    fix(db, 70)
    fix(db, 40)                                  # 30 h silence covered by a flight
    fix(db, 38)
    fix(db, 30)                                  # 8 h silence nobody explained
    db.execute("INSERT INTO flights (origin_iata, destination_iata, departed_at, arrived_at, created_at) VALUES ('A','B', ?, ?, ?)",
               (ts(60), ts(45), ts(0)))
    db.execute("INSERT INTO gap_annotations (start_ts, end_ts, reason) VALUES (?, ?, 'Phone off')", (ts(37), ts(31)))
    q = quality(db)
    by_start = {g["start"]: g for g in q["gaps"]}
    assert by_start[ts(90)]["reason"] == "Battery was low at the last fix"
    assert by_start[ts(70)]["reason"] == "In flight"
    assert by_start[ts(38)]["reason"] == "Phone off"
    assert q["gap_total_hours"] > 40
    assert q["gaps"][0]["start"] > q["gaps"][-1]["start"]       # newest first


def test_quality_counts_noise_daily_points_unnamed_places_and_backlog(db):
    fix(db, 1); fix(db, 2); shortcut(db, 3)
    db.commit()
    first = db.execute("SELECT MIN(id) FROM location_overland").fetchone()[0]
    db.execute("INSERT INTO location_noise (overland_id, tier, reason, flagged_at) VALUES (?, 1, 'accuracy_threshold', ?)", (first, ts(1)))
    db.execute("INSERT INTO places (id, lat_snap, lon_snap, locality, created_at) VALUES (1, 1, 1, 'St Kilda', ?)", (ts(1),))
    db.execute("INSERT INTO known_places (id, label, latitude, longitude, place_id, first_seen, visit_count) VALUES (1, NULL, 1, 1, 1, ?, 4)", (ts(500),))
    q = quality(db)
    assert q["daily"][-1] == {"day": "2026-12-18", "overland": 2, "shortcuts": 1}
    assert q["noise"]["total"] == 1 and q["noise"]["by_reason"][0]["reason"] == "accuracy_threshold"
    assert q["unnamed_places"][0]["near"] == "St Kilda" and q["unnamed_places"][0]["visit_count"] == 4
    assert q["geocode_backlog"] == 1


# ───────────────────────────── routes ─────────────────────────────

def test_routes_need_a_login(db):
    anon = dashboard.app.test_client()
    for path in ("/api/hub/location", "/api/location/trips", "/api/location/quality"):
        assert anon.get(path).status_code == 401
    assert anon.post("/api/location/scan", headers=XHR).status_code == 401


def test_routes_return_json(client, db):
    fix(db, 1)
    db.commit()
    for path in ("/api/hub/location", "/api/location/trips", "/api/location/quality"):
        r = client.get(path)
        assert r.status_code == 200, path
        assert isinstance(r.get_json(), dict)


def test_scan_is_relayed_to_travelnet_without_a_body(client):
    seen = {}

    def fake_request(method, url, **kw):
        seen.update(method=method, url=url, params=kw.get("params"), json=kw.get("json"))
        return SimpleNamespace(status_code=200, content=b'{"jumps": {"raised": 0}}', json=lambda: {"jumps": {"raised": 0}},
                               text='{"jumps": {"raised": 0}}', headers={"Content-Type": "application/json"})

    with patch.object(dashboard.requests, "request", side_effect=fake_request):
        r = client.post("/api/location/scan", headers=XHR)
    assert r.status_code == 200
    assert seen["method"] == "POST" and seen["url"].endswith("/upload/review-queue/scan/location")


# ── coverage map ────────────────────────────────────────────────────────────

def square(conn, lat, lon, date):
    step = location_hub._lon_step
    lat_i = math.floor(lat / 0.0009)
    conn.execute("INSERT INTO ml_cell_days (lat_i, lon_i, date, n_points) VALUES (?, ?, ?, 1)",
                 (lat_i, math.floor(lon / step(lat_i, 1)), date))
    conn.commit()


def coverage(client, west, south, east, north, zoom):
    return client.get(f"/api/location/coverage?west={west}&south={south}&east={east}&north={north}&zoom={zoom}")


def test_coverage_counts_days_and_keeps_only_squares_in_view(db, client):
    for day in ("2026-12-01", "2026-12-03"):
        square(db, -37.81, 144.96, day)
    square(db, -33.87, 151.21, "2026-12-02")
    body = coverage(client, 144.9, -37.9, 145.0, -37.7, 16).get_json()
    assert body["merge"] == 1 and body["through"] == "2026-12-03"
    [(west, south, east, north, days, first, last)] = body["squares"]
    assert west <= 144.96 < east and south <= -37.81 < north and north - south == pytest.approx(0.0009)
    assert (days, first, last) == (2, "2026-12-01", "2026-12-03")


def test_coverage_merges_squares_when_zoomed_out(db, client):
    square(db, -37.81, 144.96, "2026-12-01")
    square(db, -37.82, 144.97, "2026-12-01")      # a kilometre or so away, the same day
    square(db, -37.82, 144.97, "2026-12-04")
    close = coverage(client, 144.9, -37.9, 145.0, -37.7, 16).get_json()
    far = coverage(client, 100, -60, 180, 10, 3).get_json()
    assert len(close["squares"]) == 2 and far["merge"] > 1
    [(west, south, east, north, days, first, last)] = far["squares"]
    assert (days, first, last) == (2, "2026-12-01", "2026-12-04")
    assert west <= 144.97 < east and south <= -37.82 < north


@pytest.mark.parametrize("west,east", [(170, 250), (-190, -110), (-180, 180), (-400, 400)])
def test_coverage_bounds_may_cross_the_date_line(db, client, west, east):
    square(db, -17.7, -149.4, "2026-12-01")
    assert len(coverage(client, west, -40, east, 0, 4).get_json()["squares"]) == 1
    assert coverage(client, 0, -40, 90, 0, 4).get_json()["squares"] == []


def test_coverage_before_any_squares_exist(db, client):
    db.execute("DROP TABLE ml_cell_days")
    db.commit()
    assert coverage(client, 0, 0, 1, 1, 10).get_json() == {"merge": 8, "through": None, "squares": []}


@pytest.mark.parametrize("query", ["", "west=1&south=1&east=2&north=2", "west=a&south=1&east=2&north=2&zoom=3",
                                   "west=1&south=2&east=2&north=1&zoom=3", "west=1&south=1&east=nan&north=2&zoom=3"])
def test_coverage_refuses_bad_bounds(db, client, query):
    assert client.get(f"/api/location/coverage?{query}").status_code == 400


def test_coverage_is_kept_until_the_table_changes(db, client):
    view = (144.9, -37.9, 145.0, -37.7, 16)
    square(db, -37.81, 144.96, "2026-12-01")
    first = coverage(client, *view).get_json()["squares"]
    db.execute("UPDATE ml_cell_days SET date = '2026-11-30', lat_i = lat_i + 1")      # same row count...
    db.execute("UPDATE ml_cell_days SET date = '2026-12-01'")                         # ...and same last date
    db.commit()
    assert coverage(client, *view).get_json()["squares"] == first
    square(db, -37.81, 144.96, "2026-12-02")
    body = coverage(client, *view).get_json()
    assert body["through"] == "2026-12-02" and len(body["squares"]) == 2
