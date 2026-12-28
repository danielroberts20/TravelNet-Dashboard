"""The reasons behind the Overview cards' warnings: what they say, what they leave out, and that the route still returns
them when Trevor cannot answer. Runs against a real SQLite file built from demo/schema.sql, with made-up rows."""
import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from conftest import signed_in

import app as dashboard
import explain_why

SCHEMA = Path(__file__).resolve().parents[1] / "demo" / "schema.sql"
NOW = datetime(2026, 1, 20, 12, 0, tzinfo=timezone.utc)
WARN = lambda *labels: [{"label": x, "value": "3", "status": "warn"} for x in labels]


@pytest.fixture
def db(tmp_path):
    path = tmp_path / "travel.db"
    conn = sqlite3.connect(path)
    conn.executescript(SCHEMA.read_text())
    have = {r[1] for r in conn.execute("PRAGMA table_info(review_queue)")}
    for col in ("severity", "suggested_action", "snoozed_until", "deferred_at", "explanation"):
        if col not in have:
            conn.execute(f"ALTER TABLE review_queue ADD COLUMN {col} {'REAL' if col == 'severity' else 'TEXT'}")
    conn.commit()
    with patch.object(dashboard, "DB_PATH", str(path)):
        yield conn
    conn.close()


def item(conn, domain, kind, ref, payload=None, explanation=None, severity=None, deferred=None, snoozed=None):
    conn.execute("INSERT INTO review_queue (domain, kind, ref_key, title, payload, explanation, severity, deferred_at, snoozed_until, created_at) "
                 "VALUES (?, ?, ?, 'Secret Cafe', ?, ?, ?, ?, ?, '2026-01-18T00:00:00Z')",
                 (domain, kind, ref, json.dumps(payload) if payload else None,
                  json.dumps(explanation) if explanation else None, severity, deferred, snoozed))
    conn.commit()


def mismatch(typ, action, code, source="revolut"):
    return {"type": typ, "scope": {"source": source}, "headline": "Secret Cafe",
            "suggestion": {"action": action, "code": code}}


def tx(conn, ref, merchant, category=None, amount=-5.0):
    conn.execute("INSERT INTO transactions (id, source, bank, timestamp, amount, currency, merchant, category, is_internal, raw) "
                 "VALUES (?, 'revolut', 'Revolut', '2026-01-10T00:00:00Z', ?, 'GBP', ?, ?, 0, '{}')", (ref, amount, merchant, category))
    conn.commit()


def build(conn, card, lines, deployments=()):
    conn.row_factory = sqlite3.Row
    out = explain_why.build(conn, dashboard.table_exists, card, lines, deployments=lambda: list(deployments), now=NOW)
    return {w["label"]: w["lines"] for w in out}


def job(name, last="2026-01-17T03:00:00Z", state="COMPLETED", paused=False):
    return {"name": name, "paused": paused, "schedule": {"next_run_epoch": datetime(2026, 1, 24, 3, tzinfo=timezone.utc).timestamp(),
            "timezone": "UTC"}, "last_auto_run": {"start_time_iso": last, "start_time": last[:19], "state_type": state}}


def test_finance_review_splits_suggested_from_unsure_without_names(db):
    item(db, "finance", "txn_mismatch", "1", explanation=mismatch("missing_in_manual", "dismiss", "zero_amount"))
    item(db, "finance", "txn_mismatch", "2", explanation=mismatch("date_mismatch", "accept_api", "weekend"))
    item(db, "finance", "txn_mismatch", "3", explanation=mismatch("missing_in_api", "ask_later", "no_known_cause"),
         severity=40, deferred="2026-01-19")
    got = build(db, "finance", WARN("Review"))["Review"]
    assert got[0] == "2 items have a suggested answer: 1 to dismiss (1 zero amount); 1 to accept the bank's figure (1 weekend booking)."
    assert got[1] == "1 needs a look by hand, £40 between them: 1 Revolut on the statement but not in the bank feed."
    assert got[2] == "You chose ask me later on 1 of these."
    assert "Secret" not in json.dumps(got)


def test_snoozed_items_are_left_out_of_the_reasons(db):
    item(db, "finance", "txn_mismatch", "1", explanation=mismatch("missing_in_manual", "dismiss", "zero_amount"),
         snoozed="2026-01-25")
    item(db, "finance", "txn_mismatch", "2", explanation=mismatch("date_mismatch", "accept_api", "weekend"))
    got = build(db, "finance", WARN("Review"))["Review"]
    assert got == ["1 item has a suggested answer: 1 to accept the bank's figure (1 weekend booking).",
                   "1 snoozed item is left out."]


