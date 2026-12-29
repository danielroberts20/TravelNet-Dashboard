import json
from datetime import datetime, timedelta, timezone

import data_health
import status_cards as sc

NOW = datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)


def ago(hours):
    return (NOW - timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")


def account(**over):
    return {"id": 1, "mode": "shadow", "last_sync_at": ago(1), "consent_renewal_due": ago(-24 * 90), **over}


def well(**over):
    """Everything arriving."""
    got = {
        "location": {"latest": {"timestamp": ago(0.1), "source": "overland"}, "points_today": {"total": 40},
                     "source_mix_7d": {"overland": 40}, "geocode_backlog": 0, "places": {"unnamed": 0}, "queue": {}},
        "health": {"latest": {"heart_rate": ago(1), "quantity": ago(2)}, "gaps": {"resolved": 2}, "queue": {}},
        "finance": {"accounts": [account()], "sources": [{"source": "revolut", "uploads": 1, "last_upload": ago(48)}],
                    "fx_latest": "2026-12-19", "queue": {}, "categoriser": {}},
        "status": {"last_upload": {k: ago(1) for k in ("location_overland", "location_shortcuts", "health",
                                                       "workouts", "transactions", "fx_rates")}},
        "backups": {"local": {"db": {"modified": ago(3)}, "fx": {}, "revolut": {}},
                    "stale_days_by_source": {"revolut": 35, "fx": 7}},
        "watchdog": {"data": {"streams": {}}},
    }
    got.update(over)
    return got


def page(**over):
    return data_health.page(now=NOW, **well(**over))


def rows(p):
    return {r["key"]: r for r in p["rows"]}


def test_all_arriving_is_one_quiet_verdict():
    p = page()
    assert [a["verdict"] for a in p["areas"]] == [{"status": "ok", "text": "All data is arriving"}] * 4
    assert {r["status"] for r in p["rows"]} == {"ok"} and p["waiting"] == []


def test_worst_first_then_quiet_longest_and_not_known_above_fine():
    late = well()["status"]
    late["last_upload"]["workouts"] = ago(72)
    p = page(location={**well()["location"], "latest": {"timestamp": ago(20)}}, status=late,
             health={**well()["health"], "gaps": {"open": 2}})
    keys = [r["key"] for r in p["rows"]]
    assert keys[:3] == ["gps", "workouts", "gaps"]          # problem, then checks: with an arrival time first
    assert p["areas"][0]["verdict"] == {"status": "bad", "text": "3 sources need a look"}
    assert p["areas"][3]["verdict"]["status"] == "ok"       # finance has nothing wrong
    assert rows(p)["gaps"]["status_label"] == "2 open"


def test_late_limits_are_the_ones_today_uses():
    status = well()["status"]
    status["last_upload"]["health"] = ago(49)
    p = page(status=status)
    assert rows(p)["health"]["problem"] == "No upload for over 48 hours"
    said = sc.attention(status=status, backups=well()["backups"], now=NOW)
    assert [i["text"] for i in said] == ["No recent upload: Health"]
    assert said[0]["link"] == "/system/backups"
    stale = {**well()["backups"], "local": {"health": {"stale": True}}}
    assert rows(page(backups=stale))["backups"]["problem"] == "Stale: health"


def test_the_watchdog_limit_flags_a_stream_too():
    dog = {"data": {"streams": {"location_overland": {"age_s": 9 * 3600, "limit_h": 8}}}}
    row = rows(page(watchdog=dog))["gps"]
    assert row["status"] == "warn" and row["problem"] == "The Watchdog has flagged it: nothing for over 8 hours"


def test_shadow_feeds_and_unnamed_places_are_not_faults():
    p = page(location={**well()["location"], "places": {"unnamed": 4}, "queue": {"total": 3}})
    assert rows(p)["bank"]["status"] == "ok" and rows(p)["places"]["status"] == "ok"
    assert p["areas"][0]["verdict"]["status"] == "ok"
    assert p["waiting"] == [{"key": "review-location", "area": "location", "text": "Location: 3 items to review",
                             "link": "/review?area=location"}]


def test_what_could_not_be_read_is_never_called_fine():
    p = data_health.page(now=NOW, unavailable=["status", "backups"], **well(status=None, backups=None))
    assert p["areas"][0]["verdict"] == {"status": "unknown", "text": "Not everything could be checked"}
    assert rows(p)["workouts"]["status"] == "unknown" and rows(p)["backups"]["status"] == "unknown"
    empty = data_health.page(now=NOW, location=None, health=None, finance=None, status=None, backups=None, watchdog=None)
    assert {r["status"] for r in empty["rows"]} == {"unknown"}


def test_the_list_carries_no_bank_details():
    bad = account(last_error="token abc123def456ghi789 for account 12345678 refused", institution="Bank",
                  uid="11111111-2222-3333-4444-555555555555")
    p = page(finance={**well()["finance"], "accounts": [bad]})
    assert rows(p)["bank"]["status"] == "bad"
    text = json.dumps(p)
    assert "abc123def456" not in text and "12345678" not in text and "11111111" not in text


def test_the_gps_detail_is_worded_here():
    d = data_health.location_detail({
        "gap_hours": 3.0, "gap_days": 14, "quality_days": 30, "gap_total_hours": 4.5, "geocode_backlog": 1,
        "gaps": [{"start": "2026-12-19T01:00:00Z", "hours": 4.5, "reason": "Unknown"}],
        "daily": [{"day": "2026-12-19", "overland": 1200, "shortcuts": 2}],
        "noise": {"total": 3, "by_reason": [{"tier": 1, "reason": "speed_spike", "n": 3}]},
        "unnamed_places": [{"id": 7, "near": None, "visit_count": 1, "total_time_mins": 130}],
    })
    assert d["gaps_summary"] == "1 gap, 4.5 h silent, 1 unexplained"
    assert d["gaps"][0]["length"] == "4h 30m" and d["gaps"][0]["tone"] == "orange"
    assert d["days"][0]["text"] == "19 Dec: 1,200 from Overland, 2 from Shortcuts"
    assert d["noise"] == [{"label": "Tier 1: speed spike", "value": "3"}]
    assert d["unnamed"] == [{"id": 7, "near": "Unknown area", "detail": "1 visit, 2h 10m"}]
