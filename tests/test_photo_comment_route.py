"""/api/photos/<id>/comment relays the owner's comment and Trevor-sharing choice to TravelNet; it needs the login."""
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


def upstream(status=200, body=b'{"status": "success"}'):
    return SimpleNamespace(status_code=status, content=body, headers={"Content-Type": "application/json"})


def test_requires_login():
    r = dashboard.app.test_client().post("/api/photos/5/comment", json={"comment": "x"},
                                         headers={"X-Requested-With": "XMLHttpRequest"})
    assert r.status_code == 401


def test_forwards_a_cleaned_body_to_the_private_photo_route(client):
    with patch.object(dashboard.requests, "request", return_value=upstream()) as req:
        r = client.post("/api/photos/5/comment", json={"comment": "Best coffee", "trevor_visible": 1, "evil": "x"},
                        headers={"X-Requested-With": "XMLHttpRequest"})
    assert r.status_code == 200
    method, url = req.call_args[0][:2]
    assert method == "POST" and url.endswith("/upload/photos/5/comment")
    assert req.call_args.kwargs["json"] == {"comment": "Best coffee", "trevor_visible": True}      # nothing else passes


def test_a_missing_body_clears_the_comment_and_never_shares(client):
    with patch.object(dashboard.requests, "request", return_value=upstream()) as req:
        client.post("/api/photos/5/comment", json={}, headers={"X-Requested-With": "XMLHttpRequest"})
    assert req.call_args.kwargs["json"] == {"comment": "", "trevor_visible": False}


def test_upstream_errors_and_status_are_relayed(client):
    with patch.object(dashboard.requests, "request", return_value=upstream(404, b'{"detail": "No photo with that id"}')):
        r = client.post("/api/photos/5/comment", json={"comment": "x"}, headers={"X-Requested-With": "XMLHttpRequest"})
    assert r.status_code == 404 and b"No photo" in r.data
    with patch.object(dashboard.requests, "request", side_effect=ConnectionError("down")):
        r = client.post("/api/photos/5/comment", json={"comment": "x"}, headers={"X-Requested-With": "XMLHttpRequest"})
    assert r.status_code == 503


def test_the_demo_cannot_write_comments():
    import re
    src = open(os.path.join(os.path.dirname(dashboard.__file__), "demo", "demo_app.py")).read()
    allowed_post = re.search(r"ALLOWED_POST = \{([^}]*)\}", src).group(1)
    assert "photo_comment" not in allowed_post


def test_day_lock_routes_relay_put_and_delete(client):
    with patch.object(dashboard.requests, "request", return_value=upstream(200, b'{"locked": true}')) as req:
        h = {"X-Requested-With": "XMLHttpRequest"}
        assert client.put("/api/journal/days/2026-11-21/lock", headers=h).status_code == 200
        assert req.call_args.args[:2] == ("PUT", f"{dashboard.FASTAPI_URL}/upload/journal/days/2026-11-21/lock")
        assert client.delete("/api/journal/days/2026-11-21/lock", headers=h).status_code == 200
        assert req.call_args.args[:2] == ("DELETE", f"{dashboard.FASTAPI_URL}/upload/journal/days/2026-11-21/lock")



def test_day_lock_needs_the_login_and_the_demo_cannot_use_it(client):
    import re
    client.delete_cookie("tn_session")
    assert client.put("/api/journal/days/2026-11-21/lock", headers={"X-Requested-With": "XMLHttpRequest"}).status_code in (401, 302)
    src = open(os.path.join(os.path.dirname(dashboard.__file__), "demo", "demo_app.py")).read()
    for name in ("ALLOWED_GET", "ALLOWED_POST"):
        assert "journal_day_lock" not in re.search(name + r" = \{([^}]*)\}", src).group(1)


def test_redescribe_is_relayed_and_defaults_to_queueing(client):
    with patch.object(dashboard.requests, "request", return_value=upstream(200, b'{"status": "success"}')) as req:
        assert client.post("/api/photos/5/redescribe", json={}, headers={"X-Requested-With": "XMLHttpRequest"}).status_code == 200
        assert req.call_args.args[:2] == ("POST", f"{dashboard.FASTAPI_URL}/upload/photos/5/redescribe")
        assert req.call_args.kwargs["json"] == {"queued": True}
        client.post("/api/photos/5/redescribe", json={"queued": False}, headers={"X-Requested-With": "XMLHttpRequest"})
        assert req.call_args.kwargs["json"] == {"queued": False}


def test_redescribe_needs_the_login_and_the_demo_cannot_use_it(client):
    import re
    client.delete_cookie("tn_session")
    assert client.post("/api/photos/5/redescribe", json={}, headers={"X-Requested-With": "XMLHttpRequest"}).status_code in (401, 302)
    src = open(os.path.join(os.path.dirname(dashboard.__file__), "demo", "demo_app.py")).read()
    assert "photo_redescribe" not in re.search(r"ALLOWED_POST = \{([^}]*)\}", src).group(1)
