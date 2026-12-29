"""The write log, plain error text, cache headers and service links."""
import os
import re
import sqlite3
import subprocess
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
import requests

import app as dashboard
import write_log
from conftest import signed_in
from plain_errors import plain, upstream_message

WRITE = {"X-Requested-With": "XMLHttpRequest"}


@pytest.fixture
def log(tmp_path):
    w = write_log.WriteLog(str(tmp_path))
    with patch.object(dashboard, "WRITES", w):
        yield w


@pytest.fixture
def client(log):
    c = dashboard.app.test_client()
    c.set_cookie("tn_session", signed_in(), domain="localhost")
    return c


def answer(status=200, body=None, text=""):
    r = MagicMock(ok=status < 400, status_code=status, text=text, content=b"{}")
    r.json = MagicMock(return_value=body) if body is not None else MagicMock(side_effect=ValueError("no json"))
    return r


def test_a_change_is_recorded_without_its_contents(client, log):
    with patch.object(dashboard.requests, "post", return_value=answer(body={"ok": True})):
        r = client.post("/api/config", json={"key": "SOME_LIMIT", "value": "very private words"}, headers=WRITE)
    assert r.status_code == 200
    row, = log.latest()
    assert (row["method"], row["route"], row["target"], row["status"]) == ("POST", "/api/config", "key=SOME_LIMIT", 200)
    assert row["device"] and row["device_id"] and row["ms"] is not None
    assert b"private words" not in Path(log.path).read_bytes()
    assert os.stat(log.path).st_mode & 0o077 == 0


def test_a_failed_change_is_recorded_and_its_error_is_plain(client, log):
    boom = requests.ConnectionError("HTTPConnectionPool(host='ingest', port=8000)")
    with patch.object(dashboard.requests, "delete", side_effect=boom):
        r = client.delete("/api/places/12", headers=WRITE)
    assert r.status_code == 503 and r.get_json() == {"error": "The service could not be reached"}
    row, = log.latest()
    assert (row["route"], row["target"], row["status"]) == ("/api/places/<int:place_id>", "place_id=12", 503)


def test_reads_and_refused_requests_are_not_recorded(client, log):
    client.get("/api/devices")
    client.post("/api/config", json={"key": "A"})                                   # no X-Requested-With
    dashboard.app.test_client().post("/api/config", json={"key": "A"}, headers=WRITE)   # not signed in
    assert log.latest() == []


def test_a_broken_log_does_not_stop_the_action(client):
    with patch.object(dashboard, "WRITES", write_log.WriteLog("/nonexistent")), \
         patch.object(dashboard.requests, "post", return_value=answer(body={"ok": True})):
        assert client.post("/api/config", json={"key": "A"}, headers=WRITE).status_code == 200


def test_target_keeps_only_record_numbers_and_known_names():
    body = {"id": 4, "note": "dinner with a friend", "amount": 12, "apply_id": True, "filename": "bad name; x", "container": "trevor"}
    assert write_log.target({"entry_id": "a title", "place_id": 7}, body) == "container=trevor id=4 place_id=7"
    assert write_log.target(None, ["x"]) == ""


def test_old_rows_are_dropped(log):
    log.start({"id": 1}, "POST", "/old", "")
    with sqlite3.connect(log.path) as c:
        c.execute("UPDATE writes SET at = at - ?", ((write_log.KEEP_DAYS + 1) * 86400,))
    log.start({"id": 1}, "POST", "/new", "")
    assert [r["route"] for r in log.latest()] == ["/new"]


def test_plain_text_hides_the_details():
    for e in (sqlite3.OperationalError("no such table: secret_table"), OSError(2, "No such file", "/data/private"),
              requests.Timeout("host=10.0.0.1"), KeyError("internal")):
        assert not re.search(r"secret|/data|10\.0|internal", plain(e))
    assert upstream_message(answer(400, {"detail": "Unknown key"})) == "Unknown key"
    assert upstream_message(answer(500, {"detail": "Traceback"})) == "The service answered with an error (500)"
    assert upstream_message(answer(502, text="<html>")) == "The service answered with an error (502)"


def test_private_replies_are_not_stored(client):
    assert client.get("/api/devices").headers["Cache-Control"] == "no-store"
    assert "no-store" not in client.get("/sw.js").headers["Cache-Control"]


def test_the_watchdog_log_is_read_with_the_read_only_key(client):
    ok = MagicMock(ok=True, json=lambda: {"lines": ["one"]})
    with patch.object(dashboard, "WATCHDOG_IP", "watchdog.test"), patch.object(dashboard, "WATCHDOG_READ_TOKEN", "read-key"), \
         patch.object(dashboard.requests, "get", return_value=ok) as get:
        assert client.get("/api/watchdog/logs").get_json() == {"lines": ["one"]}
    assert get.call_args.kwargs["headers"] == {"Authorization": "Bearer read-key"}
    assert not hasattr(dashboard, "WATCHDOG_ADMIN_TOKEN")          # the control token never reaches this service


def test_links_come_from_the_environment(client, monkeypatch):
    with patch.object(dashboard, "WATCHDOG_UI_URL", "https://watchdog.example"), patch.object(dashboard, "PREFECT_UI_URL", ""):
        assert client.get("/api/links").get_json() == {"watchdog": "https://watchdog.example", "prefect": ""}
    assert dashboard.app.test_client().get("/api/links").status_code == 401
    monkeypatch.setenv("X_URL", "javascript:alert(1)")
    assert dashboard._https_link("X_URL") == ""


def test_no_private_network_name_is_in_the_code():
    root = Path(__file__).resolve().parents[1]
    files = subprocess.run(["git", "ls-files"], cwd=root, capture_output=True, text=True, check=True).stdout.split("\n")
    for f in filter(None, files):
        if (root / f).is_file():
            assert not re.search(rb"tail[0-9a-f]{6}", (root / f).read_bytes()), f
