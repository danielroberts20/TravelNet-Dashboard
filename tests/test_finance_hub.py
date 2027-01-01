"""The Finance hub routes: summary numbers, the transaction list, name rules, and the relays to TravelNet.

Reads run against a real SQLite file built from demo/schema.sql. Writes are checked by catching what the Dashboard
would forward to TravelNet: only the fields the page is meant to send, and always behind the login.
"""
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pytest
import requests

from conftest import signed_in

import app as dashboard

TOKEN = os.environ["DASHBOARD_TOKEN"]
XHR = {"X-Requested-With": "XMLHttpRequest"}
SCHEMA = Path(__file__).resolve().parents[1] / "demo" / "schema.sql"
NOW = datetime(2026, 12, 18, 12, 0, tzinfo=timezone.utc)


def ts(days_ago):
    return (NOW - timedelta(days=days_ago)).strftime("%Y-%m-%dT%H:%M:%SZ")


@pytest.fixture
def db(tmp_path):
    path = tmp_path / "travel.db"
    conn = sqlite3.connect(path)
    conn.executescript(SCHEMA.read_text())
    conn.commit()
    with patch.object(dashboard, "DB_PATH", str(path)):
        yield conn
    conn.close()


@pytest.fixture
def client():
    dashboard.app.config["TESTING"] = True
    c = dashboard.app.test_client()
    c.set_cookie("tn_session", signed_in())
    return c


def tx(conn, tx_id, merchant, amount, *, source="revolut", currency="AUD", days_ago=1, category=None,
       sub_category=None, confidence=None, internal=0, gbp=None, state=None):
    conn.execute(
        "INSERT INTO transactions (id, source, bank, timestamp, amount, currency, amount_gbp, merchant, description, "
        "category, sub_category, confidence, is_internal, state, raw) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (tx_id, source, "Revolut", ts(days_ago), amount, currency, amount * 0.5 if gbp is None else gbp, merchant,
         "Card payment", category, sub_category, confidence, internal, state, "{}"))
    conn.commit()


def test_summary_on_an_empty_database(client, db):
    body = client.get("/api/hub/finance").get_json()
    assert body["totals"]["n"] == 0 and body["accounts"] == [] and body["sources"] == []
    assert body["queue"] == {"total": 0, "kinds": {}}
    assert body["categoriser"]["uncategorised"] == 0 and body["fx_latest"] is None


def test_failed_and_reversed_payments_are_not_spend(client, db):
    tx(db, "ok", "Lyft", -10.0, category="Transportation", state="COMPLETED")
    tx(db, "no", "Lyft", -32.0, category="Transportation", state="REVERTED")
    tx(db, "held", "Uber", -16.0, category="Transportation", state="REVERTED")
    tx(db, "freed", "Uber", 16.0, category="Transportation", state="REVERTED")
    db.commit()
    body = client.get("/api/hub/finance").get_json()
    assert [(c["category"], c["gbp"], c["n"]) for c in body["spend_by_category"]] == [("Transportation", 5.0, 1)]
    assert body["window"] == {"spent": 5.0, "received": 0, "paid_back": 0}


