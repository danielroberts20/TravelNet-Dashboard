"""The contract of /api/v1 (its rules are in api_v1.py).

Each route is asked with fixed, invented inputs and its answer must equal the saved example in tests/contract/v1/, which
an app's tests can read too. So a change of shape or wording cannot slip through. Fields may be added: regenerate with

    UPDATE_CONTRACT=1 python -m pytest tests/test_api_v1.py

and check the diff of the examples only ADDS lines. Renaming, removing or retyping a field needs /api/v2.
"""
import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import pytest

import app as dashboard
import api_v1
import finance_hub
import health_hub
import location_hub
import location_ml
import watchdog_page
from conftest import signed_in

CONTRACT = Path(__file__).parent / "contract" / "v1"
ROUTES = ("overview_cards", "finance_cards", "location_cards", "health_cards", "location_now", "location_places", "location_trips",
          "location_patterns", "insights_findings", "insights_connections", "insights_models", "review", "review_groups",
          "review_recent", "review_rules", "review_auto", "review_items_1_history", "today", "today_brief",
          "finance_spending", "finance_transactions", "finance_merchants", "finance_sources", "health_today",
          "health_trends", "health_body", "health_gaps", "health_recover", "health_sources", "system_watchdog",
          "system_watchdog_log", "system_status", "system_pi", "system_compute", "system_jobs", "system_jobs_runs_r1",
          "system_digest",
          "journal_days", "journal_days_2026-01-10", "journal_entries")
SAVED = Path(os.environ["DASHBOARD_STATE_DIR"]) / "watchdog.json"
STATUSES = {"ok", "warn", "bad", "unknown"}
NOW = datetime(2026, 1, 15, 12, 0, tzinfo=timezone.utc)

FINANCE = {
    "accounts": [
        {"id": "a1", "institution": "Invented Bank", "name": "Everyday", "currency": "GBP", "account_type": "current",
         "shadow_rows": 4, "shadow_last_txn": "2026-01-14T10:00:00Z",
         "mode": "live", "sandbox": 0, "last_sync_at": "2026-01-15T11:00:00Z", "last_error": None,
         "consent_renewal_due": "2026-01-25T00:00:00Z"},
        {"id": "a2", "provider": "invented", "currency": "AUD", "mode": "shadow", "sandbox": 0, "last_sync_at": "2026-01-15T09:00:00Z", "last_error": None,
         "consent_renewal_due": None},
    ],
    "sources": [{"source": "revolut", "rows": 3, "last_txn": "2026-01-15T09:00:00Z", "uploads": 2, "last_upload": "2026-01-10T00:00:00Z"},
                {"source": "wise_usd", "uploads": 1, "last_upload": "2026-01-01T00:00:00Z"}],
    "fx_latest": "2026-01-14",
    "spend_days": 30, "window": {"spent": 52.5, "received": 120.0, "paid_back": 12.0},
    "overall": {"spent": 900.0, "paid_back": 150.0, "first": "2025-12-01T09:00:00Z"},
    "totals": {"n": 3, "first": "2025-12-01T09:00:00Z", "last": "2026-01-15T09:00:00Z"},
    "daily_spend": [{"day": "2026-01-12", "gbp": 40.0}, {"day": "2026-01-15", "gbp": 12.5}],
    "spend_by_category": [{"category": "Food", "gbp": 40.0, "n": 1}, {"category": "Uncategorised", "gbp": 12.5, "n": 1}],
    "top_merchants": [{"name": "Invented Bakery", "gbp": 52.5, "n": 2}], "names": {"named": 1, "rules": 1},
    "categoriser": {"uncategorised": 3, "low_confidence": 1, "reviewed": 20},
    "queue": {"total": 2, "kinds": {"unique_amount": 1, "txn_mismatch": 1}},
}
LOCATION = {
    "latest": {"timestamp": "2026-01-15T11:55:00Z", "source": "overland", "battery": 76},
    "points_today": {"total": 1234},
    "source_mix_7d": {"shortcuts": 12, "overland": 9000},
    "country": {"country": "Iceland", "days": 3},
    "timezone": {"to_tz": "Atlantic/Reykjavik"},
    "places": {"current": {"label": "Harbour Hostel", "arrived_at": "2026-01-15T09:30:00Z"}, "unnamed": 2, "known": 40,
               "visited_30d": 6},
    "distance_km": {"today": 3.2, "week": 41.5, "days": 7},
    "geocode_backlog": 5,
    "queue": {"total": 0, "kinds": {}},
}
HEALTH = {
    "latest": {"heart_rate": "2026-01-15T11:30:00Z", "quantity": "2026-01-15T10:00:00Z"},
    "today": {"sleep": {"hours": 5.5, "stages": {"Core": 3.0, "Deep": 1.0, "REM": 1.5}}},
    "gaps": {"open": 1, "confirmed": 0, "critical_open": 0, "resolved": 4, "unrecoverable": 1},
    "workouts": {"week_count": 2, "week_minutes": 90, "last": {"start_ts": "2026-01-14T08:00:00Z"}},
    "mood": {"last": {"start_ts": "2026-01-14T20:00:00Z", "classification": "slightly_pleasant"}, "avg_14d": 0.25},
    "queue": {"total": 0, "kinds": {}},
}
# The Health pages read more of the summary than the cards do.
HEALTH_PAGE = {
    **HEALTH, "timezone": "Atlantic/Reykjavik",
    "today": {"steps": 2400, "steps_avg_7d": 6100, "heart_rate": {"lo": 52, "avg": 68.0, "hi": 110, "n": 4},
              "resting_hr": {"value": 58.4, "timestamp": "2026-01-14T06:00:00Z"},
              "sleep": {"hours": 5.5, "stages": {"Core": 3.0, "Deep": 1.0, "REM": 1.5},
                        "started": "2026-01-15T00:00:00Z", "ended": "2026-01-15T06:00:00Z"}},
    "workouts": {"week_count": 2, "week_minutes": 90,
                 "last": {"name": "Invented walk", "start_ts": "2026-01-14T08:00:00Z", "duration_s": 2400}},
}
BACKUPS = {"local": {"db": {"modified": "2026-01-15 03:00 UTC", "stale": False}, "revolut": {"stale": False},
                     "wise": {"stale": True}, "fx": {"stale": False}},
           "remote": {"stale": False}, "stale_days_by_source": {"revolut": 35, "wise": 35, "commbank": 35, "fx": 4}}
TRAVELNET = {
    "/metadata/backups": BACKUPS,
    "/metadata/status": {"last_upload": {"health": "2026-01-15T10:00:00Z", "location_overland": "2026-01-10T00:00:00Z",
                                         "transactions": "2026-01-01T00:00:00Z", "fx_rates": "2026-01-14",
                                         "workouts": None},
                         "pending_digest_records": 2},
    "/upload/review-queue/counts": {"finance": {"total": 2}, "location": {"total": 0}, "health": {"total": 1}},
}
WATCHDOG = {"checks": {"internet": {"ok": True}, "api": {"ok": False}}}
# What the Watchdog page reads. The addresses, paths and logins in it must never reach an answer.
_T = NOW.timestamp()
_OUTAGE = {"start": _T - 7200, "duration_s": 600, "end": _T - 6600, "signals": ["api"], "host": ["overloaded"], "max_failures": 9,
           "clock_suspect": False, "actions": [{"at": _T - 6900, "action": "restart-docker"}]}
