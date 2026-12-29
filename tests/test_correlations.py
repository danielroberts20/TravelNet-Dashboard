"""correlations.py: the strongest links, in the same words the matrix uses (src/mlCorrelations.js)."""
import json
import sqlite3

import pytest

import correlations


def exists(conn, name):
    return conn.execute("SELECT 1 FROM sqlite_master WHERE name = ?", (name,)).fetchone() is not None


FEATURES = [{"key": "avg_hrv_ms", "label": "HRV", "family": "cardio"},
            {"key": "sleep_hours", "label": "Sleep", "family": "sleep"},
            {"key": "steps", "label": "Steps", "family": "activity"},
            {"key": "distance_km", "label": "Distance", "family": "activity"}]


@pytest.fixture
def conn():
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.execute("CREATE TABLE ml_runs (id INTEGER PRIMARY KEY, model TEXT, started_at TEXT, finished_at TEXT, "
               "status TEXT, days_used INTEGER, params_json TEXT, notes TEXT)")
    db.execute("CREATE TABLE ml_feature_correlations (run_id INTEGER, view TEXT, lag INTEGER, feature_x TEXT, "
               "feature_y TEXT, n INTEGER, spearman_rho REAL, ci_low REAL, ci_high REAL, robust INTEGER, structural INTEGER)")
    db.execute("CREATE TABLE ml_daily_features (run_id INTEGER)")
    db.execute("INSERT INTO ml_runs VALUES (1, 'feature_correlations', '2026-01-15T02:00:00Z', '2026-01-15T02:01:00Z', "
               "'success', 120, '{}', ?)", (json.dumps({"features": FEATURES}),))
    for x, y, rho, lag, robust, structural in (
            ("avg_hrv_ms", "sleep_hours", 0.33, 0, 1, 0), ("steps", "distance_km", 0.95, 0, 1, 1),
            ("steps", "avg_hrv_ms", -0.6, 0, 1, 0), ("sleep_hours", "steps", 0.2, 0, 0, 0),
            ("distance_km", "steps", 0.5, 0, 1, 0), ("steps", "steps", 0.7, 1, 1, 0)):
        db.execute("INSERT INTO ml_feature_correlations VALUES (1, 'day_to_day', ?, ?, ?, 120, ?, ?, ?, ?, ?)",
                   (lag, x, y, rho, rho - 0.15, rho + 0.15, robust, structural))
    yield db
    db.close()


def test_the_sentence_is_the_one_the_matrix_writes():
    cell = {"spearman_rho": 0.33, "ci_low": 0.18, "ci_high": 0.48, "n": 120}
    assert correlations.describe(cell, "HRV", "Sleep") == (
        "On days your HRV ran above your normal, your sleep tended to run higher than usual "
        "(ρ 0.33, 95% CI 0.18 to 0.48, 120 days).")
    assert "your sleep the next day tended to run" in correlations.describe(cell, "HRV", "Sleep", lag=1)
    assert "run lower than usual (ρ −0.40" in correlations.describe({**cell, "spearman_rho": -0.4}, "HRV", "Sleep")


def test_strongest_is_cross_family_unless_asked_and_never_structural(conn):
    run = correlations.latest_run(conn, exists)
    assert [(x["x"], x["y"]) for x in correlations.strongest(conn, run)] == [
        ("steps", "avg_hrv_ms"), ("avg_hrv_ms", "sleep_hours")]
    assert any(x["x"] == "distance_km" for x in correlations.strongest(conn, run, same_family=True))
    assert correlations.strongest(conn, run, lag=1, same_family=True) == []


def test_without_a_run_there_is_nothing_to_say(conn):
    conn.execute("DELETE FROM ml_runs")
    assert correlations.build(conn, exists) == {"status": None, "link": None, "finished_at": None}


def test_a_failed_latest_run_is_reported_beside_the_last_good_one(conn):
    conn.execute("INSERT INTO ml_runs VALUES (2, 'feature_correlations', '2026-01-16T02:00:00Z', NULL, 'failed', 0, NULL, NULL)")
    built = correlations.build(conn, exists)
    assert built["status"]["last_error"] and built["link"]["x"] == "steps"