def test_summary_numbers(client, db):
    tx(db, "a", "Coles", -20.0, category="Groceries", sub_category="Supermarket", confidence=0.95)
    tx(db, "b", "Veludo", -40.0, category="Food & Dining", sub_category="Bar", confidence=0.4)
    tx(db, "c", "Mystery", -10.0)                                              # uncategorised
    tx(db, "d", "Salary", 100.0, category="Income", sub_category="Wages", confidence=1.0)
    tx(db, "e", "Move to savings", -500.0, internal=1)                         # internal: never counted
    tx(db, "f", "Old", -999.0, days_ago=90, category="Travel", sub_category="Flights", confidence=0.9)
    db.execute("INSERT INTO upload_log (source, period_start, period_end, row_count, uploaded_at) "
               "VALUES ('revolut', '2026-11-01', '2026-11-30', 5, '2026-12-01T00:00:00Z')")
    db.execute("INSERT INTO fx_rates (date, source_currency, target_currency, rate, timestamp) "
               "VALUES ('2026-12-15', 'GBP', 'AUD', 2.0, '2026-12-17T00:00:00Z')")
    db.execute("INSERT INTO bank_accounts (provider, external_id, name, currency, mode, last_sync_at) "
               "VALUES ('endute', 'x1', 'Main', 'AUD', 'shadow', '2026-12-18T09:00:00Z')")
    db.execute("INSERT INTO review_queue (domain, kind, ref_key, title, created_at) "
               "VALUES ('finance', 'unique_amount', 'k', 'Unusual', '2026-12-18T00:00:00Z')")
    db.commit()
    with patch.object(dashboard.finance_hub, "datetime", wraps=datetime) as d:
        d.now.return_value = NOW
        body = client.get("/api/hub/finance").get_json()
    assert body["window"] == {"spent": 35.0, "received": 50.0, "paid_back": 0}                  # 10+20+5 spent in GBP; internal and old excluded
    assert body["categoriser"] == {"uncategorised": 1, "low_confidence": 1, "reviewed": 0}
    assert [c["category"] for c in body["spend_by_category"]][0] == "Food & Dining"
    assert body["top_merchants"][0]["name"] == "Veludo"
    [src] = [s for s in body["sources"] if s["source"] == "revolut"]
    assert src["uploads"] == 1 and src["covered_to"] == "2026-11-30" and src["rows"] == 6
    assert body["fx_latest"] == "2026-12-15"
    assert body["accounts"][0]["mode"] == "shadow" and body["accounts"][0]["shadow_rows"] == 0
    assert body["queue"] == {"total": 1, "kinds": {"unique_amount": 1}}


def test_transaction_list_filters_and_names(client, db):
    db.execute("INSERT INTO known_places (id, label, latitude, longitude, first_seen) VALUES (1, 'Nomads', -37.8, 144.9, 'x')")
    db.execute("INSERT INTO sub_places (id, known_place_id, name, created_at) VALUES (10, 1, 'Jekyll and Hyde', 'x')")
    tx(db, "a", "VELUDO", -24.0, category="Food & Dining", sub_category="Bar")
    tx(db, "b", "Coles", -30.0, source="wise_gbp", currency="GBP")
    tx(db, "i", "Internal", -5.0, internal=1)
    db.execute("INSERT INTO transaction_annotations (id, source, currency, display_name, known_place_id, sub_place_id, "
               "alias_id, origin, applied_at) VALUES ('a','revolut','AUD','Jekyll and Hyde',1,10,NULL,'manual','x')")
    db.commit()
    get = lambda q="": client.get("/api/finance/transactions" + q).get_json()  # noqa: E731
    assert get()["total"] == 2                                                  # internal hidden by default
    assert get("?internal=1")["total"] == 3
    [named] = get("?named=yes")["items"]
    assert (named["display_name"], named["place"], named["sub_place"]) == ("Jekyll and Hyde", "Nomads", "Jekyll and Hyde")
    assert [i["id"] for i in get("?named=no")["items"]] == ["b"]
    assert [i["id"] for i in get("?q=jekyll")["items"]] == ["a"]                 # searches the friendly name too
    assert [i["id"] for i in get("?currency=GBP")["items"]] == ["b"]
    assert [i["id"] for i in get("?category=__none__")["items"]] == ["b"]
    assert get("?limit=1")["items"][0]["id"] in ("a", "b") and len(get("?limit=1")["items"]) == 1
    assert get("?limit=abc")["limit"] == 50


def test_transaction_list_works_before_the_new_tables_exist(client, db):
    db.executescript("DROP TABLE transaction_annotations; DROP TABLE transaction_aliases;")
    tx(db, "a", "Coles", -30.0)
    body = client.get("/api/finance/transactions?q=coles&named=yes").get_json()
    assert body["total"] == 1 and body["items"][0]["display_name"] is None
    assert client.get("/api/finance/aliases").get_json() == {"rules": []}
    assert client.get("/api/hub/finance").get_json()["names"] == {"rules": 0, "named": 0}


def test_unnamed_merchants_need_repeats_and_skip_named_rows(client, db):
    for i in range(3):
        tx(db, f"v{i}", "VELUDO", -24.0, days_ago=i + 1)
    tx(db, "once", "One-off", -9.0)
    for i in range(2):
        tx(db, f"c{i}", "Coles", -30.0, days_ago=i + 1)
    db.execute("INSERT INTO transaction_annotations (id, source, currency, origin, display_name, applied_at) "
               "VALUES ('c0','revolut','AUD','manual','Coles','x'), ('c1','revolut','AUD','manual','Coles','x')")
    db.commit()
    names = client.get("/api/finance/unnamed-merchants").get_json()["merchants"]
    assert [m["name"] for m in names] == ["VELUDO"] and names[0]["n"] == 3 and names[0]["id"] == "v0"


