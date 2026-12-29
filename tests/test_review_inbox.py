"""The Review inbox: the card shape, the order, and that every field a card asks for reaches TravelNet."""
import json

import pytest

import app as dashboard
import finance_hub
import review_inbox
from conftest import signed_in


def action(aid, needs=(), **extra):
    return {"id": aid, "label": aid.title(), "needs": list(needs), "defaults": {}, "consequence": "Invented.", **extra}


def item(item_id, kind, actions=None, domain="finance", severity=None, created="2026-01-10T00:00:00Z", suggestion=None,
         payload=None, **extra):
    explanation = None if actions is None else {
        "headline": f"Card {item_id}", "reason": "Invented.", "hash": "abc", "actions": actions,
        "suggestion": suggestion or {}, "evidence": {"table": {"columns": ["", ""], "rows": [["A", 1]]}}}
    return {"id": item_id, "domain": domain, "kind": kind, "title": f"Title {item_id}", "status": "open", "severity": severity,
            "created_at": created, "snoozed_until": None, "deferred_at": None, "payload": payload or {},
            "explanation": explanation, **extra}


# One action for every kind of input a card can ask for.
CATEGORIES = {"Food": ["Cafe", "Restaurant"]}
ASKING = [
    action("dismiss", ["reason"]), action("snooze", ["until"], untils=["1d", "7d"]),
    action("mode_mixed", ["modes"], chip=True, options=[["walk", "Walk"], ["bus", "Bus"]]),
    action("different", ["value"], chip=True), action("set_category", ["category", "sub_category"]),
    action("edit_flight", ["flight"]), action("edit", ["amount", "timestamp", "description"]), action("name_spot", ["name"]),
    action("rename", ["name"]), action("confirm_unusual"),
]


def test_money_first_then_wrong_totals_then_memory_then_models_and_deferred_last():
    items = [item(1, "category_check"), item(2, "low_sleep"), item(3, "txn_mismatch", severity=2.0),
             item(4, "sleep_overlap"), item(5, "txn_mismatch", severity=40.0),
             item(6, "txn_mismatch", severity=900.0, deferred_at="2026-01-11T00:00:00Z"),
             item(7, "low_sleep", created="2026-01-01T00:00:00Z")]
    assert [i["id"] for i in review_inbox.ordered(items)] == [5, 3, 4, 7, 2, 1, 6]
    assert review_inbox.priority(items[4])[1] == "£40.00 at stake"
    assert review_inbox.priority(items[5])[1] == review_inbox.DEFERRED_REASON
    assert review_inbox.priority(item(8, "a_new_kind"))[1] == "Waiting for an answer"


def test_every_field_a_card_asks_for_gets_through_the_proxy():
    card = review_inbox.card(item(1, "txn_mismatch", ASKING, payload={"manual": {"amount": -1.0}}), CATEGORIES)
    keys = {f["key"] for a in card["actions"] for f in a["fields"] if f["in"] == "params"}
    assert {"reason", "until", "modes", "value", "category", "sub_category", "origin_iata", "departed_at", "amount",
            "name", "radius_m"} <= keys
    assert keys <= set(finance_hub.REVIEW_PARAM_KEYS)
    assert all(a["fields"] for a in card["actions"])


@pytest.mark.parametrize("offered", ASKING, ids=lambda a: a["id"])
def test_an_answer_reaches_travelnet_with_its_parameters(offered, monkeypatch):
    """The body a client builds from the contract, sent through the Dashboard, arrives at TravelNet whole."""
    card = review_inbox.card(item(9, "txn_mismatch", [offered], domain="location", payload={"manual": {}}), CATEGORIES)
    built = card["actions"][0]
    body = dict(built["body"], params={f["key"]: ["walk", "bus"] if f["type"] == "choices" else f"x-{f['key']}"
                                       for f in built["fields"] if f["in"] == "params"}, note="a note")
    seen = {}

    class Answer:
        status_code, content, headers = 200, b'{"action_id": 1}', {"Content-Type": "application/json"}

    def request(method, url, json=None, **_kw):
        seen.update(method=method, url=url, json=json)
        return Answer()

    monkeypatch.setattr(dashboard.requests, "request", request)
    client = dashboard.app.test_client()
    client.set_cookie(dashboard.COOKIE_NAME, signed_in())
    resp = client.post(built["post"], json=body, headers={"X-Requested-With": "XMLHttpRequest"})
    assert resp.status_code == 200
    assert seen["url"].endswith("/upload/review-queue/9/action")
    assert seen["json"] == {"action": offered["id"], "params": body["params"], "note": "a note", "expected": "abc"}


