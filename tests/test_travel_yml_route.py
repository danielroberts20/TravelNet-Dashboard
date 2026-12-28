"""POST /api/travel-yml: the editor validates the file; meta.trip_start is optional now that the period owns the start."""
import os

import pytest

from conftest import signed_in

import app as dashboard

TOKEN = os.environ["DASHBOARD_TOKEN"]
XHR = {"X-Requested-With": "XMLHttpRequest"}

BASE = """
meta:
  base_city: London
%s
legs:
  - id: uk
    name: UK
    planned: {arrival: "2026-06-11"}
map_route: []
links: {}
"""


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(dashboard, "TRAVEL_YML_PATH", str(tmp_path / "travel.yml"))
    dashboard.app.config["TESTING"] = True
    c = dashboard.app.test_client()
    c.set_cookie("tn_session", signed_in())
    return c


def _post(client, trip_start_line):
    return client.post("/api/travel-yml", json={"content": BASE % trip_start_line}, headers=XHR)


def test_a_file_without_trip_start_is_accepted(client, tmp_path):
    assert _post(client, "").status_code == 200
    assert "trip_start" not in (tmp_path / "travel.yml").read_text()


def test_a_valid_trip_start_is_accepted(client):
    assert _post(client, '  trip_start: "2026-06-11"').status_code == 200


def test_a_bad_trip_start_is_still_refused(client):
    r = _post(client, '  trip_start: "11/06/2026"')
    assert r.status_code == 400 and "YYYY-MM-DD" in r.get_json()["error"]


def test_the_other_required_keys_are_still_required(client):
    r = client.post("/api/travel-yml", json={"content": "meta: {}\nlegs: []\n"}, headers=XHR)
    assert r.status_code == 400 and "map_route" in r.get_json()["error"]


def test_trip_end_null_or_a_date_is_accepted_and_a_bad_one_refused(client):
    assert _post(client, "  trip_end: null").status_code == 200
    assert _post(client, '  trip_end: "2029-05-31"').status_code == 200
    r = _post(client, '  trip_end: "next year"')
    assert r.status_code == 400 and "meta.trip_end" in r.get_json()["error"]