def test_places_picker_nests_sub_places_and_hides_archived(client, db):
    db.execute("INSERT INTO known_places (id, label, latitude, longitude, first_seen) VALUES (1, 'Nomads', 0, 0, 'x'), "
               "(2, 'Gone', 0, 0, 'x')")
    db.execute("UPDATE known_places SET deleted_at = 'x' WHERE id = 2") if "deleted_at" in [
        r[1] for r in db.execute("PRAGMA table_info(known_places)")] else None
    db.execute("INSERT INTO sub_places (id, known_place_id, name, created_at, archived_at) VALUES "
               "(10, 1, 'Jekyll', 'x', NULL), (11, 1, 'Old', 'x', 'x')")
    db.commit()
    places = client.get("/api/finance/places").get_json()["places"]
    nomads = [p for p in places if p["label"] == "Nomads"][0]
    assert nomads["sub_places"] == [{"id": 10, "name": "Jekyll"}]
    assert all(p["label"] != "Gone" for p in places)


# ---- relays ----------------------------------------------------------------------------------------------------

def upstream(status=200, body=b"{}"):
    return SimpleNamespace(status_code=status, content=body, headers={"Content-Type": "application/json"})


ROUTES = [
    ("get", "/api/hub/finance"), ("get", "/api/finance/transactions"), ("get", "/api/finance/aliases"),
    ("get", "/api/finance/unnamed-merchants"), ("get", "/api/finance/places"), ("get", "/api/finance/similar"),
    ("get", "/api/review-queue"), ("get", "/api/review-queue/counts"),
    ("get", "/api/review-queue/1"), ("post", "/api/review-queue/1/action"), ("post", "/api/review-queue/actions/1/undo"),
    ("get", "/api/review-queue/groups"), ("post", "/api/review-queue/bulk/preview"), ("post", "/api/review-queue/bulk/apply"),
    ("post", "/api/review-queue/bulk/abc123def456/undo"),
    ("get", "/api/review-queue/rules"), ("post", "/api/review-queue/rules"), ("post", "/api/review-queue/rules/preview"),
    ("post", "/api/review-queue/rules/1"), ("get", "/api/review-queue/auto-handled"),
    ("post", "/api/review-queue/1/resolve"), ("post", "/api/finance/aliases/preview"), ("post", "/api/finance/aliases"),
    ("delete", "/api/finance/aliases/1"), ("post", "/api/finance/aliases/apply"), ("put", "/api/finance/annotation"),
    ("post", "/api/finance/annotation/clear"), ("put", "/api/finance/spend-note"),
    ("delete", "/api/finance/spend-note/n1"), ("post", "/api/finance/category-sample"),
]


@pytest.mark.parametrize("method,path", ROUTES)
def test_every_route_needs_the_login(method, path):
    dashboard.app.config["TESTING"] = True
    r = getattr(dashboard.app.test_client(), method)(path, headers=XHR)
    assert r.status_code == 401


def test_rule_creation_forwards_only_the_expected_fields(client):
    body = {"id": "a", "source": "revolut", "currency": "AUD", "friendly_name": "J&H", "known_place_id": 1,
            "sub_place_id": 10, "apply": True, "is_admin": True, "evil": "x"}
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"id": 3}')) as req:
        r = client.post("/api/finance/aliases", json=body, headers=XHR)
    assert r.status_code == 200 and r.get_json() == {"id": 3}
    args, kw = req.call_args
    assert args[0] == "POST" and args[1].endswith("/upload/transaction/aliases")
    assert set(kw["json"]) == {"id", "source", "currency", "friendly_name", "known_place_id", "sub_place_id", "apply"}


def test_queue_actions_are_limited_and_pass_the_status_through(client):
    with patch.object(dashboard.requests, "request", return_value=upstream(404, b'{"detail":"No such review item"}')) as req:
        r = client.post("/api/review-queue/9/dismiss", json={"resolution": "fine", "x": 1}, headers=XHR)
    assert r.status_code == 404
    assert req.call_args.kwargs["json"] == {"resolution": "fine"}
    assert client.post("/api/review-queue/9/delete", headers=XHR).status_code == 404   # not an action


