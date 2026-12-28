"""The map's duplicate filter compares timestamps in the stored T...Z format (DATA-001)."""
import sqlite3

import pytest

import location_track

START, END = "2026-12-01T00:00:00Z", "2026-12-03T00:00:00Z"


@pytest.fixture
def conn():
    c = sqlite3.connect(":memory:")
    c.executescript("""
        CREATE TABLE location_overland (id INTEGER PRIMARY KEY, timestamp TEXT, latitude REAL, longitude REAL,
            motion TEXT, speed REAL, battery_level REAL, horizontal_accuracy REAL);
        CREATE TABLE location_shortcuts (id INTEGER PRIMARY KEY, timestamp TEXT, latitude REAL, longitude REAL, battery REAL);
        CREATE TABLE location_noise (id INTEGER PRIMARY KEY, overland_id INTEGER NOT NULL, tier INTEGER NOT NULL, reason TEXT NOT NULL);
        CREATE TABLE location_track_clean (overland_id INTEGER PRIMARY KEY, latitude REAL, longitude REAL, moving INTEGER,
            spike INTEGER, misplaced REAL);
    """)
    c.row_factory = sqlite3.Row
    yield c
    c.close()


def points(conn):
    return [(r[3], r[0]) for r in conn.execute(location_track.LOCATION_POINTS_SQL, (START, END, START, END))]


def overland(conn, ts):
    conn.execute("INSERT INTO location_overland (timestamp, latitude, longitude) VALUES (?, 1, 2)", (ts,))


def shortcuts(conn, ts):
    conn.execute("INSERT INTO location_shortcuts (timestamp, latitude, longitude, battery) VALUES (?, 1, 2, 80)", (ts,))


def test_duplicate_shortcuts_point_is_dropped_and_a_distant_one_kept(conn):
    overland(conn, "2026-12-01T13:30:00Z")
    shortcuts(conn, "2026-12-01T13:32:00Z")        # within 3 min: drawn once (Overland only)
    shortcuts(conn, "2026-12-01T13:40:00Z")        # 10 min away: kept
    assert points(conn) == [("overland", "2026-12-01T13:30:00Z"), ("shortcuts", "2026-12-01T13:40:00Z")]


def test_across_midnight(conn):
    overland(conn, "2026-12-01T23:59:00Z")
    shortcuts(conn, "2026-12-02T00:01:00Z")        # duplicate across midnight
    shortcuts(conn, "2026-12-02T08:00:00Z")        # unrelated
    assert [p[0] for p in points(conn)] == ["overland", "shortcuts"]
    assert points(conn)[1][1] == "2026-12-02T08:00:00Z"


def test_an_early_overland_point_does_not_hide_the_rest_of_the_day(conn):
    overland(conn, "2026-12-01T00:10:00Z")
    for h in (6, 12, 18):
        shortcuts(conn, f"2026-12-01T{h:02d}:00:00Z")
    assert sum(1 for p in points(conn) if p[0] == "shortcuts") == 3


def test_the_old_datetime_form_is_gone():
    assert "datetime(s.timestamp" not in location_track.LOCATION_POINTS_SQL


@pytest.mark.parametrize("tier", [1, 2, 3])
def test_flagged_overland_fixes_are_not_drawn(conn, tier):
    overland(conn, "2026-12-01T10:00:00Z")
    overland(conn, "2026-12-01T10:00:06Z")
    bad = conn.execute("SELECT id FROM location_overland WHERE timestamp = '2026-12-01T10:00:06Z'").fetchone()[0]
    conn.execute("INSERT INTO location_noise (overland_id, tier, reason) VALUES (?, ?, 'x')", (bad, tier))
    assert [p[1] for p in points(conn)] == ["2026-12-01T10:00:00Z"]


def test_a_flagged_overland_fix_still_counts_for_the_shortcuts_duplicate_rule(conn):
    # same rule as location_unified_clean: a Shortcuts point near ANY Overland fix, flagged or not, is a duplicate
    overland(conn, "2026-12-01T13:30:00Z")
    bad = conn.execute("SELECT id FROM location_overland").fetchone()[0]
    conn.execute("INSERT INTO location_noise (overland_id, tier, reason) VALUES (?, 3, 'x')", (bad,))
    shortcuts(conn, "2026-12-01T13:31:00Z")
    assert points(conn) == []


def test_the_line_uses_cleaned_positions_and_the_points_stay_as_recorded(conn):
    for m in range(4):
        overland(conn, f"2026-12-01T10:0{m}:00Z")
    # 1: cleaned. 2: a spike. 3 and 4: not cleaned yet.
    conn.executemany("INSERT INTO location_track_clean VALUES (?, 5, 6, 0, ?, NULL)", [(1, 0), (2, 1)])
    rows = [dict(r) for r in conn.execute(location_track.LOCATION_POINTS_SQL, (START, END, START, END))]
    assert [(p["latitude"], p["longitude"]) for p in rows] == [(1, 2)] * 4
    line = location_track.clean_line(rows)
    assert [(p["timestamp"][14:16], p["latitude"], p["longitude"]) for p in line] == [("00", 5, 6), ("02", 1, 2), ("03", 1, 2)]
