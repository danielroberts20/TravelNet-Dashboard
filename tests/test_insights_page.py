"""insights_page.py: Findings and Models, from the demo's schema."""
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import pytest

import insights
import insights_page

ROOT = Path(__file__).resolve().parents[1]
NOW = datetime(2026, 1, 15, 12, 0, tzinfo=timezone.utc)


def exists(conn, name):
    return conn.execute("SELECT 1 FROM sqlite_master WHERE name = ?", (name,)).fetchone() is not None


@pytest.fixture
def conn():
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.executescript((ROOT / "demo" / "schema.sql").read_text())
    yield db
    db.close()


def test_every_registered_model_is_a_finding_or_is_named_as_quiet(conn):
    body, failed = insights_page.findings(conn, exists, NOW)
    assert failed == [] and body["findings"] == []
    assert [q["key"] for q in body["quiet"]["models"]] == [x.key for x in insights.INSIGHTS]


def test_findings_are_newest_first_and_shadow_models_say_so(conn):
    conn.execute("INSERT INTO ml_model_status (model, mode, can_show, reason, last_run_at) "
                 "VALUES ('loc_transport', 'shadow', 1, 'Invented.', '2026-01-10T02:00:00Z')")
    conn.execute("INSERT INTO ml_labels (kind, ref_key, value, source, created_at) "
                 "VALUES ('ml_journey_mode', 'a', 'bus', 'review', '2026-01-09T00:00:00Z')")
    body, _ = insights_page.findings(conn, exists, NOW)
    [transport] = body["findings"]
    assert transport["mode"] == "shadow" and transport["mode_label"] == "Shadow"
    assert transport["page"] == {"text": "Location · Trips", "link": "/location/trips#loc_transport"}
    assert transport["model_link"] == "/insights/models?model=loc_transport"


def test_the_model_list_has_every_model_once_and_marks_what_is_not_built(conn):
    body, _ = insights_page.models(conn, exists, NOW)
    keys = [m["key"] for m in body["models"]]
    assert len(keys) == len(set(keys))
    assert {x.key for x in insights.INSIGHTS} <= set(keys)
    assert {key for key, _ in insights_page.LOCATION_MODELS} | {"categoriser"} <= set(keys)
    assert {key for key, *_ in insights_page.OTHER_MODELS} <= set(keys)
    built = [m["mode"] == "planned" for m in body["models"]]
    assert built == sorted(built)


def test_a_model_with_a_status_row_the_plan_does_not_name_is_still_listed(conn):
    conn.execute("INSERT INTO ml_model_status (model, mode, reason, last_error) VALUES ('loc_new', 'off', 'x', 'boom')")
    body, _ = insights_page.models(conn, exists, NOW)
    [new] = [m for m in body["models"] if m["key"] == "loc_new"]
    assert new["mode_label"] == "Off" and new["last_error"] == "boom"
    assert body["line"] == {"status": "bad", "text": "1 model failed on the last run", "link": "/insights/models"}