WATCHDOG_PAGE = {
    "last_check_at": "2026-01-15T11:59:20Z", "action_mode": "live", "maintenance_mode": False, "maintenance_until": None,
    "checks": {"internet": {"ok": True, "detail": "ok"}, "lan": {"ok": True, "detail": "192.0.2.1 reachable"},
               "tailscale": {"ok": True, "detail": "ok"}, "api": {"ok": False, "detail": "refused by http://192.0.2.7:8000/health"},
               "shelly": {"ok": True}, "cloudflare": {"ok": True}, "prefect": {"ok": None}, "ssh_tailscale": {"ok": True},
               "ssh_lan": {"ok": True}},
    "certs": [{"name": "api.example.invalid", "path": "/home/invented/certs/api.pem", "days_remaining": 9, "status": "warn",
               "expiry_date": "2026-01-24"}],
    "host": {"known": True, "polled_at": _T - 60, "storage_trouble": False, "overloaded": False, "alert_keys": ["temp_high"],
             "crashed_checks": [], "metrics": {"cpus": 4, "load1": 1.0, "mem_pct": 41.2, "swap_pct": 35}},
    "data": {"known": True, "streams": {"health": {"age_s": 7200, "limit_h": 36}, "workouts": {"age_s": 1300000, "limit_h": 336},
                                        "transactions": {"age_s": None, "limit_h": 504}}},
    "incidents": {"open": {"start": _T - 180, "signals": ["api"], "actions": [], "max_failures": 3, "host": []}, "recent": [_OUTAGE]},
    "xcheck": {"available": True, "seen": [], "disagreements": []},
    "coordinator": {"mode": "live", "in_flight": None, "settling": None,
                    "recent": [{"actor": "ladder", "action": "restart-docker", "target": "", "ok": True, "ago_s": 6900}]},
    "container_recovery": {"mode": "shadow", "tracking": {"invented": {"down_for_s": 120}}, "restarts": {"invented": 1}},
    "approvals": {"mode": "live", "pending": [{"action": "power_cycle", "target": "", "status": "pending", "expires_in_s": 900}]},
    "last_action": {"name": "wake-pc", "started_at": _T - 86400, "success": True, "running": False},
}
WATCHDOG_PARTS = {
    "/history": {"now": _T, "events": [
        *({"t": _T - 400 * 3600, "s": key, "ok": True} for key in ("internet", "lan", "tailscale", "api", "shelly")),
        {"t": _T - 7200, "s": "api", "ok": False}, {"t": _T - 6600, "s": "api", "ok": True}, {"t": _T - 180, "s": "api", "ok": False}],
        "series": {"t": [_T - 7200, _T - 3600, _T], "load_pct": [10.4, None, 25.0], "mem_pct": [40.0, 41.0, 41.2]}},
    "/incidents": {"incidents": [_OUTAGE]},
    "/self": {"uptime_s": 90000, "process_uptime_s": 3600, "mem_pct": 20.0, "temp_c": 48.6, "disk": {"used_pct": 30.2},
              "ntp_synced": True, "version": "invented", "throttled": {"undervoltage_now": False, "undervoltage_occurred": True}},
    "/actions/log": {"entries": [
        {"t": _T - 100, "ip": "192.0.2.9", "via": "token", "event": "maintenance", "status": "on"},
        {"t": _T - 200, "ip": "192.0.2.9", "via": "token", "event": "maintenance", "status": "on"},
        {"t": _T - 86400, "ip": "192.0.2.8", "via": "tailscale:owner@example.invalid", "event": "action", "name": "wake-pc", "status": "started"}]},
    "/settings": {"settings": {"ACTION_MODE": "live", "RECOVERY_COOLDOWN_SECONDS": 300, "DATA_STALE_HOURS": {"health": 36},
                               "XCHECK_CONTAINERS": ["invented"]}},
    "/logs/watchdog": {"file": "/home/invented/watchdog.log", "lines": [
        "2026-01-15 11:58:00,100 | INFO | internet=True(ok) api=True(status 200) until 12:30:00",
        "2026-01-15 11:59:20,100 | WARNING | Refused (peer 192.0.2.9) reading /home/invented/watchdog/.env",
        "Traceback (most recent call last):"]},
}
SERVER = {"disks": {"SSD": 41.0, "HDD": 91.4}, "smart": {"ssd": {"health": "PASSED"}}, "temps": {"cpu": 52.0}}
TRAVELNET["/metadata/health-gaps"] = [
    {"id": 1, "status": "open", "critical": 1, "metrics": ["Heart Rate Variability", "heart_rate"],
     "window_start": "2026-01-13T02:00:00Z", "window_end": "2026-01-13T08:00:00Z", "exported_at": None, "pull_attempts": 1,
     "export_range": ["2026-01-13T00:00:00Z", "2026-01-13T10:00:00Z"]},
    {"id": 2, "status": "resolved", "critical": 0, "metrics": ["Step Count"], "window_start": "2026-01-10T02:00:00Z",
     "window_end": None, "exported_at": "2026-01-11T00:00:00Z", "pull_attempts": 0, "export_range": None}]
TRAVELNET["/metadata/openai-budget"] = {"configured": True, "low": True, "remaining": 1.5}
TREVOR = {
    "/insights/brief/latest": {"paused": False, "insight": {"subject": "2026-01-14", "created_at": "2026-01-15T07:00:00Z",
        "brief": {"headline": "An invented quiet day.", "highlight": "A long walk.", "items": [
            {"text": "Slept 5h 30m.", "fact": "sleep_hours"}, {"text": "One item needs you.", "fact": "needs_you"}]}}},
    "/insights/explain/recent": {"items": [{"id": 4, "subject": "weekly:2026-01-11", "created_at": "2026-01-14T06:00:00Z", "explanation": {
        "summary": "The invented job failed. It will run again tonight.", "reasons": [{"text": "A timeout."}]}}]},
}


_PHOTO = {"id": 1, "taken_at": "2026-01-10T18:30:00Z", "latitude": 64.14, "longitude": -21.94, "has_file": 1, "hidden": 0,
          "comment": "Invented comment", "comment_trevor": 1, "description": "An invented harbour.",
          "description_status": "ok", "description_keywords": ["harbour"], "description_version": "v1",
          "redescribe_queued": False}
_DAY = {"date": "2026-01-10", "timezone": "Atlantic/Reykjavik", "city": "Reykjavik", "country": "Iceland", "steps": 6200,
        "distance_km": 4.25, "temp_max_c": 2.6, "weathercode": 3, "sleep_hours": 7.25, "was_in_transit": 0,
        "avg_valence": 0.4, "photo_count": 1, "transaction_count": 1}
