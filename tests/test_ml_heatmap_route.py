"""/api/ml/completeness-heatmap: which days count as complete, and the columns the ML routes rely on.

Health counts as complete when the day's health window has closed (`health_complete = 1`, set by TravelNet
four days after the date) and no unresolved health gap (`open` or `confirmed`) in the sleep, Watch vitals or
activity groups overlaps the day. A missing night of sleep that the gap check chose not to chase (a single
night) does not stop a day from being complete; a gap that was requested and settled (`resolved` or
`unrecoverable`) does not either.
"""
import os
import re
import sqlite3
from pathlib import Path
from unittest.mock import patch

import pytest

from conftest import signed_in

import app as dashboard

TOKEN = os.environ["DASHBOARD_TOKEN"]
REPO = Path(__file__).resolve().parents[1]
SCHEMA = REPO / "demo" / "schema.sql"

# A day whose other four areas are all present.
FULL = dict(distance_km=3.0, steps=8000, active_energy_kcal=400.0, spend_gbp=12.0, temp_avg_c=21.0)


def _window(date):
    """Melbourne-style day window: local midnight is 13:00 or 14:00 UTC the day before; use 13:00."""
    y, m, d = map(int, date.split("-"))
    from datetime import datetime, timedelta
    start = datetime(y, m, d, 13) - timedelta(days=1)
    end = start + timedelta(days=1)
    return start.strftime("%Y-%m-%dT%H:%M:%SZ"), end.strftime("%Y-%m-%dT%H:%M:%SZ")


@pytest.fixture
def db(tmp_path):
    path = tmp_path / "travel.db"
    conn = sqlite3.connect(path)
    conn.executescript(SCHEMA.read_text())
    conn.commit()
    yield path, conn
    conn.close()


def add_day(conn, date, health_complete=1, sleep_hours=7.0, **overrides):
    us, ue = _window(date)
    cols = dict(FULL, date=date, utc_start=us, utc_end=ue, health_complete=health_complete,
                sleep_hours=sleep_hours, resting_hr=None)
    cols.update(overrides)
    names = ", ".join(cols)
    conn.execute(f"INSERT INTO daily_summary ({names}) VALUES ({', '.join('?' * len(cols))})", list(cols.values()))
    conn.commit()


def add_gap(conn, group, status, start, end):
    conn.execute(
        "INSERT INTO health_gap_events (group_key, metrics, window_start, window_end, status, first_seen, last_seen) "
        "VALUES (?, '{}', ?, ?, ?, ?, ?)",
        (group, start, end, status, start, start),
    )
    conn.commit()


@pytest.fixture
def client(db):
    path, _ = db
    dashboard.app.config["TESTING"] = True
    c = dashboard.app.test_client()
    c.set_cookie("tn_session", signed_in())
    with patch.object(dashboard, "DB_PATH", str(path)):
        yield c


def days(client):
    r = client.get("/api/ml/completeness-heatmap")
    assert r.status_code == 200, r.data
    return {d["date"]: d for d in r.get_json()["days"]}


def test_requires_login():
    assert dashboard.app.test_client().get("/api/ml/completeness-heatmap").status_code == 401


def test_a_closed_day_with_data_is_fully_complete(db, client):
    add_day(db[1], "2026-11-01")
    d = days(client)["2026-11-01"]
    assert d["health_complete"] == 1 and d["score"] == 5


def test_a_closed_day_without_sleep_and_no_gap_is_complete(db, client):
    # One missed night is never raised as a gap, so there is nothing left to request.
    add_day(db[1], "2026-11-01", sleep_hours=None)
    assert days(client)["2026-11-01"]["score"] == 5


def test_a_day_whose_window_has_not_closed_is_not_health_complete(db, client):
    add_day(db[1], "2026-12-02", health_complete=0)
    d = days(client)["2026-12-02"]
    assert d["health_complete"] == 0 and d["health_reason"] == "not_closed" and d["score"] == 4


