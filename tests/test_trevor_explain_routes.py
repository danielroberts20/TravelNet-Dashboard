"""/api/trevor/explain and /api/trevor/triage relay to Trevor with its key, and need the login."""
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
    c.environ_base["HTTP_X_REQUESTED_WITH"] = "XMLHttpRequest"
    return c


def ok(body):
    return SimpleNamespace(ok=True, json=lambda: body, status_code=200)


def test_both_need_login():
    c = dashboard.app.test_client()
    c.environ_base["HTTP_X_REQUESTED_WITH"] = "XMLHttpRequest"
    assert c.post("/api/trevor/explain", json={}).status_code in (401, 302)
    assert c.get("/api/trevor/triage").status_code in (401, 302)


def test_explain_relays_with_the_explain_feature(client):
    with patch.object(dashboard.requests, "post", return_value=ok({"status": "ok"})) as p:
        r = client.post("/api/trevor/explain", json={"subject": "card:finance:2026-12-18", "facts": {"lines": []}})
    assert r.status_code == 200
    assert p.call_args[0][0].endswith("/insights/explain") and p.call_args.kwargs["json"]["feature"] == "explain"
    assert "X-API-Key" in p.call_args.kwargs["headers"]


def test_explain_rejects_missing_or_huge_facts(client):
    assert client.post("/api/trevor/explain", json={"subject": "s"}).status_code == 400
    assert client.post("/api/trevor/explain", json={"subject": "s", "facts": {"x": "y" * 7000}}).status_code == 400


def test_triage_asks_for_recent_triage_notes(client):
    with patch.object(dashboard.requests, "get", return_value=ok({"items": []})) as g:
        assert client.get("/api/trevor/triage").status_code == 200
    assert g.call_args.kwargs["params"]["feature"] == "triage"


def test_trevor_down_is_503(client):
    with patch.object(dashboard.requests, "post", side_effect=RuntimeError("down")):
        assert client.post("/api/trevor/explain", json={"subject": "s", "facts": {}}).status_code == 503


def test_spend_story_asks_for_the_weekly_finance_insight(client):
    with patch.object(dashboard.requests, "get", return_value=ok({"items": []})) as g:
        assert client.get("/api/trevor/spend-story").status_code == 200
    q = g.call_args.kwargs["params"]
    assert q["feature"] == "finance" and q["subject_prefix"] == "weekly:" and q["limit"] == 1


def test_explain_accepts_a_body_without_a_json_content_type(client):
    """Regression: the Overview buttons sent JSON as text/plain, the route saw no body and answered 400, so the buttons did nothing."""
    import json
    with patch.object(dashboard.requests, "post", return_value=ok({"status": "ok"})):
        r = client.post("/api/trevor/explain", data=json.dumps({"subject": "card:finance:d", "facts": {"lines": []}}),
                        content_type="text/plain")
    assert r.status_code == 200
