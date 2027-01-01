"""The travel log routes: they pass the day and the answer to TravelNet, and nothing else."""
from unittest.mock import patch

from conftest import signed_in

import app as dashboard


def client():
    c = dashboard.app.test_client()
    c.set_cookie("tn_session", signed_in())
    return c


class Reply:
    status_code, content, headers = 200, b'{"action_id": 7}', {"Content-Type": "application/json"}


def test_the_day_is_passed_through():
    with patch.object(dashboard.requests, "request", return_value=Reply()) as sent:
        r = client().get("/api/location/journeys?date=2030-01-02")
    assert r.status_code == 200
    method, url = sent.call_args[0]
    assert method == "GET" and url.endswith("/upload/location/journeys")
    assert sent.call_args[1]["params"]["date"] == "2030-01-02"


def test_only_the_expected_fields_of_an_answer_are_forwarded():
    body = {"start_ts": "a", "end_ts": "b", "mode": "mixed", "modes": ["walk", "bus"], "source": "model"}
    with patch.object(dashboard.requests, "request", return_value=Reply()) as sent:
        r = client().post("/api/location/journeys/label", json=body, headers={"X-Requested-With": "XMLHttpRequest"})
    assert r.get_json() == {"action_id": 7}
    assert sent.call_args[1]["json"] == {"start_ts": "a", "end_ts": "b", "mode": "mixed", "modes": ["walk", "bus"]}


def test_signed_out_gets_nothing():
    with patch.object(dashboard.requests, "request") as sent:
        assert dashboard.app.test_client().get("/api/location/journeys").status_code == 401
    sent.assert_not_called()
