import os
from types import SimpleNamespace
from unittest.mock import patch

import pytest

import app as dashboard

TOKEN = os.environ["DASHBOARD_TOKEN"]


@pytest.fixture
def client():
    dashboard.app.config["TESTING"] = True
    c = dashboard.app.test_client()
    c.set_cookie("tn_auth", TOKEN)
    c.environ_base["HTTP_X_REQUESTED_WITH"] = "XMLHttpRequest"
    return c


def test_needs_merchants(client):
    assert client.post("/api/trevor/propose-names", json={"merchants": []}).status_code == 400


def test_forwards_a_capped_clean_list(client):
    merchants = [{"name": f"M{i}", "n": 3, "amount": -4.5, "currency": "USD", "id": "secret-id"} for i in range(20)]
    with patch.object(dashboard.requests, "post", return_value=SimpleNamespace(ok=True, json=lambda: {"proposals": {}}, status_code=200)) as p:
        assert client.post("/api/trevor/propose-names", json={"merchants": merchants}).status_code == 200
    sent = p.call_args.kwargs["json"]["items"]
    assert len(sent) == 12 and set(sent[0]) == {"key", "raw_text", "currency", "count", "usual_amount"}
    assert p.call_args[0][0].endswith("/insights/propose-names")


def test_trevor_down_is_503(client):
    with patch.object(dashboard.requests, "post", side_effect=RuntimeError("x")):
        assert client.post("/api/trevor/propose-names", json={"merchants": [{"name": "A"}]}).status_code == 503
