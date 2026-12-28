"""Stored hours and stays give the map and the status cards the same answers as the raw points."""
import json
import math
import random
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

import location_track as lt

SCHEMA = Path(__file__).resolve().parents[1] / "demo" / "schema.sql"
START = datetime(2026, 12, 10, 21, 17, tzinfo=timezone.utc)
END = START + timedelta(hours=9)
TODAY = "2026-12-11T00:00:00Z"
M = 1 / 111_195


def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def has(conn, name):
    return conn.execute("SELECT 1 FROM sqlite_master WHERE name = ?", (name,)).fetchone() is not None


@pytest.fixture
def conn(tmp_path):
    """Nine hours of an invented walk, a silent hour, and two visits."""
    c = sqlite3.connect(tmp_path / "t.db")
    c.executescript(SCHEMA.read_text())
    c.row_factory = sqlite3.Row
    rng, lat = random.Random(1), 0.0
    for i in range(0, 9 * 60 + 60):
        t = START - timedelta(minutes=30) + timedelta(minutes=i)
        if t.hour == 2:
            continue
        lat += rng.choice((0, 5, 60)) * M
        c.execute("INSERT INTO location_overland (device_id, timestamp, latitude, longitude, horizontal_accuracy) "
                  "VALUES ('d', ?, ?, ?, 8)", (iso(t), lat, rng.uniform(0, 40) * M))
    c.execute("INSERT INTO known_places (id, label, latitude, longitude, radius_m, first_seen) VALUES (1, 'Invented', 0.05, 0, 9000, ?)", (iso(START),))
    for vid, a, d in ((1, -60, 60), (2, 100, 200), (3, 180, 260), (4, 400, None)):
        c.execute("INSERT INTO place_visits (id, known_place_id, arrived_at, departed_at) VALUES (?, 1, ?, ?)",
                  (vid, iso(START + timedelta(minutes=a)), d and iso(START + timedelta(minutes=d))))
    yield c
    c.close()


def store(conn, skip=()):
    """Write location_hours as TravelNet would, using this file's own rules."""
    hour = START.replace(minute=0) - timedelta(hours=1)
    while hour < END.replace(minute=0):
        h = iso(hour)[:13]
        if h not in skip:
            pts = lt.read_points(conn, f"{h}:00:00Z", f"{h}:59:59Z")
            fixes = [(p["timestamp"], p["latitude"], p["longitude"]) for p in pts]
            line = [[int(p["timestamp"][14:16]) * 60, p["latitude"], p["longitude"]] for p in lt.simplify_points(lt.clean_line(pts))]
            ends = (*fixes[0], *fixes[-1]) if fixes else (None,) * 6
            conn.execute("INSERT INTO location_hours VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                         (h, len(pts), lt.path_m(fixes), *ends, json.dumps(line)))
        hour += timedelta(hours=1)


@pytest.mark.parametrize("skip", [(), ("2026-12-10T23", "2026-12-11T00"), ("2026-12-11T03",)])
def test_distances_are_the_same_with_and_without_stored_hours(conn, skip):
    raw = lt.distances_km(conn, has, iso(START), TODAY)
    fixes = [tuple(r) for r in conn.execute("SELECT timestamp, latitude, longitude FROM location_overland ORDER BY timestamp")]
    assert raw == (round(lt.path_m([f for f in fixes if f[0] >= iso(START)]) / 1000, 1),
                   round(lt.path_m([f for f in fixes if f[0] >= TODAY]) / 1000, 1))
    store(conn, skip)
    assert lt.distances_km(conn, has, iso(START), TODAY) == raw and raw[0] > raw[1] > 1


def test_the_window_is_the_same_with_and_without_stored_hours(conn):
    raw = lt.build_track(conn, has, START, END)
    store(conn, skip=("2026-12-11T01",))
    got = lt.build_track(conn, has, START, END)
    assert (got["count"], got["stays"], got["visits"]) == (raw["count"], raw["stays"], raw["visits"])
    line, whole = got["segments"][0], raw["segments"][0]
    assert (line[0], line[-1]) == (whole[0], whole[-1])
    assert [p["timestamp"] for p in line] == sorted({p["timestamp"] for p in line})


def test_a_stored_stay_is_used_only_for_the_visit_as_it_is_now(conn):
    raw = lt.build_track(conn, has, START, END)["stays"]
    assert [s["point_count"] > 0 for s in raw] == [True] * 4
    visits = lt._read_visits(conn, has, iso(START), iso(END))
    v = visits[1]
    key = "|".join(str(x) for x in (v["arrived_at"], v["departed_at"], "", v["latitude"], v["longitude"], v["radius_m"]))
    conn.execute("INSERT INTO location_stay_shapes VALUES (2, ?, ?, ?, 99, 1.0, 2.0, 30)", (key, v["arrived_at"], v["departed_at"]))
    stay = lt.build_track(conn, has, START, END)["stays"][1]
    assert (stay["point_count"], stay["latitude"], stay["longitude"], stay["radius_m"]) == (99, 1.0, 2.0, 30)
    conn.execute("UPDATE known_places SET radius_m = 8000")
    assert lt.build_track(conn, has, START, END)["stays"][1]["point_count"] == raw[1]["point_count"]


def test_pieces_cover_the_window_once_and_split_at_midnight():
    got = lt.pieces({"2026-12-10T22", "2026-12-11T01", "2026-12-10T20"}, "2026-12-10T21:17:00Z", "2026-12-11T02:10:00Z", split=TODAY)
    assert got == [("raw", "2026-12-10T21:17:00Z", "2026-12-10T21:59:59Z"), ("stored", "2026-12-10T22"),
                   ("raw", "2026-12-10T23:00:00Z", "2026-12-10T23:59:59Z"), ("raw", TODAY, "2026-12-11T00:59:59Z"),
                   ("stored", "2026-12-11T01"), ("raw", "2026-12-11T02:00:00Z", "2026-12-11T02:10:00Z")]


def test_distance_skips_wobble_and_impossible_hops():
    pts = [("2026-12-18T10:00:00Z", 0.0, 0.0),
           ("2026-12-18T10:01:00Z", 0.0, 0.0001),     # about 11 m: counts
           ("2026-12-18T10:02:00Z", 0.0, 0.00011),    # about 1 m: wobble, skipped
           ("2026-12-18T10:03:00Z", 0.0, 5.0),        # 550 km in a minute: bad fix, skipped
           ("2026-12-18T11:03:00Z", 0.0, 5.01)]
    assert math.isclose(lt.path_m(pts), 1123, abs_tol=2)
    assert lt.path_m([]) == 0.0
