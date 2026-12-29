"""The demo DB generator builds the full real schema filled with invented data, and refuses leaks."""
import sqlite3
import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "demo"))
import build_demo_db as demo  # noqa: E402
import fixtures  # noqa: E402
import location_ml  # noqa: E402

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


def test_health_rows_use_the_names_the_health_pages_read(db):
    conn = sqlite3.connect(db)
    metrics = {r[0] for r in conn.execute("SELECT DISTINCT metric FROM health_quantity")}
    assert metrics == {"Step Count", "Apple Exercise Time", "Resting Heart Rate"}
    assert {r[0] for r in conn.execute("SELECT DISTINCT stage FROM health_sleep")} == {"Core", "Deep", "REM"}


def test_trip_is_five_days_ending_at_anchor(db):
    conn = sqlite3.connect(db)
    lo, hi = conn.execute("SELECT MIN(date), MAX(date) FROM daily_summary").fetchone()
    assert (lo, hi) == ("2029-12-30", "2030-01-03")


def test_journal_has_a_retro_entry_and_a_gap_day(db):
    conn = sqlite3.connect(db)
    assert conn.execute("SELECT COUNT(*) FROM journal_entries").fetchone()[0] == 4
    assert conn.execute("SELECT COUNT(*) FROM journal_entries WHERE provenance = 'retro'").fetchone()[0] == 1
    gaps = [r[0] for r in conn.execute(
        "SELECT date FROM daily_summary WHERE date NOT IN (SELECT local_date FROM journal_entries)")]
    assert gaps == ["2030-01-03"]


def test_nothing_is_in_the_future_with_the_default_anchor(tmp_path):
    from datetime import datetime, timezone
    now = datetime(2031, 5, 5, 13, 14, tzinfo=timezone.utc)
    out = tmp_path / "now.db"
    demo.build(out, now=now)
    conn = sqlite3.connect(out)
    last = conn.execute("SELECT MAX(timestamp) FROM location_overland").fetchone()[0]
    assert last == "2031-05-05T12:00:00Z"            # an hour before "now", on today's date
    assert conn.execute("SELECT MAX(date) FROM daily_summary").fetchone()[0] == "2031-05-04"   # the trip ends yesterday
    assert demo.check_no_leaks(out) == []
    early = tmp_path / "early.db"
    demo.build(early, now=datetime(2031, 5, 5, 0, 30, tzinfo=timezone.utc))
    assert sqlite3.connect(early).execute("SELECT MAX(timestamp) FROM location_overland").fetchone()[0] == "2031-05-04T23:00:00Z"


def test_rebuild_in_place_swaps_a_clean_database(tmp_path):
    target = tmp_path / "live.db"
    demo.build(target)
    before = target.stat().st_ino
    assert demo.rebuild_in_place(target) == []
    assert target.stat().st_ino != before and not (tmp_path / "live.db.new").exists()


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


def test_ml_page_has_one_invented_correlation_run_ending_at_the_anchor(db):
    conn = sqlite3.connect(db)
    assert conn.execute("SELECT status, model FROM ml_runs WHERE model = 'feature_correlations'").fetchall() == [("success", "feature_correlations")]
    assert conn.execute("SELECT MAX(date) FROM ml_daily_features").fetchone()[0] == ANCHOR.isoformat()
    assert conn.execute("SELECT COUNT(DISTINCT country_code) FROM ml_daily_features").fetchone()[0] == 2
    robust = conn.execute("SELECT COUNT(*) FROM ml_feature_correlations WHERE robust = 1").fetchone()[0]
    assert robust >= 3


def test_the_patterns_page_has_invented_novelty_ending_at_the_anchor(db):
    conn = sqlite3.connect(db)
    conn.row_factory = sqlite3.Row
    card = location_ml.build_novelty(conn, lambda c, t: True)
    assert card["latest"]["date"] == ANCHOR.isoformat()
    assert len(card["days"]) == location_ml.STRIP_DAYS and card["stretches"] and card["total_cells"] > 0


def test_the_patterns_page_has_an_invented_routine_ending_at_the_anchor(db):
    conn = sqlite3.connect(db)
    conn.row_factory = sqlite3.Row
    card = location_ml.build_routine(conn, lambda c, t: True)
    assert card["date"] == ANCHOR.isoformat() and card["basis"] == "model" and len(card["hours"]) == 16
    assert len(card["days"]) == location_ml.STRIP_DAYS - 1 and 0 < card["strength"] < 1


def test_the_demo_photo_has_one_invented_description_visible_through_the_view(db):
    """Real descriptions come from a vision model on the owner's PC; the demo has one invented, readable one."""
    conn = sqlite3.connect(db)
    rows = conn.execute("SELECT status, is_current, model FROM photo_descriptions").fetchall()
    assert rows == [("ok", 1, "demo")]
    desc, group = conn.execute("SELECT description, description_group FROM photos_visible").fetchone()
    assert desc.startswith("Small boats moored in a calm harbour") and group == "none"


def test_the_demo_photo_sits_on_a_journal_day_and_inside_the_demo_box(db):
    conn = sqlite3.connect(db)
    taken, lat, lon, local = conn.execute("SELECT taken_at, latitude, longitude, local_date FROM photo_metadata").fetchone()
    assert conn.execute("SELECT COUNT(*) FROM journal_entries WHERE local_date = ?", (local,)).fetchone()[0] == 1
    assert taken.startswith(local) and conn.execute(
        "SELECT photo_count FROM daily_summary WHERE date = ?", (local,)).fetchone()[0] == 1
    assert fixtures.BOX[0] <= lat <= fixtures.BOX[1] and fixtures.BOX[2] <= lon <= fixtures.BOX[3]
    assert conn.execute("SELECT path FROM photo_files").fetchone()[0] == "harbour.svg"
    assert (Path(__file__).resolve().parent.parent / "demo" / "photos" / "harbour.svg").exists()


def test_check_constrained_columns_get_an_allowed_value():
    """Regression: new tables with CHECK (col IN (...)) columns broke the demo build (device_kind, permission_status)."""
    import sqlite3
    from demo import fixtures
    c = sqlite3.connect(':memory:')
    c.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('phone','watch')), n TEXT NOT NULL)")
    assert fixtures._check_choice(c, 't', 'kind') == 'phone' and fixtures._check_choice(c, 't', 'n') is None
    row = fixtures.auto_row(c, 't', fixtures.date(2026, 1, 1))
    c.execute('INSERT INTO t (' + ','.join(row) + ') VALUES (' + ','.join('?' * len(row)) + ')', list(row.values()))
