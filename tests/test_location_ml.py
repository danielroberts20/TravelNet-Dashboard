"""The location model routes: model status and the movement novelty card. Reads run against demo/schema.sql."""
import os
import sqlite3
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

import pytest

import app as dashboard
import location_ml

TOKEN = os.environ["DASHBOARD_TOKEN"]
SCHEMA = Path(__file__).resolve().parents[1] / "demo" / "schema.sql"
FIRST = date(2030, 1, 1)


def day(n):
    return (FIRST + timedelta(days=n)).isoformat()


@pytest.fixture
def db(tmp_path):
    path = tmp_path / "travel.db"
    conn = sqlite3.connect(path)
    conn.executescript(SCHEMA.read_text())
    conn.commit()
    with patch.object(dashboard, "DB_PATH", str(path)):
        yield conn
    conn.close()


@pytest.fixture
def client():
    dashboard.app.config["TESTING"] = True
    c = dashboard.app.test_client()
    c.set_cookie("tn_auth", TOKEN)
    return c


def seed(conn, n_days, *, country=lambda n: "AA", new=lambda n: 0.5, skip=()):
    conn.execute("INSERT INTO ml_model_status (model, mode, can_show, reason, metric) "
                 "VALUES ('loc_novelty', 'shadow', 1, 'A count.', 'mae')")
    for n in range(n_days):
        conn.execute("INSERT INTO ml_day_facts (date, country_code, feature_version) VALUES (?, ?, 1)", (day(n), country(n)))
        if n in skip:
            continue
        conn.execute("INSERT INTO ml_cell_days (lat_i, lon_i, date, n_points) VALUES (1, ?, ?, 3)", (n % 10, day(n)))
        for source, key, value in (("model", "new", new(n)), ("model", "occasional", 0.25),
                                   ("model", "routine", 0.75 - new(n)), ("simple", "new", 0.9)):
            conn.execute("INSERT INTO ml_predictions (model, ts_key, key, value, source) VALUES ('loc_novelty', ?, ?, ?, ?)",
                         (day(n), key, value, source))
    conn.commit()


def card(client):
    return client.get("/api/location/ml/novelty").get_json()


def test_models_lists_the_status_rows(db, client):
    assert client.get("/api/ml/models").get_json() == {"models": []}
    seed(db, 1)
    [row] = client.get("/api/ml/models").get_json()["models"]
    assert (row["model"], row["mode"], row["reason"], row["model_score"]) == ("loc_novelty", "shadow", "A count.", None)


def test_both_routes_need_a_login(db):
    anonymous = dashboard.app.test_client()
    for path in ("/api/ml/models", "/api/location/ml/novelty"):
        assert anonymous.get(path).status_code != 200


def test_an_empty_database_gives_an_empty_card(db, client):
    assert card(client) == {"status": None, "latest": None, "days": [], "total_cells": 0, "warmup_until": None,
                            "stretches": []}


def test_the_card_splits_the_latest_day_and_keeps_gaps_in_the_strip(db, client):
    seed(db, 40, skip={35})
    data = card(client)
    assert data["latest"] == {"date": day(39), "new": 0.5, "occasional": 0.25, "routine": 0.25}
    assert data["total_cells"] == 10
    assert data["warmup_until"] == day(location_ml.WARMUP_DAYS - 1)
    assert [d["date"] for d in data["days"]] == [day(n) for n in range(10, 40)]
    assert data["days"][35 - 10] == {"date": day(35), "new": None, "simple": None, "warmup": False}
    assert data["days"][0]["warmup"] and data["days"][0]["simple"] == 0.9


def test_best_days_are_per_country_stretch_without_the_warm_up(db, client):
    seed(db, 40, country=lambda n: "BB" if 32 <= n < 36 else None if n == 37 else "AA", new=lambda n: n / 100)
    stretches = card(client)["stretches"]
    assert [(s["country_code"], s["start"], s["end"]) for s in stretches] == [
        ("AA", day(36), day(39)), ("BB", day(32), day(35)), ("AA", day(0), day(31))]
    assert [d["date"] for d in stretches[2]["days"]] == [day(31), day(30), day(29)]


def test_phases_lists_runs_newest_first_with_their_baselines(db, client):
    assert client.get("/api/location/ml/phases").get_json() == {"runs": [], "baselines": []}
    for start, label, detail, confirmed in ((day(0), "moving", '{"first": "a", "days": 2}', None),
                                            (day(2), "settled", '{"first": "b", "days": 9, "name": "Invented farm"}', day(11))):
        db.execute("INSERT INTO ml_segments (start_ts, end_ts, label, source, country_code, confirmed_at, detail_json) "
                   "VALUES (?, ?, ?, 'rule', 'AA', ?, ?)", (start, start, label, confirmed, detail))
    db.execute("INSERT INTO ml_baselines (scope, scope_key, feature, window_days, n, computed_at) "
               "VALUES ('phase', 'AA|settled', 'steps', 90, 9, 'now')")
    db.commit()
    out = client.get("/api/location/ml/phases").get_json()
    assert [(r["phase"], r["name"], r["confirmed"]) for r in out["runs"]] == [
        ("settled", "Invented farm", True), ("moving", None, False)]
    assert out["baselines"] == [{"country_code": "AA", "country": None, "phase": "settled", "days": 9}]
    assert dashboard.app.test_client().get("/api/location/ml/phases").status_code != 200
