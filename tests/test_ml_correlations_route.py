"""/api/ml/correlations, /pair and /history: read the latest successful run written by TravelNet's
compute-feature-correlations flow (ml_runs, ml_daily_features, ml_feature_correlations)."""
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
FEATURES = [{"key": "avg_hrv_ms", "label": "HRV", "unit": "ms", "family": "cardio", "calendar_proxy": False, "valid_days": 3},
            {"key": "sleep_hours", "label": "Sleep", "unit": "h", "family": "sleep", "calendar_proxy": False, "valid_days": 3}]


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


def add_run(conn, started, status="success", rho=0.4, lag1=True):
    notes = {"features": FEATURES, "families": ["cardio", "sleep"], "excluded_this_run": {"avg_valence": "only 10 valid days (needs 30)"},
             "excluded_by_design": {"atl": "tied to ctl"}, "transit_days_excluded": 2}
    rid = conn.execute(
        "INSERT INTO ml_runs (model, version, status, started_at, finished_at, days_used, features_used, params_json, notes) "
        "VALUES ('feature_correlations', '1', ?, ?, ?, 177, 2, ?, ?)",
        (status, started, started, json.dumps({"min_pairs": 30}), json.dumps(notes))).lastrowid
    for view in ("day_to_day", "within_country", "raw"):
        conn.execute("INSERT INTO ml_feature_correlations (run_id, view, lag, feature_x, feature_y, n, n_eff, spearman_rho, "
                     "pearson_r, ci_low, ci_high, p_value, q_value, split_half_ok, structural, robust) "
                     "VALUES (?, ?, 0, 'avg_hrv_ms', 'sleep_hours', 120, 110.5, ?, 0.38, 0.2, 0.55, 0.001, 0.004, 1, 0, ?)",
                     (rid, view, rho, int(view == "day_to_day")))
        if lag1:
            for fx, fy in (("avg_hrv_ms", "sleep_hours"), ("sleep_hours", "avg_hrv_ms"), ("avg_hrv_ms", "avg_hrv_ms")):
                conn.execute("INSERT INTO ml_feature_correlations (run_id, view, lag, feature_x, feature_y, n, structural) "
                             "VALUES (?, ?, 1, ?, ?, 20, ?)", (rid, view, fx, fy, int(fx == fy)))
    for i, d in enumerate(("2026-11-01", "2026-11-02", "2026-11-03")):
        cc = "us" if i == 2 else "au"
        conn.execute("INSERT INTO ml_daily_features (run_id, date, feature, value, baseline, country_code) VALUES (?, ?, 'avg_hrv_ms', ?, 50, ?)", (rid, d, 50 + i, cc))
        conn.execute("INSERT INTO ml_daily_features (run_id, date, feature, value, baseline, country_code) VALUES (?, ?, 'sleep_hours', ?, ?, ?)",
                     (rid, d, 7 + i, None if i == 2 else 7.5, cc))
    conn.commit()
    return rid


def get(client, url):
    r = client.get(url)
    assert r.status_code == 200, r.data
    return r.get_json()


@pytest.mark.parametrize("url", ["/api/ml/correlations", "/api/ml/correlations/pair?x=a&y=b",
                                 "/api/ml/correlations/history?x=a&y=b"])
def test_requires_login(url):
    assert dashboard.app.test_client().get(url).status_code == 401


def test_no_run_yet(db, client):
    out = get(client, "/api/ml/correlations")
    assert out["status"] == "no_run" and out["run"] is None


def test_missing_tables_are_not_an_error(tmp_path, client):
    empty = tmp_path / "empty.db"
    sqlite3.connect(empty).execute("CREATE TABLE daily_summary (date TEXT)")
    with patch.object(dashboard, "DB_PATH", str(empty)):
        assert get(client, "/api/ml/correlations")["status"] == "no_tables"
        assert get(client, "/api/ml/correlations/pair?x=a&y=b")["points"] == []
        assert get(client, "/api/ml/correlations/history?x=a&y=b")["history"] == []


