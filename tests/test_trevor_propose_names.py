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


def test_context_is_attached_from_the_owners_data(client, tmp_path):
    import sqlite3
    c = sqlite3.connect(tmp_path / "t.db"); c.row_factory = sqlite3.Row
    c.executescript("""
      CREATE TABLE transactions (id TEXT, merchant TEXT, payee TEXT, description TEXT, category TEXT, sub_category TEXT,
                                 place_id INTEGER, amount REAL, is_internal INTEGER DEFAULT 0);
      CREATE TABLE places (id INTEGER, suburb TEXT, city TEXT, locality TEXT, country TEXT);
      CREATE TABLE transaction_aliases (friendly_name TEXT, created_at TEXT);
      INSERT INTO places VALUES (1, NULL, 'Warrensburg', NULL, 'United States');
      INSERT INTO transactions VALUES ('a','Py *Ashes Hotel',NULL,NULL,'Food & Dining','Bar / Pub',1,-4.0,0),
                                      ('b','Py *Ashes Hotel',NULL,NULL,'Food & Dining','Bar / Pub',1,-5.0,0);
      INSERT INTO transaction_aliases VALUES ('Jekyll & Hyde','2026-01-01');
    """)
    ctx = dashboard.merchant_context(c, "Py *Ashes Hotel")
    assert ctx["categories"][0] == {"category": "Food & Dining", "sub_category": "Bar / Pub", "n": 2}
    assert ctx["places"][0]["place"] == "Warrensburg" and ctx["amounts"] == {"min": -5.0, "max": -4.0}
    assert dashboard.owner_name_examples(c) == ["Jekyll & Hyde"]
    assert dashboard.merchant_context(sqlite3.connect(":memory:"), "x") == {}