@pytest.mark.parametrize("group", ["sleep", "watch_vitals", "activity_totals"])
@pytest.mark.parametrize("status", ["open", "confirmed"])
def test_an_unresolved_gap_overlapping_the_day_blocks_health(db, client, group, status):
    add_day(db[1], "2026-11-01")
    add_gap(db[1], group, status, "2026-10-31T20:00:00Z", "2026-11-01T02:00:00Z")
    d = days(client)["2026-11-01"]
    assert d["health_complete"] == 0 and d["health_reason"] == "unresolved_gap" and d["score"] == 4


@pytest.mark.parametrize("status", ["resolved", "unrecoverable"])
def test_a_settled_gap_does_not_block_health(db, client, status):
    add_day(db[1], "2026-11-01", sleep_hours=None)
    add_gap(db[1], "sleep", status, "2026-10-31T00:00:00Z", "2026-11-02T00:00:00Z")
    assert days(client)["2026-11-01"]["health_complete"] == 1


def test_gaps_in_other_groups_are_ignored(db, client):
    add_day(db[1], "2026-11-01")
    add_gap(db[1], "walking", "confirmed", "2026-10-31T20:00:00Z", "2026-11-01T02:00:00Z")
    add_gap(db[1], "Respiratory Rate", "confirmed", "2026-10-31T20:00:00Z", "2026-11-01T02:00:00Z")
    assert days(client)["2026-11-01"]["health_complete"] == 1


def test_an_ongoing_gap_covers_every_day_from_its_start(db, client):
    add_day(db[1], "2026-10-30")
    add_day(db[1], "2026-11-01")
    add_day(db[1], "2026-11-03")
    add_gap(db[1], "watch_vitals", "open", "2026-10-31T20:00:00Z", None)
    d = days(client)
    assert d["2026-10-30"]["health_complete"] == 1
    assert d["2026-11-01"]["health_complete"] == 0
    assert d["2026-11-03"]["health_complete"] == 0


def test_a_gap_touching_only_the_edge_of_the_day_does_not_count(db, client):
    add_day(db[1], "2026-11-01")          # window 2026-10-31T13:00Z .. 2026-11-01T13:00Z
    add_gap(db[1], "sleep", "open", "2026-10-30T00:00:00Z", "2026-10-31T13:00:00Z")
    add_gap(db[1], "sleep", "open", "2026-11-01T13:00:00Z", "2026-11-02T00:00:00Z")
    assert days(client)["2026-11-01"]["health_complete"] == 1


def test_without_the_gap_table_health_falls_back_to_the_closed_flag(db, client):
    add_day(db[1], "2026-11-01")
    add_day(db[1], "2026-12-02", health_complete=0)
    db[1].execute("DROP TABLE health_gap_events")
    db[1].commit()
    d = days(client)
    assert d["2026-11-01"]["health_complete"] == 1 and d["2026-12-02"]["health_complete"] == 0


def test_every_daily_summary_column_the_ml_routes_name_exists_in_the_recorded_schema():
    """A renamed or misspelt column once made the health check silently 'no' on every day."""
    src = (REPO / "app.py").read_text()
    start = src.index("# ── ML section")
    end = src.index("\n# ──", start + 10)
    ml_src = src[start:end]
    named = set(re.findall(r'col_case\("([a-z_0-9]+)"\)', ml_src))
    named |= set(re.findall(r'"([a-z_0-9]+)":\s+"(?:location|health|ml)"', ml_src))
    named |= set(re.findall(r'\b([a-z_0-9]+) IS NOT NULL', ml_src))
    conn = sqlite3.connect(":memory:")
    conn.executescript(SCHEMA.read_text())
    have = {r[1] for r in conn.execute("PRAGMA table_info(daily_summary)")}
    assert named, "found no column names: the check's patterns no longer match app.py"
    missing = sorted(named - have - {"col", "window_end"})
    assert not missing, f"ML routes name daily_summary columns that do not exist: {missing}"
