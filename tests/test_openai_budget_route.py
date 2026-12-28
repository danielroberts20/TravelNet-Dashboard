"""/api/openai/budget relays TravelNet's estimate and never raises; it needs the dashboard login."""
import os
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from conftest import signed_in

import app as dashboard

TOKEN = os.environ["DASHBOARD_TOKEN"]
GOOD = {"configured": True, "remaining": 5.83, "starting": 10.0, "spent": 4.17, "since": "2026-11-20", "low": False}


@pytest.fixture
def client():
    dashboard.app.config["TESTING"] = True
    c = dashboard.app.test_client()
    c.set_cookie("tn_session", signed_in())
    return c


def reply(status=200, body=None):
    return SimpleNamespace(status_code=status, json=lambda: body)


def test_requires_login():
    anon = dashboard.app.test_client()
    r = anon.get("/api/openai/budget")
    assert r.status_code == 401


def test_relays_the_estimate_and_calls_the_private_route_with_the_service_token(client):
    with patch.object(dashboard.requests, "get", return_value=reply(200, GOOD)) as get:
        r = client.get("/api/openai/budget")
    assert r.status_code == 200 and r.get_json() == GOOD
    url = get.call_args[0][0]
    assert url.endswith("/metadata/openai-budget")
    assert get.call_args.kwargs["timeout"] <= 30


def test_not_configured_is_passed_through(client):
    with patch.object(dashboard.requests, "get", return_value=reply(200, {"configured": False})):
        assert client.get("/api/openai/budget").get_json() == {"configured": False}


def test_upstream_errors_become_a_short_error_object(client):
    with patch.object(dashboard.requests, "get", return_value=reply(503, None)):
        assert client.get("/api/openai/budget").get_json() == {"configured": True, "error": "HTTP 503"}
    with patch.object(dashboard.requests, "get", side_effect=ConnectionError("secret-host:1234 refused")):
        out = client.get("/api/openai/budget").get_json()
    assert out == {"configured": True, "error": "TravelNet unavailable"} and "secret-host" not in str(out)


def test_saving_a_balance_is_relayed_and_guarded(client):
    body = {"mode": "set", "amount": 12.5}
    with patch.object(dashboard.requests, "request", return_value=reply(200, GOOD)) as req:
        assert client.post("/api/openai/budget", json=body).status_code == 403     # no X-Requested-With header
        assert not req.called
        r = client.post("/api/openai/budget", json=body, headers={"X-Requested-With": "XMLHttpRequest"})
    assert r.status_code == 200 and r.get_json() == GOOD
    assert req.call_args[0][0] == "POST" and req.call_args[0][1].endswith("/metadata/openai-budget")
    assert req.call_args.kwargs["json"] == body