def test_latest_successful_run_with_all_views(db, client):
    add_run(db[1], "2026-12-01T09:40:00Z", rho=0.1)
    newest = add_run(db[1], "2026-12-02T09:40:00Z", rho=0.4)
    add_run(db[1], "2026-12-03T09:40:00Z", status="failed", rho=0.9)
    out = get(client, "/api/ml/correlations")
    assert out["run"]["id"] == newest and out["lag"] == 0 and "notes" not in out["run"]
    assert set(out["views"]) == {"day_to_day", "within_country", "raw"}
    cols = out["columns"]
    cell = dict(zip(cols, out["views"]["day_to_day"][0]))
    assert cell["feature_x"] == "avg_hrv_ms" and cell["spearman_rho"] == 0.4 and cell["robust"] == 1
    assert [f["key"] for f in out["features"]] == ["avg_hrv_ms", "sleep_hours"]
    assert out["excluded"] == {"atl": "tied to ctl", "avg_valence": "only 10 valid days (needs 30)"}
    assert out["transit_days_excluded"] == 2


def test_next_day_view_returns_ordered_pairs(db, client):
    add_run(db[1], "2026-12-02T09:40:00Z")
    out = get(client, "/api/ml/correlations?lag=1")
    assert out["lag"] == 1 and len(out["views"]["raw"]) == 3


def test_bad_lag_is_refused(client):
    assert client.get("/api/ml/correlations?lag=2").status_code == 400
    assert client.get("/api/ml/correlations?lag=x").status_code == 400
    assert client.get("/api/ml/correlations/pair?x=a&y=b&view=nope").status_code == 400


def test_pair_points_follow_the_view(db, client):
    add_run(db[1], "2026-12-02T09:40:00Z")
    raw = get(client, "/api/ml/correlations/pair?x=avg_hrv_ms&y=sleep_hours&view=raw&lag=0")
    assert [(p["date"], p["x"], p["y"], p["country"]) for p in raw["points"]] == [
        ("2026-11-01", 50, 7, "au"), ("2026-11-02", 51, 8, "au"), ("2026-11-03", 52, 9, "us")]
    assert raw["cell"]["spearman_rho"] == 0.4
    d2d = get(client, "/api/ml/correlations/pair?x=avg_hrv_ms&y=sleep_hours&view=day_to_day&lag=0")
    assert [(p["x"], p["y"]) for p in d2d["points"]] == [(0, -0.5), (1, 0.5)]     # no baseline on the 3rd → left out
    # Asking for the pair the other way round still finds the stored same-day cell.
    assert get(client, "/api/ml/correlations/pair?x=sleep_hours&y=avg_hrv_ms&view=raw")["cell"]["spearman_rho"] == 0.4


def test_pair_at_lag_one_pairs_x_today_with_y_tomorrow(db, client):
    add_run(db[1], "2026-12-02T09:40:00Z")
    out = get(client, "/api/ml/correlations/pair?x=avg_hrv_ms&y=sleep_hours&view=raw&lag=1")
    assert [(p["date"], p["x"], p["y"]) for p in out["points"]] == [("2026-11-01", 50, 8), ("2026-11-02", 51, 9)]


def test_pair_refuses_features_not_in_the_run(db, client):
    add_run(db[1], "2026-12-02T09:40:00Z")
    assert client.get("/api/ml/correlations/pair?x=avg_hrv_ms&y=secret&view=raw").status_code == 404


def test_history_lists_runs_oldest_first_and_skips_failed(db, client):
    add_run(db[1], "2026-12-01T09:40:00Z", rho=0.1)
    add_run(db[1], "2026-12-02T09:40:00Z", rho=0.4)
    add_run(db[1], "2026-12-03T09:40:00Z", status="failed", rho=0.9)
    out = get(client, "/api/ml/correlations/history?x=sleep_hours&y=avg_hrv_ms&view=day_to_day")
    assert [(h["run_at"][:10], h["rho"]) for h in out["history"]] == [("2026-12-01", 0.1), ("2026-12-02", 0.4)]


def test_routes_are_on_the_demo_allow_list():
    """Read from source: importing demo_app patches app.py in place."""
    src = (Path(__file__).resolve().parents[1] / "demo" / "demo_app.py").read_text()
    allowed = src.split("ALLOWED_GET = {", 1)[1].split("}", 1)[0]
    for name in ("ml_correlations", "ml_correlation_pair", "ml_correlation_history"):
        assert f'"{name}"' in allowed