_SPEND = [{"currency": "AUD", "local": 80.0, "gbp": 40.0, "count": 1}]
TRAVELNET.update({
    "/upload/journal/days?mode=gaps": {"mode": "gaps", "count": 2, "days": [
        {**_DAY, "counted": False, "locked": False, "spend": _SPEND, "photos": [1], "photos_total": 1, "entries": [
            {"id": "e1", "provenance": "retro", "source": "retro", "lag_days": 5, "covers_start": "2026-01-10",
             "covers_end": "2026-01-10", "snippet": "An invented line."}]},
        {"date": "2025-12-31", "counted": False, "locked": True, "spend": [], "photos": [], "photos_total": 0,
         "entries": []}]},
    "/upload/journal/days/2026-01-10": {
        "date": "2026-01-10", "summary": _DAY, "locked": False, "spend": _SPEND,
        "track": [[-21.94, 64.14], [-21.93, 64.15]],
        "visits": [{"arrived_at": "2026-01-10T09:00:00Z", "departed_at": "2026-01-10T10:30:00Z", "duration_mins": 90,
                    "label": "Invented Cafe", "latitude": 64.14, "longitude": -21.94, "city": "Reykjavik",
                    "locality": None}],
        "transactions": [{"timestamp": "2026-01-10T09:10:00Z", "merchant": "Invented Cafe", "description": None,
                          "amount": -80.0, "currency": "AUD", "amount_gbp": -40.0, "category": "Food"}],
        "photos": [_PHOTO, {**_PHOTO, "id": 2, "has_file": 0, "comment": None, "description": None,
                            "description_status": None}],
        "flights": [{"origin_city": "Here", "destination_city": "There", "origin_iata": "AAA", "destination_iata": "BBB",
                     "departed_at": "2026-01-10T05:00:00Z", "arrived_at": "2026-01-10T08:00:00Z"}],
        "entries": [{"id": "e1", "provenance": "retro", "lag_days": 5, "local_date": "2026-01-15",
                     "covers_start": "2026-01-10", "covers_end": "2026-01-10", "text": "An invented line."}]},
    "/upload/journal/entries?limit=25&offset=0": {"total": 1, "entries": [
        {"id": "e1", "local_date": "2026-01-15", "covers_start": "2026-01-08", "covers_end": "2026-01-10",
         "provenance": "retro", "source": "retro", "lag_days": 5, "text": "An invented entry. " * 20, "rating": 7,
         "energy": None, "tags": "invented", "mood_self": 4, "trevor_visible": 0, "locked": True}]},
})


def _card(item_id, domain, kind, **extra):
    return {"id": item_id, "domain": domain, "kind": kind, "title": f"Invented card {item_id}", "status": "open",
            "severity": None, "created_at": "2026-01-14T09:00:00Z", "snoozed_until": None, "deferred_at": None,
            "payload": {}, "explanation": None, **extra}


_MISMATCH = _card(1, "finance", "txn_mismatch", severity=12.5, payload={"manual": {"amount": -12.5, "currency": "GBP",
                  "timestamp": "2026-01-13T10:00:00Z", "description": "Invented Bakery"}}, explanation={
    "headline": "The amounts differ.", "reason": "Same day, another amount.", "hash": "abc",
    "cause": {"text": "A rounded figure."},
    "evidence": {"rows": [{"field": "Amount", "api": -12.0, "manual": -12.5, "differs": True}],
                 "diff": {"amount": -0.5, "percent": -4.0, "days": 0}, "more": {"api": {"bank_code": "CARD"}, "manual": {}}},
    "context": {}, "suggestion": {"action": "accept_api", "confidence": "high", "reason": "The bank is right.", "params": {}},
    "actions": [{"id": "accept_api", "label": "Accept the API version", "needs": [], "consequence": "Closes it."},
                {"id": "edit", "label": "Edit the ledger row", "needs": ["amount"], "defaults": {"amount": -12.0},
                 "consequence": "Changes the row."},
                {"id": "dismiss", "label": "Dismiss with a reason", "needs": ["reason"], "consequence": "Closes it."},
                {"id": "snooze", "label": "Snooze", "needs": ["until"], "defaults": {"until": "next_upload"},
                 "consequence": "Hides it."}]})
_SPIKE = _card(2, "health", "hr_spike", payload={"timestamp": "2026-01-14T08:00:00Z", "min_bpm": 60, "avg_bpm": 100,
                                                 "max_bpm": 230, "source": "Invented Watch"})


def _queue(domain, items):
    return {f"/upload/review-queue?domain={domain}&status=open&limit=200&order=severity&snoozed=hide": {"items": items}}


REVIEW = {
    **_queue("finance", [_MISMATCH]), **_queue("location", []), **_queue("health", [_SPIKE]),
    "/upload/review-queue/groups?domain=finance": {"singles": 1, "groups": [{
        "key": "amount_mismatch|demo", "count": 2, "type": "amount_mismatch", "account": "Invented account", "severity": 25.0,
        "cause": "A rounded figure.", "item_ids": [3, 4], "examples": [{"id": 3, "headline": "The amounts differ."}],
        "suggestion": {"action": "accept_api", "confidence": "high", "reason": "The bank is right.", "params": {}}}]},
    "/upload/review-queue/recent?domain=finance&limit=20": {"more": False, "items": [{
        "kind": "action", "id": 5, "at": "2026-01-14T10:00:00Z", "title": "The amounts differ.", "what": "Snoozed",
        "count": 1, "rule": None, "can_undo": True, "note": None}]},
    "/upload/review-queue/recent?domain=location&limit=20": {"more": False, "items": []},
    "/upload/review-queue/recent?domain=health&limit=20": {"more": False, "items": []},
    "/upload/review-queue/rules": {"rules": [{"id": 1, "name": "Invented rule", "description": "Dismisses rounded figures.",
        "condition": {"max_severity": 50.0}, "enabled": True, "hits": 2, "last_hit_at": "2026-01-10T05:00:00Z"}]},
    "/upload/review-queue/auto-handled?days=7": {"items": [{"action_id": 7, "item_id": 9, "action": "dismiss",
        "source": "rule", "rule_name": "Invented rule", "handled_at": "2026-01-12T05:00:00Z", "undone": False,
        "undoable": True, "headline": "The amounts differ.", "severity": 1.0}]},
    "/upload/review-queue/1": {"item": _MISMATCH, "history": [
        {"id": 3, "created_at": "2026-01-14T10:00:00Z", "actor": "owner", "action": "snooze", "note": None, "undone_at": None}]},
}
TRAVELNET.update(REVIEW)