def test_what_runs_at_once_and_what_asks_first():
    offered = [action("accept_api"), action("dismiss", ["reason"]), action("remove_duplicates", confirm=True),
               action("confirm_unusual"), action("set_category", ["category", "sub_category"]), action("edit", ["amount"])]
    suggestion = {"action": "dismiss", "params": {"reason": "zero_amount"}, "reason": "Nothing paid.", "confidence": "high"}
    card = review_inbox.card(item(1, "txn_mismatch", offered, suggestion=suggestion, payload={"manual": {"amount": -1}}), CATEGORIES)
    by_id = {a["id"]: a for a in card["actions"]}
    assert card["actions"][0]["id"] == "dismiss" and by_id["dismiss"]["suggested"]
    assert by_id["dismiss"]["direct"] and by_id["dismiss"]["body"]["params"] == {"reason": "zero_amount"}
    assert by_id["accept_api"]["direct"]
    assert not any(by_id[k]["direct"] for k in ("remove_duplicates", "confirm_unusual", "set_category", "edit"))
    assert by_id["remove_duplicates"]["confirm"] and by_id["edit"]["confirm"]


def test_a_card_with_no_explanation_can_still_be_closed():
    card = review_inbox.card(item(3, "hr_spike", domain="health", payload={"timestamp": "2026-01-02T03:04:05+00:00", "min_bpm": 1}))
    assert [a["post"] for a in card["actions"]] == ["/api/review-queue/3/resolve", "/api/review-queue/3/dismiss"]
    assert card["facts"][0]["at"] == "2026-01-02T03:04:05Z"
    assert not card["bulk"]
    named = review_inbox.card(item(4, "unique_amount", payload={"id": "t1", "source": "demo", "merchant": "Invented Shop"}))
    assert named["rename"]["id"] == "t1" and named["headline"] == "Invented Shop"


def test_an_answered_card_from_a_link_offers_nothing():
    closed = item(5, "low_sleep", [action("watch_off")], domain="health", status="resolved")
    body = review_inbox.inbox([], {}, area="all", kind="", view="open", focus=closed)
    assert body["focus"]["actions"] == [] and body["focus_note"] == "That card has already been answered."


def test_counts_views_and_tools_follow_the_area():
    counts = {"finance": {"total": 2, "kinds": {"txn_mismatch": 2}, "snoozed": 1}, "health": {"total": 1, "kinds": {"hr_spike": 1}}}
    everything = review_inbox.inbox([], counts, area="all", kind="", view="open")
    assert [a["count"] for a in everything["areas"]] == [3, 2, 0, 1]
    assert everything["tools"] == [] and [v["key"] for v in everything["views"]] == ["open", "snoozed", "recent", "auto", "rules"]
    health = review_inbox.inbox([], counts, area="health", kind="", view="open")
    assert [t["post"] for t in health["tools"]] == ["/api/health/scan"]
    assert [v["key"] for v in health["views"]] == ["open", "snoozed", "recent"]


def test_recent_answers_are_merged_newest_first_with_where_to_undo():
    answers = {"finance": {"items": [{"kind": "category", "id": 4, "at": "2026-01-02T00:00:00Z", "can_undo": True}]},
               "health": {"items": [{"kind": "batch", "id": "ab12cd", "at": "2026-01-03T00:00:00Z", "count": 2, "can_undo": True}]}}
    body = review_inbox.recent(answers, 20)
    assert [e["undo_post"] for e in body["items"]] == ["/api/review-queue/bulk/ab12cd/undo",
                                                      "/api/review-queue/category-answers/4/undo"]
    assert body["items"][0]["undo_label"] == "Undo all" and not body["more"]
    assert review_inbox.recent(answers, 1)["more"]


def test_nothing_is_not_json():
    body = review_inbox.inbox([item(1, "txn_mismatch", ASKING, severity=float("nan"))], {}, area="all", kind="", view="open",
                              categories=CATEGORIES)
    json.dumps(body, allow_nan=False)
