"""/api/category-review/* relays the category review page to TravelNet; every route needs the login."""
import os
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from conftest import signed_in

import app as dashboard

TOKEN = os.environ["DASHBOARD_TOKEN"]
XHR = {"X-Requested-With": "XMLHttpRequest"}


@pytest.fixture
def client():
    dashboard.app.config["TESTING"] = True
    c = dashboard.app.test_client()
    c.set_cookie("tn_session", signed_in())
    return c


def upstream(status=200, body=b'{"items": []}'):
    return SimpleNamespace(status_code=status, content=body, headers={"Content-Type": "application/json"})


@pytest.mark.parametrize("method,path", [
    ("get", "/api/category-review/sample"),
    ("get", "/api/category-review/categories"),
    ("get", "/api/category-review/stats"),
    ("post", "/api/category-review"),
])
def test_requires_login(method, path):
    r = getattr(dashboard.app.test_client(), method)(path, headers=XHR)
    assert r.status_code == 401


def test_sample_passes_the_limit_through(client):
    with patch.object(dashboard.requests, "request", return_value=upstream()) as req:
        r = client.get("/api/category-review/sample?limit=7")
    assert r.status_code == 200
    method, url = req.call_args[0][:2]
    assert method == "GET" and url.endswith("/upload/transaction/review/sample")
    assert req.call_args.kwargs["params"]["limit"] == "7"


def test_save_forwards_only_the_five_expected_fields(client):
    body = {"id": "a", "source": "wise", "currency": "USD", "category": "Groceries", "sub_category": "Supermarket", "evil": 1}
    with patch.object(dashboard.requests, "request", return_value=upstream(200, b'{"verdict": "confirmed"}')) as req:
        r = client.post("/api/category-review", json=body, headers=XHR)
    assert r.status_code == 200
    method, url = req.call_args[0][:2]
    assert method == "POST" and url.endswith("/upload/transaction/review")
    assert req.call_args.kwargs["json"] == {k: v for k, v in body.items() if k != "evil"}


def test_upstream_errors_are_relayed(client):
    with patch.object(dashboard.requests, "request", return_value=upstream(400, b'{"detail": "do not go together"}')):
        r = client.post("/api/category-review", json={"id": "a"}, headers=XHR)
    assert r.status_code == 400 and b"do not go together" in r.data


def test_a_dead_backend_is_a_503(client):
    with patch.object(dashboard.requests, "request", side_effect=RuntimeError("down")):
        r = client.get("/api/category-review/stats")
    assert r.status_code == 503
