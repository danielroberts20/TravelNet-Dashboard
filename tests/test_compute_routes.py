"""/api/compute/*: the Compute PC card's state (TravelNet's lease view, SSH reachability, the power guard's last
report from compute_power) and the four writes relayed to TravelNet."""
import json
import os
import sqlite3
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from conftest import signed_in

import app as dashboard

TOKEN = os.environ["DASHBOARD_TOKEN"]
SCHEMA = Path(__file__).resolve().parents[1] / "demo" / "schema.sql"
XHR = {"X-Requested-With": "XMLHttpRequest"}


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


def resp(status, body):
    r = MagicMock(status_code=status)
    r.json.return_value = body
    return r


LEASE = {"woken_at": "2026-12-05T08:00:00Z", "lease_until": None, "hard_limit_hours": 24.0, "lease_max_hours": 168.0}


def test_state_combines_lease_reachability_and_the_last_report(db, client):
    hb = {"guard_version": "2", "mode": "shadow", "situation": "wake", "reason": "hard_limit",
          "deadline": "2026-12-06T08:00:00Z", "ssh_logins": [{"user": "x", "address": "100.64.0.9"}]}
    db[1].execute("INSERT INTO compute_power (source, last_heartbeat_at, last_heartbeat_json) VALUES ('api', ?, ?)",
                  ("2026-12-05T09:55:00Z", json.dumps(hb)))
    db[1].execute("INSERT INTO compute_power (source) VALUES ('api')")   # a newer row with no report yet
    db[1].commit()
    with patch.object(dashboard.requests, "get", side_effect=[resp(200, LEASE), resp(200, {"active": True, "polling": True, "changed_at": "2026-12-05T09:50:00Z"})]):
        out = client.get("/api/compute/state").get_json()
    assert out["lease"] == LEASE and out["ssh_reachable"] is True and out["error"] is None
    assert out["ssh_polling"] is True and out["ssh_changed_at"] == "2026-12-05T09:50:00Z"
    assert out["heartbeat"]["at"] == "2026-12-05T09:55:00Z" and out["heartbeat"]["mode"] == "shadow"
    assert "ssh_logins" not in out["heartbeat"]          # login addresses are not passed to the page


def test_state_survives_travelnet_being_down(db, client):
    with patch.object(dashboard.requests, "get", side_effect=OSError("down")):
        out = client.get("/api/compute/state").get_json()
    assert out["error"] == "TravelNet unavailable" and out["heartbeat"] is None


def test_state_without_the_table(tmp_path, client):
    empty = tmp_path / "e.db"
    sqlite3.connect(empty).execute("CREATE TABLE daily_summary (date TEXT)")
    with patch.object(dashboard, "DB_PATH", str(empty)), \
            patch.object(dashboard.requests, "get", side_effect=[resp(503, {}), resp(200, {"active": False})]):
        out = client.get("/api/compute/state").get_json()
    assert out["error"] == "HTTP 503" and out["heartbeat"] is None and out["ssh_reachable"] is False


def test_writes_are_relayed_with_the_dashboard_source(client):
    with patch.object(dashboard.requests, "request", return_value=resp(200, {"status": "ok"})) as req:
        assert client.post("/api/compute/wake", headers=XHR).status_code == 200
        assert req.call_args.args == ("POST", f"{dashboard.FASTAPI_URL}/compute/wake")
        assert req.call_args.kwargs["params"] == {"source": "dashboard"}
        assert client.post("/api/compute/shutdown", headers=XHR).status_code == 200
        assert req.call_args.args[1].endswith("/compute/shutdown")
        assert client.delete("/api/compute/lease", headers=XHR).status_code == 200
        assert req.call_args.args[0] == "DELETE"
        assert client.post("/api/compute/lease", json={"hours": 48, "reason": "x" * 300}, headers=XHR).status_code == 200
        assert req.call_args.kwargs["json"] == {"hours": 48.0, "reason": "x" * 200}


def test_lease_hours_are_checked_before_relaying(client):
    with patch.object(dashboard.requests, "request") as req:
        for bad in (0, -1, 169, "x", None):
            assert client.post("/api/compute/lease", json={"hours": bad}, headers=XHR).status_code == 400
        assert not req.called


def test_travelnet_errors_pass_through(client):
    with patch.object(dashboard.requests, "request", return_value=resp(503, {"detail": "nope"})):
        r = client.post("/api/compute/wake", headers=XHR)
    assert r.status_code == 503 and r.get_json() == {"detail": "nope"}
    with patch.object(dashboard.requests, "request", side_effect=OSError("down")):
        assert client.post("/api/compute/shutdown", headers=XHR).status_code == 502


def test_routes_need_login_and_writes_need_the_header(client):
    anon = dashboard.app.test_client()
    assert anon.get("/api/compute/state").status_code == 401
    assert client.post("/api/compute/wake").status_code == 403      # no X-Requested-With


def test_only_the_state_route_is_open_in_the_demo():
    src = (Path(__file__).resolve().parents[1] / "demo" / "demo_app.py").read_text()
    allowed_get = src.split("ALLOWED_GET = {", 1)[1].split("}", 1)[0]
    allowed_post = src.split("ALLOWED_POST = {", 1)[1].split("}", 1)[0]
    assert '"compute_state"' in allowed_get
    for name in ("compute_wake", "compute_lease_set", "compute_lease_end", "compute_shutdown"):
        assert name not in allowed_post and name not in allowed_get


def test_state_passes_the_live_probe_through(db, client):
    probe = {"open": False, "wsl": False, "windows": False, "stable": True, "changed_at": "2026-12-05T09:58:00Z"}
    with patch.object(dashboard.requests, "get", side_effect=[resp(200, LEASE), resp(200, {"active": False, "probe": probe})]):
        out = client.get("/api/compute/state").get_json()
    assert out["probe"] == probe


def test_state_probe_is_none_from_an_older_travelnet(db, client):
    with patch.object(dashboard.requests, "get", side_effect=[resp(200, LEASE), resp(200, {"active": True})]):
        assert client.get("/api/compute/state").get_json()["probe"] is None


def test_shutdown_is_relayed_with_the_dashboard_source(client):
    with patch.object(dashboard.requests, "request", return_value=resp(200, {"status": "sent"})) as req:
        assert client.post("/api/compute/shutdown", headers=XHR).status_code == 200
        assert req.call_args.args == ("POST", f"{dashboard.FASTAPI_URL}/compute/shutdown")
        assert req.call_args.kwargs["params"] == {"source": "dashboard"}
