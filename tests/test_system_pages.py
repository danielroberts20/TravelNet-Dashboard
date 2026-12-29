"""What system_pages.py says, on invented inputs. The routes and their shapes are in test_api_v1.py."""
from datetime import datetime, timezone

import system_pages as sp

NOW = datetime(2026, 12, 5, 10, 0, tzinfo=timezone.utc)
LEASE = {"woken_at": "2026-12-05T08:00:00Z", "lease_until": None, "lease_reason": None, "lease_max_hours": 168}


def hb(**over):
    return {"at": "2026-12-05T09:55:00Z", "mode": "shadow", "guard_version": "2", "situation": "wake",
            "reason": "hard_limit", "deadline": "2026-12-06T08:00:00Z", **over}


def pc(**state):
    return sp.compute({"lease": LEASE, "ssh_reachable": False, "heartbeat": None, **state}, NOW)


def test_unreadable_and_no_report():
    d = sp.compute({"error": "TravelNet unavailable", "heartbeat": None}, NOW)
    assert (d["status"], d["error"], d["guard"]) == ("unknown", "TravelNet unavailable", "Not reporting yet")


def test_a_fresh_report_means_on_with_the_shadow_deadline():
    d = pc(heartbeat=hb())
    assert (d["status_text"], d["guard"], d["woken_at"]) == ("On", "Shadow · v2", "2026-12-05T08:00:00Z")
    assert d["deadline"] == {"text": "Would shut down (shadow mode) in 22 h, at", "at": "2026-12-06T08:00:00Z",
                             "note": "24 h limit after a TravelNet wake", "status": None}
    assert (d["can_wake"], d["can_shutdown"]) == (False, True)


def test_live_mode_within_the_hour_is_a_warning():
    d = pc(heartbeat=hb(mode="live", deadline="2026-12-05T10:30:00Z", reason="lease"))
    assert d["deadline"]["status"] == "warn" and d["deadline"]["text"] == "Shuts down in 30 min, at"


def test_an_old_report_means_off_and_says_how_old():
    d = pc(heartbeat=hb(at="2026-12-05T07:00:00Z"))
    assert (d["status"], d["deadline"], d["can_wake"], d["can_shutdown"]) == ("off", None, True, False)
    assert d["guard"].endswith("last report 3 h ago")
    assert "does not turn the PC on: press Wake" in d["hint"]


def test_reachable_without_a_report_is_on():
    d = pc(ssh_reachable=True)
    assert d["status"] == "on" and "stays on until it ends" in d["hint"]


def test_someone_signed_in():
    d = pc(heartbeat=hb(situation="person_signed_in", deadline=None))
    assert "signed in" in d["deadline"]["text"]


def test_lease_line_and_end_lease():
    d = pc(lease={**LEASE, "lease_until": "2026-12-06T22:00:00Z", "lease_reason": "training"})
    assert d["has_lease"]
    assert d["lease"] == {"text": "Kept on until", "at": "2026-12-06T22:00:00Z", "note": "36 h left: training"}
    assert not pc(lease={**LEASE, "lease_until": "2026-12-05T09:00:00Z"})["has_lease"]


def test_only_the_deadline_that_applies_is_shown():
    short = {**LEASE, "lease_until": "2026-12-05T14:00:00Z", "lease_reason": "testing"}
    d = pc(lease=short, heartbeat=hb())
    assert d["lease"] is None and d["has_lease"] and "24 h limit" in d["deadline"]["note"]
    long = {**LEASE, "lease_until": "2026-12-07T08:00:00Z", "lease_reason": "training run"}
    d = pc(lease=long, heartbeat=hb(reason="lease", deadline="2026-12-07T08:00:00Z"))
    assert d["deadline"]["note"] == "lease: training run" and d["lease"] is None


def test_a_report_from_before_a_shutdown_request_no_longer_counts():
    lease = {**LEASE, "shutdown_requested_at": "2026-12-05T09:58:00Z"}
    d = pc(lease=lease, heartbeat=hb())
    assert (d["status"], d["deadline"], d["guard_off"]) == ("off", None, False)
    assert pc(lease=lease, heartbeat=hb(at="2026-12-05T09:59:00Z"))["status"] == "on"
    after = pc(lease=lease, heartbeat=hb(at="2026-12-05T09:59:00Z", action="shutdown", reason="shutdown_requested"))
    assert (after["status"], after["guard_off"]) == ("off", True)


def test_a_shadow_shutdown_report_is_on_and_a_live_one_off():
    past = {"deadline": "2026-12-05T09:00:00Z", "action": "shutdown", "reason": "grace"}
    assert pc(heartbeat=hb(**past))["status"] == "on"
    assert pc(heartbeat=hb(**past, mode="live"))["status"] == "off"