def _health_rows(db):
    """Six invented days with one night flagged and one day missing."""
    db.execute("CREATE TABLE health_quantity (timestamp TEXT, metric TEXT, value REAL, unit TEXT, source TEXT)")
    db.execute("CREATE TABLE health_heart_rate (timestamp TEXT, min_bpm REAL, avg_bpm REAL, max_bpm REAL, source TEXT)")
    db.execute("CREATE TABLE health_sleep (start_ts TEXT, end_ts TEXT, stage TEXT, duration_hr REAL, source TEXT)")
    db.execute("CREATE TABLE workouts (id TEXT, name TEXT, start_ts TEXT, duration_s INTEGER, is_indoor INTEGER, "
               "distance_m REAL, active_energy_kcal REAL, hr_avg REAL, hr_max REAL)")
    db.execute("CREATE TABLE state_of_mind (id TEXT, kind TEXT, start_ts TEXT, valence REAL, classification TEXT)")
    db.execute("CREATE TABLE mood_labels (som_id TEXT, label TEXT)")
    db.execute("CREATE VIEW sleep_night_labels AS SELECT '2026-01-12' AS night, 'watch_died' AS issue")
    for i, day in enumerate((9, 10, 12, 13, 14, 15)):
        stamp = f"2026-01-{day:02d}"
        db.execute("INSERT INTO health_quantity VALUES (?, 'Step Count', ?, 'count', 'Invented Watch')",
                   (f"{stamp}T11:00:00Z", 5000 + 500 * i))
        db.execute("INSERT INTO health_quantity VALUES (?, 'Apple Exercise Time', ?, 'min', 'Invented Watch')",
                   (f"{stamp}T11:00:00Z", 20 + i))
        db.execute("INSERT INTO health_quantity VALUES (?, 'Resting Heart Rate', ?, 'bpm', 'Invented Watch')",
                   (f"{stamp}T07:00:00Z", 57 + i % 2))
        db.execute("INSERT INTO health_heart_rate VALUES (?, 50, ?, 120, 'Invented Watch')", (f"{stamp}T11:30:00Z", 70 + i))
        for stage, hours in (("Deep", 1.0), ("REM", 1.5), ("Core", 4.0 + 0.25 * i)):
            db.execute("INSERT INTO health_sleep VALUES (?, ?, ?, ?, 'Invented Watch')",
                       (f"{stamp}T00:00:00Z", f"{stamp}T07:00:00Z", stage, hours))
    db.execute("INSERT INTO workouts VALUES ('w1', 'Invented walk', '2026-01-14T08:00:00Z', 2400, 0, 3200, 200, 101.4, 130)")
    db.executemany("INSERT INTO state_of_mind VALUES (?, 'daily_mood', ?, ?, ?)",
                   [("m1", "2026-01-13T20:00:00Z", 0.1, "neutral"), ("m2", "2026-01-14T20:00:00Z", 0.4, "slightly_pleasant")])
    db.execute("INSERT INTO mood_labels VALUES ('m2', 'Calm')")


TRAVELNET.update({
    "/compute/lease": {"woken_at": "2026-01-15T10:00:00Z", "lease_until": "2026-01-15T16:00:00Z",
                       "lease_reason": "invented training", "shutdown_requested_at": None, "lease_max_hours": 168.0},
    "/compute/pc-status": {"active": True, "polling": True, "changed_at": "2026-01-15T10:01:00Z"},
})


def _ran(run_id, state, at):
    return {"flow_run_id": run_id, "state_type": state, "start_time_iso": at, "duration_human": "9s"}


def _job(job_id, name, cron, label, daily=False, auto=None, manual=None, paused=False):
    schedule = {"cron": cron, "label": label, "timezone": "UTC", "is_daily": daily,
                "next_run_epoch": NOW.timestamp() + 7500} if cron else None
    return {"id": job_id, "name": name, "description": "An invented job.", "paused": paused, "schedule": schedule,
            "last_auto_run": auto, "last_manual_run": manual}


JOBS = [_job("d1", "Invented ping", "*/5 * * * *", "Every 5 minutes", auto=_ran("r1", "COMPLETED", "2026-01-15T11:55:00Z")),
        _job("d2", "Invented backup", "0 3 * * *", "Daily at 03:00", daily=True,
             auto=_ran("r2", "FAILED", "2026-01-15T03:00:00Z")),
        _job("d3", "Invented report", "0 9 * * 1", "Mondays at 09:00", paused=True),
        _job("d4", "Invented backfill", None, None, manual=_ran("r4", "COMPLETED", "2026-01-15T11:50:00Z"))]
FLOW_RUN = {"id": "r1", "name": "invented-run", "state": {"type": "COMPLETED", "name": "Completed"},
            "start_time": "2026-01-15T11:55:00Z", "total_run_time": 69.0, "auto_scheduled": True}


class _Answer:
    ok, status_code = True, 200

    def raise_for_status(self):
        pass

    def __init__(self, body):
        self.body = body

    def json(self):
        return self.body


class _Fixed(datetime):
    @classmethod
    def now(cls, tz=None):
        return NOW


