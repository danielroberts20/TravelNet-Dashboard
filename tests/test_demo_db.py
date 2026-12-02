"""The demo DB generator builds the full real schema filled with invented data, and refuses leaks."""
import sqlite3
import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "demo"))
import build_demo_db as demo  # noqa: E402
import fixtures  # noqa: E402

ANCHOR = date(2030, 1, 3)


@pytest.fixture
def db(tmp_path):
    path = tmp_path / "demo.db"
    demo.build(path, anchor=ANCHOR)
    return path


def tables(conn):
    return [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")]


def test_every_table_has_data_within_its_cap(db):
    conn = sqlite3.connect(db)
    for t in tables(conn):
        n = conn.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0]
        assert 1 <= n <= fixtures.ROW_CAPS.get(t, 1), t
    assert demo.check_no_leaks(db) == []


def test_foreign_keys_hold_and_views_return_rows(db):
    conn = sqlite3.connect(db)
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
    assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    for view in ("location_unified", "daily_summary_complete", "place_weather"):
        assert conn.execute(f"SELECT COUNT(*) FROM {view}").fetchone()[0] >= 1, view


def test_trip_is_three_days_ending_at_anchor(db):
    conn = sqlite3.connect(db)
    lo, hi = conn.execute("SELECT MIN(date), MAX(date) FROM daily_summary").fetchone()
    assert (lo, hi) == ("2030-01-01", "2030-01-03")


def test_leak_check_flags_extra_rows_real_hosts_and_stray_coordinates(db):
    conn = sqlite3.connect(db)
    conn.execute("INSERT INTO places (lat_snap, lon_snap, display_name) VALUES (51.5, -0.12, 'https://admin.travelnet.dev/x')")
    conn.commit()
    conn.close()
    problems = demo.check_no_leaks(db)
    assert any("places: 4 rows" in p for p in problems)
    assert any("travelnet.dev" in p for p in problems)
    assert any("outside the demo coordinate box" in p for p in problems)


def test_new_real_table_without_fixture_still_builds(tmp_path):
    schema = tmp_path / "schema.sql"
    schema.write_text(Path(demo.SCHEMA).read_text() + "\nCREATE TABLE brand_new (id INTEGER PRIMARY KEY, note TEXT NOT NULL, at_ts TEXT NOT NULL);\n")
    out = tmp_path / "d.db"
    demo.build(out, schema=schema, anchor=ANCHOR)
    assert sqlite3.connect(out).execute("SELECT COUNT(*) FROM brand_new").fetchone()[0] == 1