def test_turned_off_at_home():
    base = {"ssh_polling": True, "heartbeat": hb()}
    assert pc(**base, ssh_changed_at="2026-12-05T09:57:00Z")["status"] == "off"
    assert pc(**base, ssh_changed_at="2026-12-05T09:00:00Z")["status"] == "on"
    assert pc(**{**base, "ssh_polling": False}, ssh_changed_at="2026-12-05T09:57:00Z")["status"] == "on"


def test_the_live_port_probe():
    def probe(**over):
        return {"open": False, "wsl": False, "stable": True, "changed_at": "2026-12-05T09:58:00Z", **over}

    assert pc(heartbeat=hb(), probe=probe())["status"] == "off"
    assert pc(heartbeat=hb(), probe=probe(changed_at="2026-12-05T09:00:00Z"))["status"] == "on"
    assert pc(heartbeat=hb(), probe=probe(stable=False))["status"] == "on"
    assert pc(probe=probe(open=True, wsl=True))["status"] == "on"
    assert pc(probe=probe(open=True, wsl=False))["status"] == "off"


def test_lengths_of_time():
    assert [sp.duration(s) for s in (45 * 60, 90 * 60, 50 * 3600)] == ["45 min", "1 h 30 min", "2 d 2 h"]


def test_credit():
    good = {"configured": True, "remaining": 5.8326, "starting": 10, "spent": 4.1674, "since": "2026-11-20",
            "low": False, "as_of": "2026-12-03T10:00:00Z", "stale": False,
            "history": [{"kind": "topup", "amount": 5, "balance": 10, "set_at": "2026-11-20T09:00:00Z"}]}
    assert sp.credit(None) is None and sp.credit({"configured": False}) is None
    c = sp.credit(good)
    assert (c["status"], c["remaining"], c["spent"], c["starting"], c["share"]) == ("ok", "$5.83", "$4.17", "$10.00", 0.583)
    assert c["history"][0]["text"] == "Added $5.00 (balance $10.00)" and c["note"] is None
    assert "HTTP 401" in sp.credit({"configured": True, "error": "HTTP 401"})["message"]
    over = sp.credit({**good, "remaining": -1.25, "low": True})
    assert (over["remaining"], over["share"], over["status"]) == ("-$1.25", 0.0, "bad")
    assert "HTTP 429" in sp.credit({**good, "stale": True, "error": "HTTP 429"})["note"]


def _dep(**over):
    return {"id": "d", "name": "Invented", "schedule": {"cron": "0 3 * * *", "is_daily": True}, **over}


def _run(state, at):
    return {"flow_run_id": at, "state_type": state, "start_time_iso": at}


def test_a_jobs_state():
    def job(**over):
        return sp.jobs([_dep(**over)], NOW)["groups"][0]["jobs"][0]

    failed_today = _run("FAILED", "2026-12-05T03:00:00Z")
    fixed_just_now = _run("COMPLETED", "2026-12-05T09:50:00Z")
    assert job(last_auto_run=failed_today)["status"] == "bad"
    # A manual run is the job's state for half an hour, and its details are the ones that open.
    after = job(last_auto_run=failed_today, last_manual_run=fixed_just_now)
    assert (after["status"], after["run_id"]) == ("ok", "2026-12-05T09:50:00Z")
    old_manual = _run("COMPLETED", "2026-12-05T08:00:00Z")
    assert job(last_auto_run=failed_today, last_manual_run=old_manual)["status"] == "bad"
    assert job(last_auto_run=_run("FAILED", "2026-11-20T03:00:00Z"))["status_label"] == "Scheduled"
    assert job(paused=True)["status_label"] == "Paused" and not job(paused=True)["can_run"]
    assert sp.jobs(None, NOW)["line"]["status"] == "unknown"


def test_the_verdict_and_the_pi():
    assert sp.verdict([], [])["title"] == "Everything is working"
    assert sp.verdict([{"severity": "warn"}], [])["status"] == "warn"
    assert sp.verdict([{"severity": "warn"}, {"severity": "bad"}], [])["title"] == "Something is wrong"
    unread = sp.verdict([], ["status", "server"])
    assert (unread["status"], unread["text"]) == ("unknown", "Could not read TravelNet, the Pi.")
    d = sp.pi({"cpu_pct": 95, "ram_pct": 10, "temps": {"cpu": 82}}, {"SSD": None}, None)
    assert [b["status"] for b in d["bars"]] == ["warn", "ok", "unknown"]
    assert d["temperatures"][0]["status"] == "warn" and d["drives_note"]
    drive = sp.pi({}, {"SSD": {"used_gb": 1, "total_gb": 2, "pct": 50}},
                  {"ssd": {"health": "FAILED", "temperature_c": 40, "total_host_writes_gb": 2500}})["drives"][0]
    assert (drive["status"], drive["facts"]) == ("bad", ["40°C", "2.5 TB written"])
