"""dump_schema --check: spots a schema that has moved on since demo/schema.sql was dumped."""
import sqlite3

import pytest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "demo"))
import dump_schema as ds  # noqa: E402

SNAP = "CREATE TABLE a (id INTEGER PRIMARY KEY, x TEXT);\n\nCREATE VIEW v AS SELECT id FROM a;\n"


def live(tmp_path, sql):
    p = tmp_path / "live.db"
    c = sqlite3.connect(p)
    c.executescript(sql)
    c.commit()
    c.close()
    return ds.read_objects(str(p))


def test_matching_schema_has_no_drift_even_with_different_whitespace(tmp_path):
    objs = live(tmp_path, "CREATE TABLE a (\n    id INTEGER PRIMARY KEY,\n    x TEXT\n);\nCREATE VIEW v AS SELECT id FROM a;")
    assert ds.diff_against_snapshot(objs, SNAP) == []


def test_new_table_missing_table_and_changed_column_are_all_reported(tmp_path):
    objs = live(tmp_path, "CREATE TABLE a (id INTEGER PRIMARY KEY, x TEXT, y REAL); CREATE TABLE b (id INTEGER);")
    out = ds.diff_against_snapshot(objs, SNAP)
    assert "in the live database but not in schema.sql: b" in out
    assert "in schema.sql but gone from the live database: v" in out
    assert "definition changed: a" in out


def test_the_committed_snapshot_is_a_valid_schema():
    sql = (Path(ds.__file__).with_name("schema.sql")).read_text()
    assert ds.diff_against_snapshot([], sql)  # nothing live: every snapshot object is reported


def test_queueing_triggers_are_left_out_but_any_other_trigger_still_stops_the_dump(tmp_path):
    db = tmp_path / "t.db"
    conn = sqlite3.connect(db)
    conn.executescript("CREATE TABLE a (x); CREATE TRIGGER trg_place_change_a AFTER INSERT ON a BEGIN SELECT 1; END;")
    assert "TRIGGER" not in ds.dump(str(db))
    conn.executescript("CREATE TRIGGER other AFTER INSERT ON a BEGIN SELECT 1; END;")
    conn.close()
    with pytest.raises(SystemExit):
        ds.dump(str(db))
