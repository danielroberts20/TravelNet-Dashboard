"""insights.py: every registered model's sentence and facts, and the page sections that send them."""
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import pytest

import insights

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


def test_every_model_has_a_key_of_its_own_and_a_picture():
    keys = [x.key for x in insights.INSIGHTS]
    assert len(keys) == len(set(keys))
    keys = [x.key for x in insights.INSIGHTS if x.section.startswith("location/")]   # the pages that draw cards
    pictures = (ROOT / "src" / "insights" / "pictures.js").read_text()
    assert [k for k in keys if f"{k}:" not in pictures] == []


def test_an_empty_database_still_gives_every_card(conn):
    for name, count in (("location/patterns", 2), ("location/trips", 6), ("location/places", 1)):
        found, failed = insights.section(name, conn, exists, NOW)
        assert len(found) == count and failed == []
        assert all(x["sentence"] and x["review"] is None for x in found)
    [rule] = [x for x in insights.section("location/trips", conn, exists, NOW)[0] if x["key"] == "loc_phase_rule"]
    assert rule["how"]["mode"] == "rule" and rule["sentence"] == "Nothing marked yet."


def test_a_shadow_model_says_so_with_its_score_and_last_run(conn):
    conn.execute("INSERT INTO ml_model_status (model, mode, can_show, reason, metric, model_score, simple_score, "
                 "last_run_at) VALUES ('loc_transport', 'shadow', 1, 'Invented.', 'mode_f1', 0.41939, 0.3776, "
                 "'2026-01-15T02:00:00Z')")
    conn.execute("INSERT INTO ml_labels (kind, ref_key, value, source, created_at) VALUES ('ml_journey_mode', 'a', 'bus', 'review', '2026-01-14T00:00:00Z')")
    found, _ = insights.section("location/trips", conn, exists, NOW)
    [transport] = [x for x in found if x["key"] == "loc_transport"]
    assert transport["sentence"] == "You have answered 1 journey."
    assert transport["how"] == {
        "mode": "shadow", "score": "0.419 against 0.378 for the simple method (F1 score, higher is better)",
        "data_needed": "Invented.", "last_run_at": "2026-01-15T02:00:00Z", "last_error": None}
    assert transport["review"]["link"] == "/review?area=location"
    assert "status" not in transport["data"]


def test_one_model_that_cannot_be_read_leaves_the_rest(conn):
    conn.execute("DROP TABLE ml_labels")
    conn.execute("CREATE TABLE ml_labels (unrelated TEXT)")
    conn.execute("CREATE TABLE IF NOT EXISTS ml_runs (model TEXT)")
    found, failed = insights.section("location/trips", conn, exists, NOW)
    assert "loc_transport" in failed and len(found) == 6
    [broken] = [x for x in found if x["key"] == "loc_transport"]
    assert broken["data"] is None and broken["sentence"] == insights.UNREADABLE


@pytest.mark.parametrize("build, data, said", [
    (insights.novelty_sentence, {"latest": {"date": "2026-01-14", "new": 0.27, "occasional": 0.1, "routine": 0.63}},
     "Wed 14 Jan: 27% new ground, 10% occasional and 63% routine."),
    (insights.routine_sentence, {"days": [{"date": "2026-01-14", "rank": 0.8, "answer": None}]},
     "Wed 14 Jan was more surprising than 80% of days like it."),
    (insights.phases_sentence, {"runs": [{"phase": "settled", "country": "Iceland", "open": True, "days": 3,
                                          "first": "2026-01-12", "last": "2026-01-14", "name": None}]},
     "Settled in Iceland since Mon 12 Jan, 3 days so far."),
    (insights.place_types_sentence, {"places": [{}], "weeks": [{"start": "2025-12-29",
                                                               "hours": {"sleep": 50, "work": 12.5, "food": 3}}]},
     "In the week of Mon 29 Dec 2025, apart from sleep and unknown places, the most time at stops went on work (12.5 h)."),
    (insights.settling_sentence, {"moves": [{"date": "2026-01-12", "day": 2}], "measures": [
        {"measure": "steps", "moves": [{"date": "2026-01-12", "tau_days": 4.0}]}]},
     "You arrived on Mon 12 Jan, 2 days ago. Steps was 90% back to usual in about 9 days."),
    (insights.embeddings_sentence, {"days": [{"date": "2026-01-14", "group": 1, "sure": 0.85}]},
     "Wed 14 Jan sits in group 2 (85% sure)."),
])
def test_sentences(build, data, said):
    assert build(json.loads(json.dumps(data)), NOW) == said
