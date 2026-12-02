"""Drift guards between app.py, the demo schema snapshot and the CI workflow."""
import ast
import re
import sqlite3
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
SQL_KEYWORD = re.compile(r"\b(SELECT|INSERT|UPDATE|DELETE)\b")        # real SQL is written in capitals in app.py
TABLE_REF = re.compile(r"\b(?:FROM|JOIN|INTO|UPDATE)\s+\[?\"?([A-Za-z_]\w*)")
NOT_TABLES = {"SELECT", "VALUES", "SET", "WHERE", "ORDER", "GROUP", "LIMIT", "DUAL"}


def sql_strings():
    for node in ast.walk(ast.parse((ROOT / "app.py").read_text())):
        parts = []
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            parts = [node.value]
        elif isinstance(node, ast.JoinedStr):
            parts = [v.value for v in node.values if isinstance(v, ast.Constant)]
        for s in parts:
            if SQL_KEYWORD.search(s):
                yield s


def test_every_table_app_py_reads_exists_in_the_demo_schema():
    mem = sqlite3.connect(":memory:")
    mem.executescript((ROOT / "demo" / "schema.sql").read_text())
    known = {r[0] for r in mem.execute("SELECT name FROM sqlite_master")}
    used = {m for s in sql_strings() for m in TABLE_REF.findall(s) if not m.startswith("sqlite_")} - NOT_TABLES
    assert used, "found no SQL in app.py: the scanner is broken"
    missing = sorted(used - known)
    assert not missing, f"app.py queries {missing} but demo/schema.sql has no such table or view. Re-run demo/dump_schema.py on the Pi."


def test_workflow_runs_every_demo_guard():
    wf = yaml.safe_load((ROOT / ".github" / "workflows" / "tests.yml").read_text())
    text = (ROOT / ".github" / "workflows" / "tests.yml").read_text()
    assert set(wf["jobs"]) >= {"python", "javascript", "demo-bundle", "demo-image"}
    for needle in ("pytest", "node --test tests/js/", "npm run build:demo", "DEMO_BUNDLE_DIR=dist-demo", "scripts/demo-smoke.sh"):
        assert needle in text, needle
    assert "secrets." not in text            # public repository: the workflow needs no secrets
