"""/api/trevor/brief relays Trevor's latest brief for the Overview card; it needs the login."""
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
    assert dashboard.app.test_client().get("/api/trevor/brief").status_code in (401, 302)


def test_relays_the_latest_brief_with_trevors_key(client):
    body = {"paused": True, "reason": "disabled", "insight": None}
    with patch.object(dashboard.requests, "get", return_value=SimpleNamespace(ok=True, json=lambda: body, status_code=200)) as g:
        r = client.get("/api/trevor/brief")
    assert r.status_code == 200 and r.get_json() == body
    assert g.call_args[0][0].endswith("/insights/brief/latest") and "X-API-Key" in g.call_args.kwargs["headers"]


def test_trevor_down_is_503(client):
    with patch.object(dashboard.requests, "get", side_effect=RuntimeError("down")):
        assert client.get("/api/trevor/brief").status_code == 503