def test_a_queue_that_is_all_snoozed_says_nothing_to_review(db):
    item(db, "health", "sleep_overlap", "2026-01-15", payload={"night": "2026-01-15", "minutes": 47}, snoozed="upload>2026-01-01")
    assert build(db, "health", WARN("Review"))["Review"] == ["The only open item is snoozed, so there is nothing to review now."]


def test_categoriser_counts_what_past_decisions_will_answer(db):
    tx(db, "a", "Secret Cafe", "Food & Dining")
    db.execute("INSERT INTO category_feedback (id, source, currency, category, sub_category, verdict, reviewed_at) "
               "VALUES ('a', 'revolut', 'GBP', 'Food & Dining', 'Cafes', 'confirmed', '2026-01-11')")
    tx(db, "b", "secret   cafe")
    tx(db, "c", "Elsewhere")
    got = build(db, "finance", WARN("Categoriser"), [job("Categorise Transactions")])["Categoriser"]
    assert got[0] == "2 transactions are waiting for the categoriser, last run Sat 17 Jan; its next run is Sat 24 Jan at 03:00."
    assert got[1].startswith("1 of the 2 are from merchants you have filed before")
    assert "Secret" not in json.dumps(got) and "Elsewhere" not in json.dumps(got)


def test_lines_that_are_ok_are_not_explained(db):
    tx(db, "b", "Elsewhere")
    assert build(db, "finance", [{"label": "Categoriser", "status": "ok"}]) == {}


def place(conn, created="2026-01-19 00:00:00"):
    conn.execute("INSERT INTO places (lat_snap, lon_snap, created_at) VALUES (1.25, 2.5, ?)", (created,))
    conn.commit()


def test_new_place_waits_for_the_next_run_and_gives_no_coordinates(db):
    place(db)
    got = build(db, "location", WARN("Address lookups"), [job("Geocode Places")])["Address lookups"]
    assert got[-1] == "Nothing to do unless it is still waiting after that run."
    assert "1.25" not in json.dumps(got)


@pytest.mark.parametrize("kwargs, expected", [
    ({"state": "FAILED"}, "Its last run failed."),
    ({"paused": True}, "paused"),
    ({"last": "2026-01-19T12:00:00Z"}, "already waiting when the job last ran"),
])
def test_stuck_lookups_say_so(db, kwargs, expected):
    place(db)
    got = build(db, "location", WARN("Address lookups"), [job("Geocode Places", **kwargs)])["Address lookups"]
    assert expected in " ".join(got)


def test_health_review_lists_nights_without_the_device_name(db):
    item(db, "health", "sleep_overlap", "2026-01-15", payload={"night": "2026-01-15", "minutes": 47, "sources": ["My Watch"]})
    got = build(db, "health", WARN("Review"))["Review"]
    assert "15 Jan (47 min)" in got[0] and "My Watch" not in json.dumps(got)


def test_a_missing_table_is_not_an_error(tmp_path):
    conn = sqlite3.connect(tmp_path / "empty.db")
    for card, label in (("finance", "Review"), ("finance", "Categoriser"), ("location", "Address lookups"), ("health", "Data gaps")):
        assert build(conn, card, WARN(label)) == {}


@pytest.fixture
def client():
    dashboard.app.config["TESTING"] = True
    c = dashboard.app.test_client()
    c.set_cookie("tn_session", signed_in())
    c.environ_base["HTTP_X_REQUESTED_WITH"] = "XMLHttpRequest"
    return c


def body(**extra):
    return {"subject": "card:health:2026-01-20", "facts": {"card": "Health", "lines": WARN("Review"), **extra}}


def test_route_sends_trevor_the_same_reasons_it_returns(db, client):
    item(db, "health", "sleep_overlap", "2026-01-15", payload={"night": "2026-01-15", "minutes": 47})
    reply = SimpleNamespace(ok=True, json=lambda: {"status": "ok", "insight": None}, status_code=200)
    with patch.object(dashboard.requests, "post", return_value=reply) as p:
        got = client.post("/api/trevor/explain", json=body(why={"Review": ["made up by the browser"]})).get_json()
    assert p.call_args.kwargs["json"]["facts"]["why"] == {w["label"]: w["lines"] for w in got["why"]}
    assert "made up" not in json.dumps(got)


@pytest.mark.parametrize("down", [{"side_effect": RuntimeError("down")},
                                  {"return_value": SimpleNamespace(ok=False, status_code=500)}])
def test_reasons_still_come_back_when_trevor_cannot_answer(db, client, down):
    item(db, "health", "sleep_overlap", "2026-01-15", payload={"night": "2026-01-15", "minutes": 47})
    with patch.object(dashboard.requests, "post", **down):
        r = client.post("/api/trevor/explain", json=body())
    assert r.status_code == 200 and r.get_json()["status"] == "unavailable" and r.get_json()["why"]
