"""The location model routes: model status and the movement novelty card. Reads run against demo/schema.sql."""
import os
import json
import sqlite3
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

import pytest

from conftest import signed_in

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
    c.set_cookie("tn_session", signed_in())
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


def test_routine_serves_the_model_unless_it_has_fallen_back(db, client):
    db.execute("INSERT INTO ml_model_status (model, mode, metric, serving_run_id) "
               "VALUES ('loc_routine', 'shadow', 'log_loss', 3)")
    rows = [(f"{day(0)}T12", "", 0.8, 1, 0.22, "model"), (f"{day(0)}T12", "", 0.5, 1, 0.69, "simple"),
            (f"{day(1)}T12", "", 0.7, None, None, "model"), (f"{day(1)}T12", "", 0.4, None, None, "simple"),
            (day(0), "day", None, 0.22, 0.9, "simple")]
    db.executemany("INSERT INTO ml_predictions (model, ts_key, key, value, actual, surprise, source) "
                   "VALUES ('loc_routine', ?, ?, ?, ?, ?, ?)", rows)
    db.commit()
    card = client.get("/api/location/ml/routine").get_json()
    assert card["date"] == day(1) and card["basis"] == "model"
    assert card["hours"] == [{"hour": 12, "chance": 0.7, "simple": 0.4, "away": None}]
    assert card["strength"] == pytest.approx(0.8, abs=0.01)
    assert card["days"] == [{"date": day(0), "surprise": 0.22, "rank": 0.9, "answer": None}]

    db.execute("UPDATE ml_model_status SET serving_run_id = NULL")
    db.commit()
    card = client.get("/api/location/ml/routine").get_json()
    assert card["basis"] == "simple" and card["hours"][0]["chance"] == 0.4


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


def test_place_types_budget_follows_merges_and_weeks(db, client):
    empty = client.get("/api/location/ml/place_types").get_json()
    assert empty["places"] == [] and empty["weeks"] == []
    for place, name, merged in ((1, "Base", None), (2, "Old pin", 3), (3, "Cafe", None)):
        db.execute("INSERT INTO known_places (id, label, latitude, longitude, first_seen, merged_into) "
                   "VALUES (?, ?, 1, 1, ?, ?)", (place, name, day(0), merged))
    for place, family, closed in ((1, "sleep", None), (3, "work", day(1)), (3, "food", None)):
        db.execute("INSERT INTO ml_place_types (known_place_id, family, confidence, source, valid_from, valid_to) "
                   "VALUES (?, ?, 0.7, 'rule', ?, ?)", (place, family, day(0), closed))
    for n, place, mins in ((0, 1, 480), (0, 2, 60), (7, 3, 30), (7, None, 90)):
        db.execute("INSERT INTO ml_stay_points (start_ts, end_ts, local_date, tz, lat, lon, duration_mins, "
                   "known_place_id, feature_version) VALUES (?, ?, ?, 'UTC', 1, 1, ?, ?, 1)",
                   (f"{day(n)}T{mins % 24:02d}:00:00Z", f"{day(n)}T23:00:00Z", day(n), mins, place))
    db.execute("INSERT INTO periods (name, kind, start_date) VALUES ('Leg one', 'travel', ?)", (day(3),))
    db.commit()
    out = client.get("/api/location/ml/place_types").get_json()
    assert [(p["name"], p["family"]) for p in out["places"]] == [("Cafe", "food"), ("Base", "sleep")]
    assert [w["hours"] for w in out["weeks"]] == [{"sleep": 8.0, "food": 1.0}, {"food": 0.5, "unknown": 1.5}]
    assert [(leg["name"], leg["hours"]) for leg in out["legs"]] == [("Leg one", {"food": 0.5, "unknown": 1.5})]


def test_transport_counts_answers_and_shows_the_latest_scores(db, client):
    empty = client.get("/api/location/ml/transport").get_json()
    assert empty == {"status": None, "answers": [], "scores": None}
    for i, value in enumerate(["car", "car", "walk", "mixed"]):
        db.execute("INSERT INTO ml_labels (kind, ref_key, value, source) VALUES ('ml_journey_mode', ?, ?, 'review')",
                   (str(i), value))
    scores = {"model": {"mode_f1": 0.8, "f1_car": 0.7, "n_car": 5, "f1_walk": 0.9, "n_walk": 9},
              "simple": {"mode_f1": 0.5, "f1_car": 0.0, "n_car": 5, "f1_walk": 1.0, "n_walk": 9}}
    db.execute("INSERT INTO ml_runs (model, version, status, started_at, scores_json, serving) "
               "VALUES ('loc_transport', '1', 'success', '2030-01-02T03:00:00Z', ?, 0)", (json.dumps(scores),))
    db.commit()
    out = client.get("/api/location/ml/transport").get_json()
    assert out["answers"] == [{"mode": "car", "n": 2}, {"mode": "walk", "n": 1}]
    assert out["scores"]["trained_on"] == "2030-01-02" and out["scores"]["serving"] is False
    assert out["scores"]["types"] == [{"mode": "walk", "n": 9, "model": 0.9, "simple": 1.0},
                                      {"mode": "car", "n": 5, "model": 0.7, "simple": 0.0}]
    assert dashboard.app.test_client().get("/api/location/ml/transport").status_code != 200


