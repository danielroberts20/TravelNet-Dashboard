"""/api/timezones serves TravelNet's timezone transitions for trip time: read-only, oldest first, login required."""
import os
import sqlite3
from unittest.mock import patch

import pytest

from conftest import signed_in

import app as dashboard

TOKEN = os.environ["DASHBOARD_TOKEN"]


@pytest.fixture
def client():
    dashboard.app.config["TESTING"] = True
    c = dashboard.app.test_client()
    c.set_cookie("tn_session", signed_in())
    return c


def _db(tmp_path, rows=None):
    path = tmp_path / "travel.db"
    conn = sqlite3.connect(path)
    if rows is not None:
        conn.execute("CREATE TABLE transition_timezone (id INTEGER PRIMARY KEY AUTOINCREMENT, transitioned_at TEXT NOT NULL,"
                     " from_tz TEXT, to_tz TEXT NOT NULL, from_offset TEXT, to_offset TEXT NOT NULL, place_id INTEGER)")
        conn.executemany("INSERT INTO transition_timezone (transitioned_at, to_tz, to_offset) VALUES (?, ?, ?)", rows)
        conn.commit()
    conn.close()
    return path


def test_requires_login():
    assert dashboard.app.test_client().get("/api/timezones").status_code == 401


def test_transitions_oldest_first_with_the_current_zone(client, tmp_path):
    path = _db(tmp_path, [("2026-11-02T03:00:00Z", "Australia/Melbourne", "+11:00"),
                          ("2026-08-01T00:00:00Z", "America/Los_Angeles", "-07:00")])
    with patch.object(dashboard, "DB_PATH", str(path)):
        r = client.get("/api/timezones")
    assert r.status_code == 200
    assert r.get_json() == {"transitions": [{"from": "2026-08-01T00:00:00Z", "tz": "America/Los_Angeles"},
                                            {"from": "2026-11-02T03:00:00Z", "tz": "Australia/Melbourne"}],
                            "current": "Australia/Melbourne"}


def test_no_table_or_no_rows_is_empty_not_an_error(client, tmp_path):
    for rows, sub in ((None, "a"), ([], "b")):
        (tmp_path / sub).mkdir()
        with patch.object(dashboard, "DB_PATH", str(_db(tmp_path / sub, rows))):
            assert client.get("/api/timezones").get_json() == {"transitions": [], "current": None}


def test_the_connection_is_read_only():
    import inspect
    src = inspect.getsource(dashboard.timezones)
    assert "get_db()" in src and "INSERT" not in src.upper().replace("INSERTED", "")