@pytest.fixture
def ask(tmp_path, monkeypatch):
    """Returns ask(route, travelnet=..., summaries=...), the route's answer on the invented inputs."""
    path = tmp_path / "travel.db"
    db = sqlite3.connect(path)
    db.execute("CREATE TABLE log_digest (ts TEXT, level TEXT, message TEXT)")
    db.execute("INSERT INTO log_digest VALUES ('2026-01-15T08:00:00Z', 'ERROR', 'invented')")
    db.execute("CREATE TABLE known_places (id INTEGER, label TEXT, merged_into INTEGER, deleted_at TEXT)")
    db.execute("CREATE TABLE transactions (timestamp TEXT, amount_gbp REAL, is_internal INTEGER, state TEXT, id TEXT, "
               "source TEXT, currency TEXT, amount REAL, merchant TEXT, description TEXT, payee TEXT, category TEXT, "
               "sub_category TEXT, confidence REAL)")
    db.executemany(
        "INSERT INTO transactions (timestamp, amount_gbp, is_internal, id, source, currency, amount, merchant, category) "
        "VALUES (?, ?, 0, ?, 'revolut', ?, ?, ?, ?)",
        [("2026-01-15T09:00:00Z", -12.5, "t1", "GBP", -12.5, "Invented Bakery", None),
         ("2026-01-12T09:00:00Z", -40.0, "t2", "AUD", -80.0, "Invented Bakery", "Food"),
         ("2025-12-01T09:00:00Z", -99.0, "t3", "GBP", -99.0, "Invented Hire", "Travel")])
    db.execute("CREATE TABLE transaction_annotations (id TEXT, source TEXT, currency TEXT, display_name TEXT, "
               "known_place_id INTEGER, sub_place_id INTEGER, alias_id INTEGER, origin TEXT)")
    db.execute("INSERT INTO transaction_annotations VALUES ('t3', 'revolut', 'GBP', 'Van hire', NULL, NULL, 1, 'rule')")
    db.execute("CREATE TABLE transaction_aliases (id INTEGER, merchant_key TEXT, currency TEXT, amount_centre REAL, "
               "friendly_name TEXT, known_place_id INTEGER, sub_place_id INTEGER, created_at TEXT)")
    db.execute("INSERT INTO transaction_aliases VALUES (1, 'invented hire', 'GBP', 99.0, 'Van hire', NULL, NULL, "
               "'2025-12-02T09:00:00Z')")
    db.execute("CREATE TABLE sub_places (id INTEGER, known_place_id INTEGER, name TEXT)")
    db.execute("CREATE TABLE spend_notes (id TEXT, bank TEXT, noted_at TEXT, description TEXT, amount REAL, currency TEXT, "
               "merchant TEXT, status TEXT, parse_status TEXT, matched_tx_id TEXT, matched_table TEXT, deleted_at TEXT)")
    db.execute("INSERT INTO spend_notes VALUES ('n1', 'revolut', '2026-01-15T09:01:00Z', 'Invented loaf', 12.5, 'GBP', "
               "'Invented Bakery', 'pending', 'parsed', NULL, NULL, NULL)")
    db.execute("CREATE TABLE watchdog_heartbeat (received_at TEXT)")
    db.execute("INSERT INTO watchdog_heartbeat VALUES ('2026-01-15T11:59:00Z')")
    db.execute("CREATE TABLE api_usage (service TEXT, count INTEGER, month TEXT)")
    db.execute("INSERT INTO api_usage VALUES ('exchangerate.host', 90, '2026-01')")
    db.execute("CREATE TABLE ml_place_types (known_place_id INTEGER, family TEXT, confidence REAL, source TEXT, valid_to TEXT)")
    db.execute("INSERT INTO known_places VALUES (7, 'Invented Bakery', NULL, NULL)")
    db.execute("INSERT INTO ml_place_types VALUES (7, 'food', 0.6, 'model', NULL)")
    db.execute("CREATE TABLE country_transitions (id INTEGER, country_code TEXT, country TEXT, entered_at TEXT, departed_at TEXT)")
    db.execute("INSERT INTO country_transitions VALUES (1, 'is', 'Iceland', '2026-01-12T08:00:00Z', NULL)")
    db.execute("CREATE TABLE flights (id INTEGER, origin_iata TEXT, destination_iata TEXT, origin_city TEXT, "
               "destination_city TEXT, departed_at TEXT, arrived_at TEXT, duration_mins INTEGER, distance_km REAL, airline TEXT)")
    db.execute("INSERT INTO flights VALUES (1, 'AAA', 'BBB', 'Here', 'There', '2026-01-12T05:00:00Z', "
               "'2026-01-12T08:00:00Z', 180, 1887.4, 'Invented Air')")
    db.execute("CREATE TABLE transition_timezone (transitioned_at TEXT, from_tz TEXT, to_tz TEXT, to_offset TEXT)")
    db.execute("INSERT INTO transition_timezone VALUES ('2026-01-12T08:00:00Z', 'Europe/London', 'Atlantic/Reykjavik', '+00:00')")
    db.execute("CREATE TABLE ml_model_status (model TEXT, mode TEXT, can_train INTEGER, can_show INTEGER, reason TEXT, "
               "metric TEXT, model_score REAL, simple_score REAL, last_run_at TEXT, last_error TEXT)")
    db.execute("INSERT INTO ml_model_status VALUES ('loc_routine', 'shadow', 1, 1, 'Invented reason.', 'log_loss', 0.5, "
               "0.625, '2026-01-15T02:00:00Z', NULL)")
    db.execute("CREATE TABLE ml_predictions (model TEXT, ts_key TEXT, key TEXT, value REAL, source TEXT, actual REAL, surprise REAL)")
    db.execute("CREATE TABLE ml_runs (id INTEGER PRIMARY KEY, model TEXT, version TEXT, started_at TEXT, "
               "finished_at TEXT, status TEXT, days_used INTEGER, params_json TEXT, notes TEXT)")
    db.execute("CREATE TABLE ml_feature_correlations (run_id INTEGER, view TEXT, lag INTEGER, feature_x TEXT, "
               "feature_y TEXT, n INTEGER, spearman_rho REAL, ci_low REAL, ci_high REAL, robust INTEGER, structural INTEGER)")
    db.execute("CREATE TABLE ml_daily_features (run_id INTEGER, date TEXT, feature TEXT, value REAL)")
    features = [{"key": "steps", "label": "Steps", "family": "activity"}, {"key": "sleep", "label": "Sleep", "family": "sleep"}]
    db.execute("INSERT INTO ml_runs VALUES (1, 'feature_correlations', 'v1', '2026-01-15T02:00:00Z', "
               "'2026-01-15T02:01:00Z', 'success', 90, '{}', ?)", (json.dumps({"features": features}),))
    db.execute("INSERT INTO ml_feature_correlations VALUES (1, 'day_to_day', 0, 'sleep', 'steps', 90, 0.4, 0.2, 0.55, 1, 0)")
    _health_rows(db)
    db.execute("CREATE TABLE compute_power (id INTEGER PRIMARY KEY, last_heartbeat_at TEXT, last_heartbeat_json TEXT)")
    db.execute("INSERT INTO compute_power VALUES (1, '2026-01-15T11:55:00Z', ?)",
               (json.dumps({"mode": "live", "guard_version": "1", "deadline": "2026-01-15T16:00:00Z", "reason": "lease"}),))
    db.commit()
    db.close()
    monkeypatch.setattr(dashboard, "DB_PATH", str(path))
    monkeypatch.setattr(dashboard, "_prefect_cache", {"at": 0.0, "data": None})
    monkeypatch.setattr(dashboard, "_disk", lambda path: {"used_gb": 41.0, "total_gb": 100.0, "pct": 41.0}
                        if "backups" not in path else {"used_gb": 914.0, "total_gb": 1000.0, "pct": 91.4})
    monkeypatch.setattr(dashboard, "_read_flow_result", lambda run_id: {"rows": 3})
    monkeypatch.setattr(dashboard, "WATCHDOG_IP", "watchdog.test")
    monkeypatch.setattr(api_v1, "datetime", _Fixed)
    monkeypatch.setattr(api_v1, "BACKUPS_KEPT_SECONDS", 0)
    monkeypatch.setattr(api_v1, "BUDGET_KEPT_SECONDS", 0)
    monkeypatch.setattr(watchdog_page, "KEPT_SECONDS", 0)
    monkeypatch.setattr(watchdog_page, "SAVE_EVERY_SECONDS", 0)
    SAVED.unlink(missing_ok=True)
    # The route holds on to the function it was given, so what that function reads is what is faked.
    monkeypatch.setattr(dashboard, "_disk_pct", lambda path: SERVER["disks"]["HDD" if "backups" in path else "SSD"])
    monkeypatch.setattr(dashboard, "_read_system_health", lambda: {
        "temps": SERVER["temps"], "cpu_pct": 12.0, "ram_pct": 40.0, "ram_used_gb": 3.2, "ram_total_gb": 8.0})
    smart = tmp_path / "smart.json"
    smart.write_text(json.dumps(SERVER["smart"]))
    monkeypatch.setattr(dashboard, "SMART_DATA_PATH", str(smart))
    client = dashboard.app.test_client()
    client.set_cookie(dashboard.COOKIE_NAME, signed_in())

    def run(route, travelnet=TRAVELNET, summaries=None, watchdog=None, trevor=TREVOR, parts=WATCHDOG_PARTS):
        if watchdog is None:
            watchdog = WATCHDOG_PAGE if route.startswith("system_") else WATCHDOG
        if summaries is None:
            page = route.startswith("health_") and route != "health_cards"
            summaries = (FINANCE, LOCATION, HEALTH_PAGE if page else HEALTH)
        for module, summary in zip((finance_hub, location_hub, health_hub), summaries):
            monkeypatch.setattr(module, "build_summary", lambda *a, _s=summary: _s)

        if route.startswith("system_"):     # elsewhere the scheduler stays unreachable
            monkeypatch.setattr(dashboard, "_build_prefect_deployments", lambda: JOBS)

        def get(url, **kw):
            if url.startswith("http://watchdog.test"):
                path = url.split(":9001")[1].split("?")[0]
                return _Answer(watchdog if path == "/status" else parts[path])
            if url.startswith(dashboard.PREFECT_API_URL):
                return _Answer(FLOW_RUN)
            if url.startswith(dashboard.TREVOR_URL):
                return _Answer(trevor[url[len(dashboard.TREVOR_URL):]])
            return _Answer(travelnet[url[len(dashboard.FASTAPI_URL):]])      # KeyError stands for "unreachable"

        monkeypatch.setattr(dashboard.requests, "get", get)
        resp = client.get("/api/v1/" + route.replace("_", "/"))
        assert resp.status_code == 200, resp.get_data(as_text=True)

        def no_nan(value):
            raise AssertionError(f"{value} is not JSON")

        return json.loads(resp.get_data(as_text=True), parse_constant=no_nan)

    return run