def test_queue_list_forwards_only_known_filters(client):
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"items": []}')) as req:
        client.get("/api/review-queue?domain=finance&status=open&secret=1")
    assert req.call_args.kwargs["params"] == {"domain": "finance", "status": "open"}


def test_relay_reports_an_unreachable_travelnet(client):
    with patch.object(dashboard.requests, "request", side_effect=requests.ConnectionError("down")):
        r = client.get("/api/review-queue/counts")
        assert r.status_code == 503 and r.get_json()["error"] == "The service could not be reached"


SPEND_NOTES = """CREATE TABLE spend_notes (id TEXT PRIMARY KEY, token_id TEXT, bank TEXT, noted_at TEXT, received_at TEXT,
    description TEXT, notification_title TEXT, notification_text TEXT, parse_status TEXT, amount REAL, currency TEXT,
    merchant TEXT, status TEXT, matched_tx_id TEXT, matched_tx_source TEXT, matched_tx_currency TEXT)"""


def test_transaction_list_shows_the_matched_spend_note(client, db):
    tx(db, "a", "Coles", -19.1)
    tx(db, "b", "Coles", -5.0)
    db.execute("DROP TABLE IF EXISTS spend_notes")
    assert client.get("/api/finance/transactions").get_json()["items"][0]["note"] is None   # works before the table exists
    db.execute(SPEND_NOTES)
    db.execute("INSERT INTO spend_notes (id, bank, noted_at, description, status, matched_tx_id) VALUES "
               "('n1','revolut','2026-12-17T01:00:00Z','weekly shop','matched','a'),"
               "('n2','revolut','2026-12-17T02:00:00Z','still waiting','pending',NULL)")
    db.commit()
    items = {i["id"]: i for i in client.get("/api/finance/transactions").get_json()["items"]}
    assert items["a"]["note"] == "weekly shop" and items["a"]["note_at"] == "2026-12-17T01:00:00Z"
    assert items["b"]["note"] is None                                       # a pending note is not shown anywhere
    assert [i["id"] for i in client.get("/api/finance/transactions?q=weekly").get_json()["items"]] == ["a"]


def test_review_card_routes_relay_only_known_params(client):
    body = {"action": "edit", "params": {"amount": -34, "timestamp": "2026-08-14T10:00:00Z", "evil": 1, "reason": "x"},
            "note": "n" * 400, "is_admin": True}
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"action_id": 5, "item": {}}')) as req:
        r = client.post("/api/review-queue/7/action", json=body, headers=XHR)
    assert r.status_code == 200 and r.get_json()["action_id"] == 5
    args, kw = req.call_args
    assert args[0] == "POST" and args[1].endswith("/upload/review-queue/7/action")
    assert kw["json"] == {"action": "edit", "params": {"amount": -34, "timestamp": "2026-08-14T10:00:00Z", "reason": "x"},
                          "note": "n" * 300}


def test_the_card_on_screen_is_named_to_the_server(client):
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"action_id": 5, "item": {}}')) as req:
        client.post("/api/review-queue/7/action", json={"action": "ask_later", "expected": "abc"}, headers=XHR)
    assert req.call_args.kwargs["json"]["expected"] == "abc"


def test_set_category_reaches_the_server(client):
    pair = {"category": "Entertainment", "sub_category": "Subscriptions & Apps"}
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"action_id": 5, "item": {}}')) as req:
        client.post("/api/review-queue/7/action", json={"action": "set_category", "params": pair}, headers=XHR)
    assert req.call_args.kwargs["json"]["params"] == pair


def test_review_card_routes_pass_errors_through(client):
    with patch.object(dashboard.requests, "request", return_value=upstream(409, b'{"detail":"the ledger row has changed"}')) as req:
        r = client.post("/api/review-queue/actions/3/undo", headers=XHR)
    assert r.status_code == 409 and req.call_args.args[1].endswith("/upload/review-queue/actions/3/undo")
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"item": {}, "history": []}')) as req:
        assert client.get("/api/review-queue/4", headers=XHR).status_code == 200
    assert req.call_args.args[1].endswith("/upload/review-queue/4")
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"items": []}')) as req:
        client.get("/api/review-queue?domain=finance&order=severity&snoozed=only&x=1")
    assert req.call_args.kwargs["params"] == {"domain": "finance", "order": "severity", "snoozed": "only"}