def test_learned_phases_shows_the_states_both_readings_and_the_scores(db, client):
    assert client.get("/api/location/ml/learned_phases").get_json()["states"] == []
    db.execute("INSERT INTO ml_trip_states (state_id, proposed, default_phase, said_phase, averages_json, n_days, active) "
               "VALUES (1, 'On the road', 'moving', 'settled', '{}', 2, 1)")
    db.executemany("INSERT INTO ml_trip_days (date, past_state, full_state) VALUES (?, 1, 1)",
                   [("2030-01-01",), ("2030-01-02",)])
    db.execute("INSERT INTO ml_runs (model, version, status, started_at, scores_json) VALUES ('loc_phases', '1', "
               "'success', '2030-01-03T00:00:00Z', '{\"model\": {\"delay_days\": NaN}, \"simple\": {}}')")
    db.commit()
    out = client.get("/api/location/ml/learned_phases").get_json()
    assert out["states"][0]["phase"] == "settled" and out["states"][0]["name"] == "On the road"
    assert out["full"] == [{"state": 1, "first": "2030-01-01", "last": "2030-01-02", "days": 2}]
    assert out["scores"]["model"]["delay_days"] is None
    assert dashboard.app.test_client().get("/api/location/ml/learned_phases").status_code != 200


def test_settling_lists_moves_newest_first(db, client):
    assert client.get("/api/location/ml/settling").get_json() == {"status": None, "moves": [], "measures": []}
    db.execute("INSERT INTO ml_day_facts (date, feature_version) VALUES (?, 1)", (day(40),))
    db.executemany("INSERT INTO ml_settling_curves (move_date, measure, n_days, counts, shift_hours, points_json) "
                   "VALUES (?, 'steps', 2, 0, ?, '[1, null]')", [(day(0), 2.0), (day(30), -3.0)])
    db.commit()
    out = client.get("/api/location/ml/settling").get_json()
    assert [(m["date"], m["day"], m["shift_hours"]) for m in out["moves"]] == [(day(30), 10, -3.0), (day(0), 40, 2.0)]
    assert out["measures"][0]["moves"][0]["points"] == [1, None]
    assert dashboard.app.test_client().get("/api/location/ml/settling").status_code != 200


def test_destinations_lists_legs_oldest_first(db, client):
    assert client.get("/api/location/ml/destinations").get_json() == {"status": None, "legs": []}
    db.executemany("INSERT INTO ml_destination_profiles (country_code, leg_start_date, leg_end_date, features_json) "
                   "VALUES ('aa', ?, ?, ?)", [(day(30), None, '{"kind": "road"}'), (day(0), day(29), '{"kind": "base"}')])
    db.commit()
    legs = client.get("/api/location/ml/destinations").get_json()["legs"]
    assert [(leg["kind"], leg["start"], leg["end"], leg["group"]) for leg in legs] == [
        ("base", day(0), day(29), None), ("road", day(30), None, None)]
    assert dashboard.app.test_client().get("/api/location/ml/destinations").status_code != 200


def test_embeddings_gives_days_groups_and_both_methods(db, client):
    assert client.get("/api/location/ml/embeddings").get_json() == {"status": None, "days": [], "groups": [],
                                                                    "comparison": None}
    db.execute("INSERT INTO ml_day_facts (date, country_code, feature_version) VALUES (?, 'aa', 1)", (day(0),))
    db.executemany("INSERT INTO ml_day_embeddings (date, embedding_json, umap_x, umap_y, cluster_label, similar_json, "
                   "confidence, model_version) VALUES (?, '[0]', 1.0, 2.0, ?, ?, ?, 'run-1')",
                   [(day(0), "1", '{"date": "x", "matches": []}', 0.9), (day(1), None, None, None)])
    db.executemany("INSERT INTO ml_day_groups (group_id, n_days, missing_share, stands_out_json, active) "
                   "VALUES (?, 1, 0.0, '[]', ?)", [(0, 0), (1, 1)])
    db.execute("INSERT INTO ml_runs (model, version, status, started_at, params_json, scores_json) "
               "VALUES ('loc_embeddings', '1', 'success', '2030-01-02T00:00:00Z', ?, ?)",
               (json.dumps({"method": "pca"}), json.dumps({"model": {}, "simple": {"groups": 2}})))
    db.commit()
    out = client.get("/api/location/ml/embeddings").get_json()
    assert [(d["group"], d["sure"], d["country"], d["similar"]) for d in out["days"]] == [
        (1, 0.9, "aa", {"date": "x", "matches": []}), (None, None, None, None)]
    assert [g["group"] for g in out["groups"]] == [1]
    assert out["comparison"] == {"trained_on": "2030-01-02", "method": "pca", "pca": {"groups": 2}, "autoencoder": None}
    assert dashboard.app.test_client().get("/api/location/ml/embeddings").status_code != 200