def _check_card(card, extra=()):
    assert set(card) == {"key", "label", "status", "headline", "detail", "link", *extra}
    assert all(isinstance(card[k], str) and card[k] for k in ("key", "label", "headline"))
    assert card["status"] in STATUSES
    assert all(card[k] is None or (isinstance(card[k], str) and card[k]) for k in ("detail", "link"))


_CARD_KEYS = {"id", "area", "area_label", "kind", "kind_label", "headline", "reason", "cause", "priority", "stake",
              "created_at", "snoozed", "compare", "table", "more", "facts", "draft", "map", "links", "rename", "suggestion",
              "actions", "bulk"}
_ACTION_KEYS = {"id", "label", "consequence", "suggested", "chip", "highlight", "confirm", "direct", "post", "body",
                "fields", "done"}
_SYSTEM_BODIES = {
    "system_status": {"verdict", "attention", "facts", "watchdog", "backups", "usage", "credit"},
    "system_pi": {"bars", "temperatures", "drives", "drives_note"},
    "system_compute": {"status", "status_text", "tone", "woken_at", "guard", "deadline", "lease", "has_lease",
                       "max_lease_hours", "can_wake", "can_shutdown", "guard_off", "hint", "error", "transitions"},
    "system_jobs": {"line", "groups"},
    "system_jobs_runs_r1": {"run"},
    "system_digest": {"line", "rows", "empty_text"},
}
_REVIEW_BODIES = {
    "review_groups": {"groups", "note", "empty"}, "review_recent": {"items", "more", "empty"},
    "review_rules": {"rules", "empty"}, "review_auto": {"days", "items", "empty"}, "review_items_1_history": {"rows"},
}


_JOURNAL_KEYS = {
    "journal_days": {"mode", "modes", "rule", "count_label", "empty_text", "max_entry_days", "days"},
    "journal_days_2026-01-10": {"date", "title", "timezone", "locked", "completed", "badges", "facts", "photos_title",
                                "photos", "photos_pending_text", "map", "visits", "flights", "spending_title",
                                "spending", "entries", "facts_text"},
    "journal_entries": {"total", "range_label", "newer_offset", "older_offset", "provenances", "sources", "empty_text",
                        "entries"},
}


def _check_journal(route, answer):
    assert set(answer) == {"generated_at", "unavailable"} | _JOURNAL_KEYS[route]
    for d in answer["days"] if route == "journal_days" else []:
        assert set(d) == {"date", "title", "month", "place", "facts", "badges", "weak_text", "photo_ids", "photos_total",
                          "photos_more", "locked", "completed", "facts_text"}
        assert d["locked"] in (True, False) and d["completed"] in (True, False)
    for p in answer.get("photos", []):
        assert all(p[k] in (True, False) for k in ("has_file", "hidden", "comment_trevor", "redescribe_queued"))
    for e in answer["entries"] if route == "journal_entries" else []:
        assert e["locked"] in (True, False) and e["hidden"] in (True, False)


def _check_shape(route, answer):
    if route.startswith("journal_"):
        _check_journal(route, answer)
        return
    datetime.strptime(answer["generated_at"], "%Y-%m-%dT%H:%M:%SZ")
    assert all(isinstance(name, str) for name in answer["unavailable"])
    if route == "review":
        assert set(answer) == {"generated_at", "unavailable", "line", "area", "kind", "view", "areas", "kinds", "views",
                               "items", "focus", "focus_note", "tools", "category", "bulk_actions", "groups_available",
                               "updating", "empty"}
        assert answer["line"]["status"] in STATUSES and answer["line"]["text"]
        for card in answer["items"]:
            assert set(card) == _CARD_KEYS and card["headline"] and card["priority"] and isinstance(card["bulk"], bool)
            for action in card["actions"]:
                assert set(action) == _ACTION_KEYS and action["post"].startswith("/api/review-queue/")
        return
    if route in _REVIEW_BODIES:
        assert set(answer) == {"generated_at", "unavailable"} | _REVIEW_BODIES[route]
        return
    if route.startswith("system_") and route in _SYSTEM_BODIES:
        assert set(answer) == {"generated_at", "unavailable"} | _SYSTEM_BODIES[route]
        lines = [answer[k] for k in ("verdict", "watchdog", "backups", "line") if k in answer]
        assert all(x["status"] in STATUSES and (x.get("text") or x.get("title")) for x in lines)
        return
    if route.startswith("insights_"):
        line = answer["line"]
        assert line["status"] in STATUSES and line["text"]
        if route == "insights_findings":
            assert set(answer) == {"generated_at", "unavailable", "line", "findings", "quiet"}
            for finding in answer["findings"]:
                assert set(finding) == {"key", "title", "sentence", "date", "mode", "mode_label", "page", "model_link"}
                assert finding["sentence"] and finding["page"]["link"].startswith("/")
        elif route == "insights_connections":
            assert set(answer) == {"generated_at", "unavailable", "line", "note", "lag", "same_family", "finished_at",
                                   "run_text", "links", "empty_text"}
            for link in answer["links"]:
                assert set(link) == {"x", "y", "title", "sentence", "rho", "days", "direction"}
        else:
            assert set(answer) == {"generated_at", "unavailable", "line", "models"}
            for model in answer["models"]:
                assert set(model) == {"key", "name", "area", "mode", "mode_label", "score", "data_needed",
                                      "last_run_at", "last_error", "page", "facts"}
                assert model["score"] and model["data_needed"] and model["mode_label"]
        return
    if route.startswith("location_") and route != "location_cards":
        line = answer["line"]
        assert line["status"] in STATUSES and line["text"] and (line["link"] is None) == (line["status"] == "ok")
        assert isinstance(answer["review_count"], int)
        if route == "location_now":
            assert set(answer) == {"generated_at", "unavailable", "line", "tiles", "review_count"}
            assert [t["key"] for t in answer["tiles"]] == ["distance", "country", "place"]
            for tile in answer["tiles"]:
                assert set(tile) == {"key", "label", "value", "note", "since"} and tile["value"]
                assert tile["since"] is None or datetime.strptime(tile["since"], "%Y-%m-%dT%H:%M:%SZ")
        elif route == "location_patterns":
            assert set(answer) == {"generated_at", "unavailable", "line", "insights", "review_count"}
        elif route == "location_trips":
            assert set(answer) == {"generated_at", "unavailable", "line", "countries", "flights", "flight_summary",
                                   "timezones", "insights", "review_count"}
        else:
            assert set(answer) == {"generated_at", "unavailable", "line", "summary", "types", "insights", "review_count"}
        for insight in answer.get("insights", []):
            assert set(insight) == {"key", "title", "sentence", "data", "how", "review"} and insight["sentence"]
            assert set(insight["how"]) == {"mode", "score", "data_needed", "last_run_at", "last_error"}
        if route == "location_places":
            for kind in answer["types"]:
                assert set(kind) == {"place_id", "label", "sure", "confirmed"} and isinstance(kind["confirmed"], bool)
        return
    if route == "today":
        assert set(answer) == {"generated_at", "unavailable", "date", "timezone", "attention", "attention_line", "areas"}
        assert [a["key"] for a in answer["areas"]] == ["finance", "location", "health"]
        for area in answer["areas"]:
            assert set(area) == {"key", "title", "link", "status", "lines", "check", "figures"}
            for figure in area["figures"]:
                assert set(figure) == {"key", "label", "value", "note", "since"} and isinstance(figure["value"], str)
        return
    if route == "today_brief":
        assert set(answer) == {"generated_at", "unavailable", "brief", "brief_note", "failures"}
        return
    if route.startswith("finance_") and route != "finance_cards":
        line = answer["line"]
        assert line["status"] in STATUSES and line["text"] and isinstance(answer["review_count"], int)
        assert line["link"] is None or line["link"] == "/system/data?area=finance"
        own = {
            "finance_spending": {"days", "spent", "overall", "tiles", "daily", "peak", "categories", "merchants", "story"},
            "finance_transactions": {"filters", "items", "total", "range_text", "newer_offset", "older_offset", "notes"},
            "finance_merchants": {"rules", "unnamed", "groups"},
            "finance_sources": {"accounts", "sources"},
        }[route]
        assert set(answer) == {"generated_at", "unavailable", "line", "review_count"} | own
        return
    if route == "system_watchdog_log":
        assert set(answer) == {"generated_at", "unavailable", "lines"}
        assert all(set(row) == {"at", "level", "text"} and row["level"] in {"info", "warning", "error"} for row in answer["lines"] or [])
        return
    if route == "system_watchdog":
        assert set(answer) == {"generated_at", "unavailable", "line", "verdict", "missing", "saved_at", "checked_at",
                               "heartbeat_at", "maintenance_until", "hours", "ranges", "cell_text", "checks", "incidents",
                               "recovery", "host", "data", "certificates", "own", "history", "settings"}
        assert set(answer["verdict"]) == {"state", "status", "title", "text"} and answer["verdict"]["status"] in STATUSES
        assert answer["verdict"]["state"] in {"live", "stopped", "unreachable", "silent"}
        for row in answer["checks"]:
            assert set(row) == {"key", "label", "status", "status_label", "detail", "cells", "uptime"}
            assert set(row["cells"]) <= STATUSES
        return
    if route == "health_recover":
        assert set(answer) == {"generated_at", "unavailable", "post"}
        return
    if route.startswith("health_") and route != "health_cards":
        line = answer["line"]
        assert line["status"] in STATUSES and line["text"]
        assert isinstance(answer["review_count"], int) and isinstance(answer["gap_count"], int)
        own = {
            "health_today": {"date", "sleep", "steps", "steps_average", "heart_rate", "resting_heart_rate", "workouts"},
            "health_trends": {"days", "ranges", "from", "to", "charts"},
            "health_body": {"types", "workouts", "mood"},
            "health_gaps": {"help", "filters", "gaps"},
            "health_sources": {"sources", "metrics"},
        }[route]
        assert set(answer) == {"generated_at", "unavailable", "timezone", "line", "review_count", "gap_count"} | own
        return
    if route != "overview_cards":
        assert set(answer) == {"generated_at", "unavailable", "cards"}
        for card in answer["cards"]:
            _check_card(card)
        return
    assert set(answer) == {"generated_at", "unavailable", "attention", "domains"}
    for item in answer["attention"]:
        assert set(item) == {"key", "severity", "text", "link"}
        assert item["severity"] in {"bad", "warn"} and all(isinstance(v, str) and v for v in item.values())
    assert [d["key"] for d in answer["domains"]] == ["finance", "location", "health"]
    for domain in answer["domains"]:
        assert set(domain) == {"key", "title", "link", "status", "lines"}
        assert domain["status"] in STATUSES
        for line in domain["lines"]:
            _check_card(line)