@pytest.mark.parametrize("action,params", [
    ("different", {"value": "7h 32m"}),                                       # a figure read from Apple Health
    ("mode_mixed", {"modes": ["walk", "train"]}),                              # a journey done in more than one way
    ("name_spot", {"name": "Library", "type": "study", "radius_m": 40}),        # a new spot from a location card
])
def test_review_action_keeps_what_the_card_asked_for(client, action, params):
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"action_id": 5}')) as req:
        assert client.post("/api/review-queue/1/action", json={"action": action, "params": params},
                           headers=XHR).status_code == 200
    assert req.call_args.kwargs["json"]["params"] == params


def test_bulk_routes_relay_only_known_fields_and_cap_the_ids(client):
    body = {"item_ids": [1, 2, "3", True, 4.5] + list(range(10, 200)), "action": "dismiss",
            "params": {"reason": "zero_amount", "evil": 1}, "note": "n" * 400, "x": 1}
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"batch_id": "abc123def456", "done": [], "failed": []}')) as req:
        r = client.post("/api/review-queue/bulk/apply", json=body, headers=XHR)
    assert r.status_code == 200
    args, kw = req.call_args
    assert args[0] == "POST" and args[1].endswith("/upload/review-queue/bulk/apply")
    assert kw["json"]["item_ids"] == [1, 2] + list(range(10, 108)) and len(kw["json"]["item_ids"]) == 100
    assert kw["json"]["params"] == {"reason": "zero_amount"} and kw["json"]["note"] == "n" * 300 and "x" not in kw["json"]
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"items": []}')) as req:
        client.post("/api/review-queue/bulk/preview", json={"item_ids": "nope", "action": "ask_later"}, headers=XHR)
    assert req.call_args.kwargs["json"]["item_ids"] == []


def test_bulk_undo_and_groups_relay(client):
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"undone": 2, "failed": []}')) as req:
        assert client.post("/api/review-queue/bulk/abc123def456/undo", headers=XHR).status_code == 200
    assert req.call_args.args[1].endswith("/upload/review-queue/bulk/abc123def456/undo")
    assert client.post("/api/review-queue/bulk/NOT-A-BATCH/undo", headers=XHR).status_code == 404
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"groups": [], "singles": 0}')) as req:
        assert client.get("/api/review-queue/groups?domain=finance&x=1", headers=XHR).status_code == 200
    assert req.call_args.kwargs["params"] == {"domain": "finance"}


def test_rule_routes_relay_only_known_fields(client):
    body = {"group_key": "k|a|c|-", "action": "dismiss", "params": {"reason": "zero_amount", "evil": 1}, "merchant": "Card check",
            "max_severity": 20, "name": "n" * 200, "apply_now": "yes", "is_admin": True}
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"rule": {"id": 3}, "applied": 0}')) as req:
        r = client.post("/api/review-queue/rules", json=body, headers=XHR)
    assert r.status_code == 200
    args, kw = req.call_args
    assert args[0] == "POST" and args[1].endswith("/upload/review-queue/rules")
    assert kw["json"] == {"group_key": "k|a|c|-", "action": "dismiss", "params": {"reason": "zero_amount"}, "merchant": "Card check",
                          "max_severity": 20, "name": "n" * 80, "apply_now": False}          # apply_now only for a real true
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"id": 3}')) as req:
        client.post("/api/review-queue/rules/3", json={"enabled": False, "clear_cap": True, "max_severity": True, "role": "x"}, headers=XHR)
    assert req.call_args.args[1].endswith("/upload/review-queue/rules/3")
    assert req.call_args.kwargs["json"] == {"enabled": False, "clear_cap": True}


