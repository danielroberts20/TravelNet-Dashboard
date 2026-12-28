"""/api/prefect/deployments: last run per deployment, even for rarely-run flows, and a short cache."""
import os
import time
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from conftest import signed_in

import app as dashboard

TOKEN = os.environ["DASHBOARD_TOKEN"]
DEPS = [
    {"id": "d-frequent", "name": "Check Watchdog", "schedules": []},
    {"id": "d-monthly", "name": "Restore Test", "schedules": []},
]


def run(dep, auto, rid):
    return {"id": rid, "deployment_id": dep, "auto_scheduled": auto, "start_time": "2026-12-01T04:00:00Z",
            "state": {"type": "COMPLETED", "name": "Completed"}}


def fake_post(url, **kw):
    body = kw.get("json", {})
    if url.endswith("/deployments/filter"):
        return SimpleNamespace(status_code=200, json=lambda: DEPS, raise_for_status=lambda: None)
    dep = body["flow_runs"]["deployment_id"]["any_"]
    assert len(dep) == 1, "one deployment per run query, so busy flows cannot crowd out quiet ones"
    runs = {"d-frequent": [run("d-frequent", True, "r1"), run("d-frequent", False, "r2")],
            "d-monthly": [run("d-monthly", True, "r3")]}[dep[0]]
    return SimpleNamespace(status_code=200, json=lambda: runs, raise_for_status=lambda: None)


@pytest.fixture
def client():
    dashboard.app.config["TESTING"] = True
    dashboard._prefect_cache["data"] = None
    c = dashboard.app.test_client()
    c.set_cookie("tn_session", signed_in())
    return c


def test_every_deployment_gets_its_own_last_run(client):
    with patch.object(dashboard.requests, "post", side_effect=fake_post):
        rows = {r["id"]: r for r in client.get("/api/prefect/deployments").get_json()}
    assert rows["d-monthly"]["last_auto_run"]["flow_run_id"] == "r3"
    assert rows["d-frequent"]["last_auto_run"]["flow_run_id"] == "r1"
    assert rows["d-frequent"]["last_manual_run"]["flow_run_id"] == "r2"


def test_result_is_cached_then_cleared_by_a_manual_trigger(client):
    with patch.object(dashboard.requests, "post", side_effect=fake_post) as post:
        client.get("/api/prefect/deployments")
        n = post.call_count
        client.get("/api/prefect/deployments")
        assert post.call_count == n, "second load inside the cache window must not call Prefect"
        trig = SimpleNamespace(status_code=200, json=lambda: {"id": "x", "name": "n"}, raise_for_status=lambda: None)
        with patch.object(dashboard.requests, "post", return_value=trig):
            assert client.post("/api/prefect/run/d-monthly", headers={"X-Requested-With": "XMLHttpRequest"}).status_code == 200
        assert dashboard._prefect_cache["data"] is None


def test_prefect_down_is_not_cached(client):
    with patch.object(dashboard.requests, "post", side_effect=dashboard.requests.ConnectionError("down")):
        assert client.get("/api/prefect/deployments").status_code == 503
    assert dashboard._prefect_cache["data"] is None


def run_inline(target):
    target()


def test_stale_cache_is_returned_at_once_and_refreshed_in_the_background(client):
    stale = [{"id": "old", "name": "Old"}]
    dashboard._prefect_cache["data"], dashboard._prefect_cache["at"] = stale, time.time() - 120
    with patch.object(dashboard.requests, "post", side_effect=fake_post) as post, \
         patch.object(dashboard, "_spawn", run_inline):
        body = client.get("/api/prefect/deployments").get_json()
    assert body == stale                                   # the page is not held up
    assert post.call_count > 0                             # but a refresh ran
    assert {r["id"] for r in dashboard._prefect_cache["data"]} == {"d-frequent", "d-monthly"}


def test_a_failed_background_refresh_keeps_the_old_data(client):
    stale = [{"id": "old", "name": "Old"}]
    dashboard._prefect_cache["data"], dashboard._prefect_cache["at"] = stale, time.time() - 120
    with patch.object(dashboard.requests, "post", side_effect=dashboard.requests.ConnectionError("down")), \
         patch.object(dashboard, "_spawn", run_inline):
        assert client.get("/api/prefect/deployments").get_json() == stale
    assert dashboard._prefect_cache["data"] == stale


def test_data_older_than_ten_minutes_waits_for_prefect(client):
    dashboard._prefect_cache["data"], dashboard._prefect_cache["at"] = [{"id": "old"}], time.time() - 3600
    with patch.object(dashboard.requests, "post", side_effect=fake_post):
        rows = client.get("/api/prefect/deployments").get_json()
    assert {r["id"] for r in rows} == {"d-frequent", "d-monthly"}
