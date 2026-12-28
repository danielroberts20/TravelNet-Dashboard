"""/api/journal/entries/<id>/trevor relays the owner's hide-from-Trevor choice to TravelNet; it needs the login."""
import os
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from conftest import signed_in

import app as dashboard

TOKEN = os.environ["DASHBOARD_TOKEN"]
HDR = {"X-Requested-With": "XMLHttpRequest"}


@pytest.fixture
def client():
    dashboard.app.config["TESTING"] = True
    c = dashboard.app.test_client()
    c.set_cookie("tn_session", signed_in())
    return c


def upstream(status=200, body=b'{"status": "success"}'):
    return SimpleNamespace(status_code=status, content=body, headers={"Content-Type": "application/json"})


def test_requires_login():
    r = dashboard.app.test_client().put("/api/journal/entries/e1/trevor", json={"visible": True}, headers=HDR)
    assert r.status_code == 401


def test_forwards_only_the_visible_flag_to_travelnet(client):
    with patch.object(dashboard.requests, "request", return_value=upstream()) as req:
        r = client.put("/api/journal/entries/e1/trevor", json={"visible": True, "text": "x"}, headers=HDR)
    assert r.status_code == 200
    method, url = req.call_args[0][:2]
    assert method == "PUT" and url.endswith("/upload/journal/entries/e1/trevor")
    assert req.call_args.kwargs["json"] == {"visible": True}


@pytest.mark.parametrize("body", [{}, {"visible": "true"}, {"visible": 1}, {"visible": None}])
def test_anything_unclear_means_hidden(client, body):
    with patch.object(dashboard.requests, "request", return_value=upstream()) as req:
        client.put("/api/journal/entries/e1/trevor", json=body, headers=HDR)
    assert req.call_args.kwargs["json"] == {"visible": False}


def test_the_patch_and_delete_routes_are_unchanged(client):
    with patch.object(dashboard.requests, "request", return_value=upstream()) as req:
        client.delete("/api/journal/entries/e1", headers=HDR)
    assert req.call_args[0][0] == "DELETE" and req.call_args[0][1].endswith("/entries/e1")


def test_audit_summary_route_needs_login_and_relays_trevors_counts():
    assert dashboard.app.test_client().get("/api/trevor/audit", headers=HDR).status_code == 401
    c = dashboard.app.test_client(); c.set_cookie("tn_session", signed_in())
    ok = SimpleNamespace(ok=True, status_code=200, json=lambda: {"turns": 3})
    with patch.object(dashboard.requests, "get", return_value=ok) as g:
        r = c.get("/api/trevor/audit?days=500", headers=HDR)
    assert r.status_code == 200 and r.get_json() == {"turns": 3}
    assert g.call_args.args[0].endswith("/audit/summary") and g.call_args.kwargs["params"] == {"days": 90}
    with patch.object(dashboard.requests, "get", side_effect=OSError("down")):
        assert c.get("/api/trevor/audit", headers=HDR).status_code == 503
