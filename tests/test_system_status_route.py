"""/api/system-status relays TravelNet's "System OK?" read and needs the login."""
import os
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from conftest import signed_in

import app as dashboard

TOKEN = os.environ["DASHBOARD_TOKEN"]


@pytest.fixture
def client():
    dashboard.app.config["TESTING"] = True
    c = dashboard.app.test_client()
    c.set_cookie("tn_session", signed_in())
    return c


def test_requires_login():
    c = dashboard.app.test_client()
    assert c.get("/api/system-status").status_code in (401, 302)


def test_relays_the_read(client):
    body = {"state": "ok", "sources": []}
    with patch.object(dashboard.requests, "get", return_value=SimpleNamespace(ok=True, json=lambda: body, status_code=200)) as g:
        r = client.get("/api/system-status")
    assert r.status_code == 200 and r.get_json() == body
    assert g.call_args[0][0].endswith("/metadata/system-status")


def test_upstream_down_is_503(client):
    with patch.object(dashboard.requests, "get", side_effect=RuntimeError("down")):
        assert client.get("/api/system-status").status_code == 503