@pytest.mark.parametrize("route", ROUTES)
def test_the_answer_matches_its_saved_example(ask, route):
    answer = ask(route)
    _check_shape(route, answer)
    example = CONTRACT / f"{route}.json"
    if os.environ.get("UPDATE_CONTRACT"):
        example.write_text(json.dumps(answer, indent=2, ensure_ascii=False) + "\n")
    assert answer == json.loads(example.read_text()), "the answer changed: see the top of this file"


@pytest.mark.parametrize("route", ROUTES)
def test_the_shape_holds_with_nothing_to_report(ask, route):
    empty = {"queue": {}}
    _check_shape(route, ask(route, travelnet={"/metadata/backups": {}, "/metadata/status": {},
                                              "/upload/review-queue/counts": {},
                                              "/upload/journal/days?mode=gaps": {"days": []},
                                              "/upload/journal/days/2026-01-10": {"date": "2026-01-10"},
                                              "/upload/journal/entries?limit=25&offset=0": {}},
                            summaries=(empty, empty, empty), watchdog={}))


def test_unreachable_sources_are_named_and_report_nothing(ask):
    overview = ask("overview_cards", travelnet={})
    _check_shape("overview_cards", overview)
    assert overview["unavailable"] == ["backups", "reviews", "status"]
    assert [i["key"] for i in overview["attention"]] == ["watchdog", "errors"]
    finance = ask("finance_cards", travelnet={})
    _check_shape("finance_cards", finance)
    assert finance["unavailable"] == ["backups"]


def test_a_summary_that_cannot_be_read(ask, monkeypatch):
    ask("health_cards")                                         # signs the client in and sets the inputs
    monkeypatch.setattr(dashboard, "DB_PATH", "/nonexistent/travel.db")
    client = dashboard.app.test_client()
    client.set_cookie(dashboard.COOKIE_NAME, signed_in())
    resp = client.get("/api/v1/health/cards")
    assert resp.status_code == 500 and resp.get_json()["error"]


@pytest.mark.parametrize("route", ROUTES)
def test_the_routes_need_a_sign_in(route):
    assert dashboard.app.test_client().get("/api/v1/" + route.replace("_", "/")).status_code == 401


def test_places_page_still_answers_without_the_place_types(ask, monkeypatch):
    def broken(_conn):
        raise sqlite3.OperationalError("no such column")

    monkeypatch.setattr(location_ml, "current_place_types", broken)
    answer = ask("location_places")
    assert answer["types"] == [] and answer["unavailable"] == ["place_types"]


def test_today_reports_server_trouble_on_one_line_each(ask):
    today = ask("today")
    text = {i["key"]: i for i in today["attention"]}
    for key in ("disk-hdd", "openai", "quota-exchangerate.host"):
        assert text[key]["link"] == "/system/status"
    assert text["watchdog"]["link"] == "/system/watchdog"
    assert "disk-ssd" not in text


def test_today_never_says_all_clear_when_a_check_could_not_be_read(ask):
    today = ask("today", travelnet={})
    assert today["attention_line"]["status"] == "unknown"


def test_today_says_when_trevor_cannot_be_reached(ask):
    brief = ask("today_brief", trevor={})
    assert brief["brief"] is None and brief["brief_note"] == "Trevor is not reachable." and brief["failures"] == []
    assert brief["unavailable"] == ["brief", "failures"]


# ── The Watchdog page: one saved example for each state ─────────────────────

_WELL = {**WATCHDOG_PAGE, "checks": {k: {"ok": True} for k in WATCHDOG_PAGE["checks"]}, "certs": [], "data": {"streams": {}},
         "incidents": {"open": None, "recent": [_OUTAGE]}, "approvals": {"mode": "live", "pending": []},
         "container_recovery": {"mode": "live", "tracking": {}, "restarts": {}}}


