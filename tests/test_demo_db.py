"""The demo DB generator builds the full real schema with no data and refuses leaks."""
import sqlite3
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "demo"))
import build_demo_db as demo  # noqa: E402


@pytest.fixture
def db(tmp_path):
    path = tmp_path / "demo.db"
    demo.build(path)
    return path


def test_builds_tables_and_views_with_no_rows(db):
    conn = sqlite3.connect(db)
    kinds = {r[0] for r in conn.execute("SELECT DISTINCT type FROM sqlite_master")}
    assert {"table", "index", "view"} <= kinds
    for view in ("location_unified", "photos_visible", "daily_summary_complete"):
        assert conn.execute(f"SELECT COUNT(*) FROM {view}").fetchone()[0] == 0
    assert demo.check_no_leaks(db) == []


def test_leak_check_flags_extra_rows_and_real_hosts(db):
    conn = sqlite3.connect(db)
    conn.execute("INSERT INTO places (id, lat_snap, lon_snap, display_name) VALUES (1, 0, 0, 'https://admin.travelnet.dev/x')")
    conn.commit()
    conn.close()
    problems = demo.check_no_leaks(db)
    assert any("places: 1 rows" in p for p in problems)
    assert any("travelnet.dev" in p for p in problems)