def test_rule_list_log_and_errors_pass_through(client):
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"rules": []}')) as req:
        assert client.get("/api/review-queue/rules", headers=XHR).status_code == 200
    assert req.call_args.args[1].endswith("/upload/review-queue/rules")
    with patch.object(dashboard.requests, "request", return_value=upstream(body=b'{"items": [], "total": 0}')) as req:
        client.get("/api/review-queue/auto-handled?days=30&x=1", headers=XHR)
    assert req.call_args.kwargs["params"] == {"days": "30"}
    with patch.object(dashboard.requests, "request", return_value=upstream(400, b'{"detail":"a rule can only dismiss"}')):
        r = client.post("/api/review-queue/rules", json={"action": "edit"}, headers=XHR)
    assert r.status_code == 400


def test_spend_notes_list_shows_every_status_but_not_transfers(client, db):
    assert client.get("/api/finance/spend-notes").get_json() == {"items": []}      # no table yet, or no notes
    db.execute("DROP TABLE IF EXISTS spend_notes")
    db.execute(SPEND_NOTES)
    db.executemany(
        "INSERT INTO spend_notes (id, bank, noted_at, description, amount, currency, merchant, status, parse_status, matched_tx_id) "
        "VALUES (?,?,?,?,?,?,?,?,?,?)",
        [("n1", "commbank", "2026-12-21T01:00:00Z", "bulmers", 5.5, "AUD", "Pub", "pending", "parsed", None),
         ("n2", "wise", "2026-12-20T01:00:00Z", "cheese", 9.8, "AUD", "Woolworths", "matched", "parsed", "END-1"),
         ("n3", "wise", "2026-12-19T01:00:00Z", "a transfer", None, None, None, "pending", "not_a_spend", None)])
    db.commit()
    items = client.get("/api/finance/spend-notes").get_json()["items"]
    assert [i["id"] for i in items] == ["n1", "n2"]                                   # newest first, transfer left out
    assert items[0]["status"] == "pending" and items[1]["matched_tx_id"] == "END-1"
    assert len(client.get("/api/finance/spend-notes?limit=1").get_json()["items"]) == 1


def test_deleted_notes_are_hidden_and_the_rows_carry_the_note_id(client, db):
    tx(db, "a", "Coles", -19.1)
    db.execute("DROP TABLE IF EXISTS spend_notes")
    db.execute(SPEND_NOTES[:-1] + ", deleted_at TEXT)")
    db.execute("INSERT INTO spend_notes (id, bank, noted_at, description, status, matched_tx_id, parse_status, deleted_at) VALUES "
               "('old','revolut','2026-12-17T01:00:00Z','gone','matched','a','parsed','x'),"
               "('new','revolut','2026-12-17T02:00:00Z','kept','matched','a','parsed',NULL)")
    db.commit()
    [item] = client.get("/api/finance/transactions").get_json()["items"]
    assert (item["note_id"], item["note"]) == ("new", "kept")
    assert [n["id"] for n in client.get("/api/finance/spend-notes").get_json()["items"]] == ["new"]


def test_note_edits_are_relayed_with_every_field(client, monkeypatch):
    sent = []

    class Reply:
        status_code = 200
        headers = {"content-type": "application/json"}

        def json(self):
            return {"ok": True}

    monkeypatch.setattr(dashboard.requests, "request", lambda method, url, **kw: sent.append((method, url, kw.get("json"))) or Reply())
    body = {"id": "a", "source": "revolut", "currency": "AUD", "note_id": "n1", "description": "tea"}
    ajax = {"X-Requested-With": "XMLHttpRequest"}
    client.put("/api/finance/spend-note", json=body, headers=ajax)
    client.delete("/api/finance/spend-note/n1", headers=ajax)
    assert sent[0][0] == "PUT" and sent[0][2] == body
    assert sent[1][0] == "DELETE" and sent[1][1].endswith("/upload/transaction/spend-notes/n1")


def test_paybacks_are_shares_and_refunds_only(client, db):
    tx(db, "old", "Hotel", -400.0, days_ago=90, category="Travel & Leisure")
    tx(db, "s", "Tickets", -100.0, category="Entertainment")
    tx(db, "f", "Transfer from Sam", 40.0, category="Friends & Family", sub_category="Reimbursement Received")
    tx(db, "r", "Shop", 6.0, category="Income", sub_category="Refund")
    tx(db, "b", "Shop", 4.0, category="Shopping")
    tx(db, "p", "Job", 900.0, category="Income", sub_category="Salary")
    tx(db, "g", "Gran", 50.0, category="Gifts & Donations", sub_category="Gifts")
    tx(db, "o", "Top-up", 70.0, category="Transfers", sub_category="Internal Transfer")
    tx(db, "u", "Unknown", 30.0)
    tx(db, "v", "Transfer from Sam", 20.0, category="Friends & Family", state="REVERTED")
    body = client.get("/api/hub/finance").get_json()
    assert body["window"]["paid_back"] == 25.0                                  # (40 + 6 + 4) at 0.5
    assert (body["overall"]["spent"], body["overall"]["paid_back"]) == (250.0, 25.0)


