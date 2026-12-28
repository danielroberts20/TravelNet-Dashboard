"""/api/categoriser-report: the latest report written by TravelNet's evaluate-categoriser flow into ml_runs."""
import json
import os
import sqlite3
from pathlib import Path
from unittest.mock import patch

import pytest

from conftest import signed_in

import app as dashboard

TOKEN = os.environ["DASHBOARD_TOKEN"]
SCHEMA = Path(__file__).resolve().parents[1] / "demo" / "schema.sql"


@pytest.fixture
def db(tmp_path):
    path = tmp_path / "travel.db"
    conn = sqlite3.connect(path)
    conn.executescript(SCHEMA.read_text())
    conn.commit()
    yield path, conn
    conn.close()


@pytest.fixture
def client(db):
    dashboard.app.config["TESTING"] = True
    c = dashboard.app.test_client()
    c.set_cookie("tn_session", signed_in())
    with patch.object(dashboard, "DB_PATH", str(db[0])):
        yield c


def add_run(conn, model, status, notes, params=None):
    conn.execute("INSERT INTO ml_runs (model, version, status, started_at, params_json, notes) VALUES (?, '1', ?, "
                 "'2026-01-01T00:00:00Z', ?, ?)", (model, status, json.dumps(params or {}), json.dumps(notes)))
    conn.commit()


def test_requires_login():
    assert dashboard.app.test_client().get("/api/categoriser-report", headers={"X-Requested-With": "x"}).status_code == 401


def test_no_report_yet(client):
    assert client.get("/api/categoriser-report").get_json() == {"report": None}


def test_returns_the_latest_successful_report_and_never_the_cached_answers(client, db):
    add_run(db[1], "categoriser_eval", "success", {"holdout": {"n": 1}})
    add_run(db[1], "categoriser_eval", "success", {"holdout": {"n": 2}}, params={"holdout": ["secret-id"]})
    add_run(db[1], "categoriser_eval", "failed", {"holdout": {"n": 3}})
    add_run(db[1], "feature_correlations", "success", {"features": []})
    r = client.get("/api/categoriser-report")
    assert r.get_json() == {"report": {"holdout": {"n": 2}}}
    assert b"secret-id" not in r.data


def test_database_without_the_table(client, tmp_path):
    empty = tmp_path / "empty.db"
    sqlite3.connect(empty).close()
    with patch.object(dashboard, "DB_PATH", str(empty)):
        assert client.get("/api/categoriser-report").get_json() == {"report": None}