def _heartbeat(value):
    db = sqlite3.connect(dashboard.DB_PATH)
    db.execute("UPDATE watchdog_heartbeat SET received_at = ?", (value,))
    db.commit()
    db.close()


def _state(ask, name):
    if name in ("unreachable", "silent"):
        ask("system_watchdog", watchdog=_WELL)                                      # leaves a saved answer behind
        if name == "silent":
            _heartbeat("2026-01-15T11:40:00Z")
        return ask("system_watchdog", watchdog={})
    if name == "partial":
        return ask("system_watchdog", watchdog=_WELL, parts={"/history": WATCHDOG_PARTS["/history"]})
    changes = {"healthy": {}, "stopped": {"last_check_at": "2026-01-15T11:48:00Z"},
               "paused": {"maintenance_mode": True, "maintenance_until": _T + 480}}[name]
    return ask("system_watchdog", watchdog={**_WELL, **changes})


@pytest.mark.parametrize("name,state,status,title", [
    ("healthy", "live", "ok", "Everything it watches is working"),
    ("paused", "live", "warn", "Paused for maintenance"),
    ("stopped", "stopped", "warn", "The Watchdog’s checks have stopped"),
    ("unreachable", "unreachable", "warn", "Can’t read the Watchdog, but it is still checking in"),
    ("silent", "silent", "bad", "The Watchdog is not responding, so nothing is guarding TravelNet"),
    ("partial", "live", "ok", "Everything it watches is working")])
def test_the_watchdog_page_in_each_state(ask, name, state, status, title):
    answer = _state(ask, name)
    _check_shape("system_watchdog", answer)
    v = answer["verdict"]
    assert (v["state"], v["status"], v["title"]) == (state, status, title)
    assert (answer["saved_at"] is not None) == (name in ("unreachable", "silent"))
    assert (answer["line"]["link"] is None) == (status == "ok")
    if name in ("unreachable", "silent"):
        assert len(answer["checks"]) == 9 and answer["unavailable"] == ["watchdog"]
    if name == "partial":
        assert answer["missing"].endswith("older incidents, the Watchdog Pi's own health, action history and settings.")
        assert answer["own"] is None and answer["incidents"]["items"]
    example = CONTRACT / f"system_watchdog.{name}.json"
    if os.environ.get("UPDATE_CONTRACT"):
        example.write_text(json.dumps(answer, indent=2, ensure_ascii=False) + "\n")
    assert answer == json.loads(example.read_text())


def test_the_watchdog_page_with_nothing_saved(ask):
    answer = ask("system_watchdog", watchdog={})
    assert answer["checks"] == [] and answer["verdict"]["text"].endswith("There is no saved answer to show.")


def test_the_watchdog_answers_hold_no_address_path_login_or_key(ask, monkeypatch):
    monkeypatch.setattr(dashboard, "WATCHDOG_READ_TOKEN", "invented-read-key")
    for route in ("system_watchdog", "system_watchdog_log"):
        text = json.dumps(ask(route))
        for private in ("192.0.2.", "/home/", "@", "http://", "invented-read-key", "watchdog.test"):
            assert private not in text, (route, private)
    log = ask("system_watchdog_log")["lines"]
    assert log[0]["text"].endswith("until 12:30:00") and [r["level"] for r in log] == ["info", "warning", "error"]


def test_the_watchdog_is_asked_with_the_read_key_and_only_once_in_ten_seconds(ask, monkeypatch):
    ask("system_watchdog")
    monkeypatch.setattr(dashboard, "WATCHDOG_READ_TOKEN", "invented-read-key")
    seen = []
    usual = dashboard.requests.get
    monkeypatch.setattr(dashboard.requests, "get", lambda url, **kw: seen.append((url, kw)) or usual(url, **kw))
    monkeypatch.setattr(watchdog_page, "KEPT_SECONDS", 60)
    source = watchdog_page.Source(dashboard._watchdog_read, "/nonexistent/watchdog.json")
    assert source.read(NOW)["live"] and source.read(NOW)["live"]
    assert len(seen) == len(watchdog_page.PARTS)
    assert all(kw["headers"] == {"Authorization": "Bearer invented-read-key"} and kw["timeout"] == 3 for _, kw in seen)


def test_an_unknown_range_is_refused():
    client = dashboard.app.test_client()
    client.set_cookie(dashboard.COOKIE_NAME, signed_in())
    assert client.get("/api/v1/system/watchdog?hours=5").status_code == 400


def test_a_moment_down_is_never_rounded_up_to_100_percent():
    events = [{"t": 0, "s": "api", "ok": True}, {"t": 500_000, "s": "api", "ok": False}, {"t": 500_010, "s": "api", "ok": True}]
    cells, up = watchdog_page._strip(events, "api", 0, 1_209_600)
    assert cells.count("bad") == 1 and cells.count("ok") == watchdog_page.CELLS - 1
    assert watchdog_page._percent(up) == "99.99% up" and watchdog_page._percent(100.0) == "100% up"
    assert watchdog_page._strip(events[1:], "api", 0, 1_209_600)[0][0] == "unknown"


@pytest.mark.parametrize("status,heartbeat,expected", [
    (None, "2026-01-15T11:59:00Z", None),
    (None, "2026-01-15T11:00:00Z", ("bad", "The Watchdog is not responding, so nothing is guarding TravelNet")),
    ({"checks": {"api": {"ok": True}}, "last_check_at": "2026-01-15T11:00:00Z"}, None,
     ("warn", "The Watchdog’s checks have stopped: last one 1h ago")),
    ({"checks": {"api": {"ok": False}}, "last_check_at": "2026-01-15T11:59:00Z"}, None,
     ("bad", "Watchdog: 1 check failing (TravelNet API)")),
    ({"checks": {"api": {"ok": True}}, "last_check_at": "2026-01-15T11:59:00Z"}, None, None)])
def test_the_line_on_today(status, heartbeat, expected):
    item = watchdog_page.attention(status, {"last_watchdog_heartbeat": heartbeat}, NOW)
    assert (item and (item["severity"], item["text"])) == expected
    assert watchdog_page.attention(None, None, NOW) is None         # TravelNet could not be read: nothing is claimed


# ── Journal ─────────────────────

def test_the_journal_says_what_each_day_still_needs(ask):
    days = ask("journal_days")
    weak, empty = days["days"]
    assert days["count_label"] == "2 days with no entry"
    assert weak["weak_text"] == "An invented line." and weak["completed"]
    assert weak["facts"][:3] == ["6,200 steps", "4.2 km", "A$80.00 (£40.00)"]
    assert "Spend: A$80.00 (£40.00) across 1 transactions" in weak["facts_text"]
    assert empty["locked"] and empty["place"] == "No location summary yet" and empty["weak_text"] is None


def test_a_journal_day_that_is_not_a_date_is_refused():
    client = dashboard.app.test_client()
    client.set_cookie(dashboard.COOKIE_NAME, signed_in())
    assert client.get("/api/v1/journal/days/yesterday").status_code == 400


def test_the_cards_the_old_pages_read_link_only_to_addresses_the_old_pages_had():
    for route in ("overview_cards", "finance_cards", "location_cards", "health_cards"):
        assert "/system/data" not in (CONTRACT / f"{route}.json").read_text(), route
