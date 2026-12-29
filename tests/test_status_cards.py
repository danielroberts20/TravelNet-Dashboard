"""The rules behind the status cards (status_cards.py): when each one is ok, a warning or bad, and what it says."""
from datetime import datetime, timedelta, timezone

import status_cards as sc

NOW = datetime(2026, 12, 18, 12, 0, tzinfo=timezone.utc)


def ago(hours):
    return (NOW - timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")


def account(**over):
    return {"mode": "shadow", "sandbox": 0, "last_sync_at": ago(1), "last_error": None, "consent_renewal_due": None,
            **over}


def test_bank_api_errors_are_bad_and_stale_syncs_and_near_renewals_warn():
    def status(**over):
        return sc.bank_api([account(**over)], NOW)["status"]

    assert status() == "ok"
    assert status(mode="off") == "unknown"
    assert status(last_sync_at=ago(8)) == "warn"
    assert status(last_sync_at=ago(30)) == "bad"
    assert status(last_sync_at=None) == "warn"
    assert status(last_error="boom") == "bad"
    assert status(consent_renewal_due="2026-12-01T00:00:00Z") == "bad"
    soon = sc.bank_api([account(consent_renewal_due="2026-12-25T00:00:00Z")], NOW)
    assert soon["status"] == "warn" and soon["detail"] == "synced 1h ago · consent renews in 7d"
    mixed = sc.bank_api([account(mode="live"), account(mode="off"), account(sandbox=1)], NOW)
    assert mixed["headline"] == "1 live · 1 off"


def test_uploads_backups_and_fx_read_the_backups_answer():
    sources = [{"source": "revolut", "uploads": 2, "last_upload": ago(10)},
               {"source": "wise_usd", "uploads": 1, "last_upload": ago(900)}]
    fresh = {"local": {"revolut": {"stale": False}, "wise": {"stale": False}, "fx": {"stale": False},
                       "db": {"modified": "today"}}, "remote": {}}
    stale = {"local": {"revolut": {"stale": False}, "wise": {"stale": True}}}
    assert sc.manual_uploads(sources, fresh, NOW)["status"] == "ok"
    assert sc.manual_uploads(sources, stale, NOW)["detail"] == "wise_usd"
    assert sc.manual_uploads([], fresh, NOW)["status"] == "unknown"
    assert sc.manual_uploads(sources, None, NOW)["status"] == "unknown"
    assert sc.backups_card(None)["status"] == "unknown"
    assert sc.backups_card(fresh)["headline"] == "5 fresh"          # an empty remote entry still counts
    assert sc.backups_card(stale)["status"] == "bad"
    assert sc.backups_card({"local": {"db": {"stale": True}}})["status"] == "bad"
    assert sc.fx("2026-12-15", fresh)["status"] == "ok"
    assert sc.fx("2026-12-01", {"local": {"fx": {"stale": True}}})["status"] == "warn"
    assert sc.fx(None, fresh)["headline"] == "No rates"


def test_categoriser_and_queue():
    assert sc.categoriser({"reviewed": 5})["status"] == "ok"
    assert sc.categoriser({"uncategorised": 3})["headline"] == "3 uncategorised"
    assert sc.categoriser({"low_confidence": 2})["status"] == "warn"
    assert sc.review_queue({"total": 0, "kinds": {}}) == {"status": "ok", "headline": "Nothing to review", "detail": None}
    assert sc.review_queue({"total": 3, "kinds": {"unnamed_place": 1, "unique_amount": 2}})["detail"] == \
        "2 unique amount, 1 unnamed place"


def test_location_cards():
    assert sc.last_fix(None, NOW)["status"] == "unknown"
    fresh = sc.last_fix({"timestamp": ago(0.2), "source": "overland", "battery": 80.5}, NOW)
    assert (fresh["status"], fresh["headline"], fresh["detail"]) == ("ok", "12m ago", "overland · battery 81%")
    assert sc.last_fix({"timestamp": ago(5), "source": "overland"}, NOW)["status"] == "warn"
    assert sc.last_fix({"timestamp": ago(20), "source": "overland"}, NOW)["status"] == "bad"
    today = sc.fixes_today({"total": 3083}, {"shortcuts": 12, "overland": 20000, "none": 0}, NOW)
    assert today["headline"] == "3,083 today" and today["detail"] == "7 days: 20000 overland · 12 shortcuts"
    assert sc.fixes_today({"total": 0}, {}, NOW)["status"] == "warn"                   # noon UTC, nothing yet
    assert sc.fixes_today({"total": 0}, {}, NOW.replace(hour=2))["status"] == "unknown"
    assert [sc.geocode(n)["status"] for n in (0, 12, 500)] == ["ok", "warn", "bad"]
    assert sc.unnamed_places({"unnamed": 0, "known": 148})["headline"] == "All named"
    assert sc.unnamed_places({"unnamed": 2})["status"] == "warn"
    assert sc.where(None, None, None)["status"] == "unknown"
    here = sc.where({"country": "Iceland", "days": 96}, {"to_tz": "Atlantic/Reykjavik"}, {"current": {"label": "Hostel"}})
    assert here["detail"] == "at Hostel · day 97 · Atlantic/Reykjavik"


def test_health_cards():
    assert sc.health_sync(None, NOW)["status"] == "unknown"
    fresh = sc.health_sync({"heart_rate": ago(0.5), "quantity": ago(3), "sleep": ago(0.1)}, NOW)
    assert (fresh["status"], fresh["detail"]) == ("ok", "heart rate")
    assert sc.health_sync({"heart_rate": ago(10), "quantity": ago(8)}, NOW)["detail"] == "measurements"
    assert sc.health_sync({"quantity": ago(30)}, NOW)["status"] == "bad"
    assert sc.sleep(None)["status"] == "unknown"
    night = sc.sleep({"hours": 7.5, "stages": {"Core": 4, "Deep": 1.5, "REM": 2}})
    assert (night["status"], night["headline"], night["detail"]) == ("ok", "7h 30m", "deep 1h 30m · rem 2h · core 4h")
    assert [sc.sleep({"hours": h})["status"] for h in (5, 3)] == ["warn", "bad"]
    partial = sc.sleep({"hours": 1.5, "issue": "watch_died"})
    assert (partial["status"], partial["headline"]) == ("unknown", "Watch died")
    assert sc.data_gaps({"resolved": 4, "unrecoverable": 2})["detail"] == "4 resolved · 2 lost"
    assert sc.data_gaps({"open": 1, "confirmed": 1})["headline"] == "2 open"
    assert sc.data_gaps({"open": 1, "critical_open": 1})["status"] == "bad"
    assert sc.workouts({"week_count": 0, "last": None}, NOW)["status"] == "unknown"
    done = sc.workouts({"week_count": 3, "week_minutes": 95.0, "last": {"start_ts": ago(5)}}, NOW)
    assert done["detail"] == "95 min · last 5h ago"
    assert sc.mood({"last": None}, NOW)["status"] == "unknown"

    def mood(hours, avg=None):
        return sc.mood({"last": {"start_ts": ago(hours), "classification": "slightly_pleasant"}, "avg_14d": avg}, NOW)

    assert mood(5, 0.2)["headline"] == "Slightly pleasant"
    assert mood(5, 0.2)["detail"] == "5h ago · 14-day average +0.2"
    assert mood(5, 1.0)["detail"].endswith("average +1")
    assert [mood(h)["status"] for h in (60, 120)] == ["warn", "bad"]


def test_attention_is_empty_when_all_is_well_or_nothing_is_known():
    assert sc.attention(now=NOW) == []
    assert sc.attention(counts={"finance": {"total": 0}}, watchdog={"checks": {"api": {"ok": True}}},
                        status={"pending_digest_records": 0, "last_upload": {"health": ago(3)}},
                        backups={"local": {"db": {"stale": False}}, "remote": {"stale": False}},
                        logs=[{"level": "INFO", "ts": ago(1)}], now=NOW) == []


def test_attention_lists_what_is_wrong_worst_first():
    items = sc.attention(
        counts={"finance": {"total": 2}, "location": {"total": 1}},
        watchdog={"checks": {"shelly": {"ok": False}, "api": {"ok": False}, "internet": {"ok": True}}},
        status={"pending_digest_records": 1, "last_upload": {"health": ago(3), "location_overland": ago(100)}},
        backups={"local": {"db": {"stale": True}, "wise": {"error": "x"}}, "remote": {"stale": False}},
        logs=[{"level": "ERROR", "ts": ago(2)}, {"levelname": "CRITICAL", "ts": ago(30)},
              {"level": "ERROR", "ts": ago(5)}, {"level": "WARNING", "ts": ago(1)}],
        now=NOW)
    assert [i["key"] for i in items] == ["watchdog", "backups", "uploads", "errors", "digest",
                                         "review-finance", "review-location"]
    assert [i["severity"] for i in items] == ["bad", "bad", "warn", "warn", "warn", "warn", "warn"]
    assert items[0]["text"] == "Watchdog: 2 checks failing (api, shelly)" and items[0]["link"] == "/system/status"
    assert items[1]["text"] == "Stale backups: database, Wise"
    assert items[2]["text"] == "No recent upload: Location (Overland)"
    assert items[3]["text"] == "2 errors in the logs in the last day"
    assert items[4]["text"] == "1 undigested warning"
    assert items[5]["text"] == "Finance: 2 items to review" and items[5]["link"] == "/review?area=finance"


def test_transactions_use_the_monthly_export_limit_and_a_missing_upload_counts():
    backups = {"stale_days_by_source": {"revolut": 35, "wise": 35, "commbank": 35}}

    def keys(last):
        return [i["key"] for i in sc.attention(status={"last_upload": last}, backups=backups, now=NOW)]

    assert keys({"transactions": ago(10 * 24)}) == []
    assert keys({"transactions": ago(40 * 24)}) == ["uploads"]
    assert keys({"workouts": None}) == ["uploads"]


def test_domain_cards_take_their_worst_line():
    assert [(c["key"], c["status"], c["lines"]) for c in sc.domain_cards(None, None, None, None, NOW)] == \
        [("finance", "unknown", []), ("location", "unknown", []), ("health", "unknown", [])]
    health = {"today": {"sleep": {"hours": 7}}, "gaps": {"open": 1, "critical_open": 1}}
    finance, _, card = sc.domain_cards(None, None, health, None, NOW)
    assert card["status"] == "bad" and card["link"] == "/health"
    assert [line["label"] for line in card["lines"]] == ["Last data", "Sleep last night", "Data gaps", "Review"]


def test_the_location_line_is_quiet_when_all_is_well():
    s = {"latest": {"timestamp": ago(0), "source": "overland"}, "points_today": {"total": 12}, "geocode_backlog": 0}
    line = sc.location_line(s, NOW)
    assert (line["status"], line["link"]) == ("ok", None) and "12 today" in line["text"]


def test_the_location_line_names_the_worst_problem_and_counts_the_rest():
    s = {"latest": {"timestamp": ago(30), "source": "overland"}, "points_today": {"total": 0}, "geocode_backlog": 3}
    line = sc.location_line(s, NOW)
    assert line["status"] == "bad" and line["link"] == "/location/quality"
    assert line["text"] == "No location since 1d ago, and 1 more"


def test_a_place_type_says_whether_you_confirmed_it():
    guess = sc.place_type({"id": 1, "family": "food", "confidence": 0.724, "source": "model"})
    assert guess == {"place_id": 1, "label": "Food and drink", "sure": "Guess, 72% sure", "confirmed": False}
    assert sc.place_type({"id": 2, "family": "work", "confidence": 1, "source": "label"})["sure"] == "Confirmed by you"
