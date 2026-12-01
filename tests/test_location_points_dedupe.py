"""The map's duplicate filter compares timestamps in the stored T...Z format (DATA-001)."""
import sqlite3

import pytest

import app as dashboard

START, END = "2026-12-01T00:00:00Z", "2026-12-03T00:00:00Z"


@pytest.fixture
def conn():
    c = sqlite3.connect(":memory:")
    c.executescript("""
        CREATE TABLE location_overland (id INTEGER PRIMARY KEY, timestamp TEXT, latitude REAL, longitude REAL,
            motion TEXT, speed REAL, battery_level REAL, horizontal_accuracy REAL);
        CREATE TABLE location_shortcuts (id INTEGER PRIMARY KEY, timestamp TEXT, latitude REAL, longitude REAL, battery REAL);
    """)
    yield c
    c.close()


def points(conn):
    return [(r[3], r[0]) for r in conn.execute(dashboard.LOCATION_POINTS_SQL, (START, END, START, END))]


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
    assert "datetime(s.timestamp" not in dashboard.LOCATION_POINTS_SQL