def test_a_live_accounts_newest_day_comes_from_the_ledger(client, db):
    db.execute("INSERT INTO bank_accounts (provider, external_id, name, currency, mode, source_label) "
               "VALUES ('endute', 'x1', 'Main', 'AUD', 'live', 'revolut')")
    tx(db, "stmt", "Cafe", -5.0, days_ago=1)
    tx(db, "feed", "Cafe", -5.0, days_ago=3)
    db.execute("UPDATE transactions SET provider = 'endute' WHERE id = 'feed'")
    db.commit()
    [a] = client.get("/api/hub/finance").get_json()["accounts"]
    assert a["shadow_last_txn"] == ts(3) and "source_label" not in a


def test_combined_merchants_count_as_one_everywhere(client, db):
    tx(db, "1", "Cornershop", -10)
    tx(db, "2", "Cornershop (Hill Street)", -20)
    tx(db, "3", "Cornershop (Hill Street)", -20)
    tx(db, "4", "Bakery", -5)
    db.execute("INSERT INTO merchant_groups VALUES (1, 'The Cornershop', '2026-12-01T00:00:00Z')")
    db.executemany("INSERT INTO transaction_merchants VALUES (?, 'revolut', 'AUD', 1, ?)",
                   [("1", "cornershop"), ("2", "cornershop hill street"), ("3", "cornershop hill street")])
    db.commit()

    top = client.get("/api/hub/finance").get_json()["top_merchants"]
    assert top[0] == {"name": "The Cornershop", "gbp": 25.0, "n": 3, "versions": 2}
    assert client.get("/api/finance/unnamed-merchants").get_json()["merchants"] == []

    page = client.get("/api/v1/finance/merchants").get_json()
    assert page["groups"] == [{"id": 1, "name": "The Cornershop", "total": "£25.00", "sub": "2 versions · 3 payments"}]

    items = client.get("/api/v1/finance/transactions?q=the+corner").get_json()["items"]
    assert {(i["title"], i["original"]) for i in items} == {
        ("The Cornershop", "Cornershop"), ("The Cornershop", "Cornershop (Hill Street)")}
    assert client.get("/api/v1/finance/transactions?named=no").get_json()["total"] == 1


def test_merchant_group_routes_relay_only_the_name_and_versions(client):
    with patch.object(dashboard.requests, "request", return_value=upstream()) as sent:
        client.post("/api/finance/merchant-groups", json={"name": "Shop", "keys": ["shop"], "extra": 1}, headers=XHR)
        assert sent.call_args.kwargs["json"] == {"name": "Shop", "keys": ["shop"]}
        client.put("/api/finance/merchant-groups/3", json={"name": "Shop", "keys": ["shop"]}, headers=XHR)
        client.delete("/api/finance/merchant-groups/3", headers=XHR)
        assert sent.call_args.args[0] == "DELETE"
        assert sent.call_args.args[1].endswith("/upload/transaction/merchants/groups/3")


def test_spend_notes_list_reports_the_direction(client, db):
    db.execute("DROP TABLE IF EXISTS spend_notes")
    db.execute(SPEND_NOTES)
    db.execute("INSERT INTO spend_notes (id, bank, noted_at, description, amount, currency, status, parse_status) "
               "VALUES ('n1','commbank','2026-12-21T01:00:00Z','x',45.0,'AUD','pending','parsed')")
    db.commit()
    assert client.get("/api/finance/spend-notes").get_json()["items"][0]["direction"] == "spend"
    db.execute("ALTER TABLE spend_notes ADD COLUMN direction TEXT NOT NULL DEFAULT 'spend'")
    db.execute("UPDATE spend_notes SET direction = 'credit'")
    db.commit()
    assert client.get("/api/finance/spend-notes").get_json()["items"][0]["direction"] == "credit"
