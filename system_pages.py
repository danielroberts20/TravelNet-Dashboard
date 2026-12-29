"""What the System Status and Automation pages say: the verdict, the Pi, the Compute PC, credit, jobs and the digest.

Every verdict and sentence is written here, so each client shows the same page. A moment is sent as a moment and the
client shows it in the reader's time, so a sentence with a time in it is sent in parts: ``text``, ``at``, ``note``.
Nothing here changes anything: the buttons post to the routes that already existed.
"""
import json

from status_cards import BAD, OK, UNKNOWN, WARN, _ago, _epoch, _moment, _plural
from today_page import API_QUOTAS, DISK_BAD_PCT, DISK_WARN_PCT, HOT_CELSIUS

LOAD_WARN_PCT = 90                                  # processor and memory
QUOTA_WARN_PCT, QUOTA_BAD_PCT = 65, 85


def _share(pct):
    return None if pct is None else round(max(0, min(float(pct), 100)) / 100, 3)


def _level(value, warn, bad=None):
    if value is None:
        return UNKNOWN
    if bad is not None and value >= bad:
        return BAD
    return WARN if value >= warn else OK


# ── The Pi ───────────────────────────────────────────────────────────────────

def _drive_facts(smart, ssd):
    facts = []
    if smart.get("temperature_c") is not None:
        facts.append(f"{smart['temperature_c']}°C")
    if smart.get("power_on_hours") is not None:
        facts.append(f"{round(smart['power_on_hours'] / 24 / 30)} months powered on")
    if smart.get("reallocated_sectors") is not None:
        facts.append(_plural(smart["reallocated_sectors"], "reallocated sector"))
    if ssd and smart.get("wear_leveling_count") is not None:
        facts.append(f"wear level {smart['wear_leveling_count']}")
    written = smart.get("total_host_writes_gb") if ssd else None
    if written is not None:
        facts.append(f"{written / 1000:.1f} TB written" if written >= 1000 else f"{written} GB written")
    return facts


def pi(health, disks, smart):
    """``health`` is {cpu_pct, ram_*, temps}; ``disks`` {"SSD": {used_gb, total_gb, pct} or None, "HDD": ...};
    ``smart`` the drive health file, or None when there is none."""
    def bar(key, label, value, pct, status):
        return {"key": key, "label": label, "value": value, "share": _share(pct), "status": status}

    cpu, ram = health.get("cpu_pct"), health.get("ram_pct")
    bars = [bar("cpu", "Processor", "—" if cpu is None else f"{cpu}%", cpu, _level(cpu, LOAD_WARN_PCT)),
            bar("ram", "Memory", "—" if ram is None else
                f"{ram}% · {health.get('ram_used_gb')} of {health.get('ram_total_gb')} GB", ram, _level(ram, LOAD_WARN_PCT))]
    drives = []
    for name, disk in disks.items():
        pct = None if disk is None else disk["pct"]
        bars.append(bar(name.lower(), f"{name} space", "—" if disk is None else
                        f"{pct}% · {disk['used_gb']} of {disk['total_gb']} GB", pct,
                        _level(pct, DISK_WARN_PCT, DISK_BAD_PCT)))
        if smart is None:
            continue
        drive = smart.get(name.lower())
        if not isinstance(drive, dict):
            drives.append({"key": name.lower(), "name": name, "health": "No drive health", "status": UNKNOWN, "facts": []})
            continue
        word = drive.get("health")
        drives.append({"key": name.lower(), "name": name,
                       "health": {"PASSED": "Healthy", "FAILED": "Failed"}.get(word, word or "Unknown"),
                       "status": {"PASSED": OK, "FAILED": BAD}.get(word, UNKNOWN),
                       "facts": _drive_facts(drive, name == "SSD")})
    temps = [{"key": label, "label": f"{label} temperature", "value": f"{value}°C", "share": _share(value / 85 * 100),
              "status": _level(value, HOT_CELSIUS)} for label, value in (health.get("temps") or {}).items()]
    return {"bars": bars, "temperatures": temps, "drives": drives,
            "drives_note": None if smart is not None else "Drive health has not been read."}


def facts(status, now):
    """Uptimes, database, pending digest and last location, from TravelNet's status (None when unreadable)."""
    status = status or {}
    db, last = status.get("db") or {}, status.get("last_upload") or {}
    pending = status.get("pending_digest_records")
    located = last.get("location_overland") or last.get("location_shortcuts")
    latency = db.get("query_latency_ms")

    def fact(key, label, value, note=None, tone=None):
        return {"key": key, "label": label, "value": "—" if value is None else value, "note": note, "status": tone}

    return [
        fact("pi_uptime", "Pi uptime", (status.get("uptime") or {}).get("pi")),
        fact("app_uptime", "App uptime", (status.get("uptime") or {}).get("app")),
        fact("db_size", "Database size", f"{db['size_mb']} MB" if db.get("size_mb") else None,
             f"{latency} ms to answer" if latency else None),
        fact("pending", "Pending digest", None if pending is None else str(pending), "undigested warnings",
             WARN if pending else None),
        fact("last_location", "Last location", _ago(located, now) if located else None),
    ]


# ── Usage, credit, the lines that link elsewhere ─────────────────────────────

def usage(rows):
    """``rows`` are the newest api_usage row of each service."""
    out = []
    for row in rows:
        service = row.get("service")
        limit = API_QUOTAS.get(service, 1)
        calls = int(row.get("count") or 0)
        pct = round(calls / limit * 1000) / 10
        out.append({"service": service, "calls": calls, "limit": limit, "month": row.get("month"),
                    "value": f"{calls:,} of {limit:,} calls", "share": _share(pct),
                    "text": f"{pct:g}% of the monthly quota used",
                    "status": _level(pct, QUOTA_WARN_PCT, QUOTA_BAD_PCT)})
    return out


def _usd(n):
    return ("-" if n < 0 else "") + f"${abs(n):.2f}"


def credit(budget):
    """The estimated OpenAI credit, or None when TravelNet says it is not set up."""
    if not budget or budget.get("configured") is False:
        return None
    history = [{"at": _moment(e.get("set_at")),
                "text": f"Added {_usd(e['amount'])} (balance {_usd(e['balance'])})" if e.get("kind") == "topup"
                else f"Balance set to {_usd(e['amount'])}"}
               for e in budget.get("history") or []]
    if budget.get("remaining") is None:
        return {"status": UNKNOWN, "message": f"OpenAI usage unavailable ({budget.get('error') or 'no data'})",
                "remaining": None, "spent": None, "since": None, "starting": None, "share": None, "text": None,
                "as_of": None, "note": None, "history": history}
    starting = budget.get("starting") or 0
    share = max(0.0, min(1.0, budget["remaining"] / starting)) if starting > 0 else 0.0
    note = None
    if budget.get("stale"):
        note = f"The last update failed ({budget.get('error') or 'error'}), so these figures are older."
    return {"status": BAD if budget.get("low") else OK, "message": None,
            "remaining": _usd(budget["remaining"]), "spent": _usd(budget.get("spent") or 0), "since": budget.get("since"),
            "starting": _usd(starting), "share": round(share, 3),
            "text": f"{round(share * 1000) / 10:g}% of the entered balance left. An estimate from OpenAI’s cost report.",
            "as_of": _moment(budget.get("as_of")),
            "note": note, "history": history}


def backups_line(attention, known):
    """One line that links to the Backups page; ``attention`` is status_cards.attention."""
    trouble = [i for i in attention if i["key"] in ("backups", "uploads")]
    if trouble:
        return {"status": trouble[0]["severity"], "text": ". ".join(i["text"] for i in trouble), "link": "/system/backups"}
    if not known:
        return {"status": UNKNOWN, "text": "Backups could not be read", "link": "/system/backups"}
    return {"status": OK, "text": "Backups are up to date", "link": "/system/backups"}


def watchdog_line(seen, known):
    if seen:
        return {"status": seen["severity"], "text": seen["text"], "link": "/system/watchdog"}
    if not known:
        return {"status": UNKNOWN, "text": "The Watchdog could not be read", "link": "/system/watchdog"}
    return {"status": OK, "text": "The Watchdog sees nothing wrong", "link": "/system/watchdog"}


def verdict(items, unavailable):
    """The first line of the page. ``items`` are what needs attention, worst first."""
    missing = [word for key, word in (("status", "TravelNet"), ("server", "the Pi"), ("watchdog", "the Watchdog"),
                                      ("backups", "the backups"), ("database", "the database")) if key in unavailable]
    unread = f"Could not read {', '.join(missing)}." if missing else None
    if items:
        worst = BAD if any(i["severity"] == BAD for i in items) else WARN
        title = "Something is wrong" if worst == BAD else "Working, with something to look at"
        count = f"{_plural(len(items), 'thing')} {'needs' if len(items) == 1 else 'need'} a look."
        return {"status": worst, "title": title, "text": f"{count} {unread}" if unread else count}
    if unread:
        return {"status": UNKNOWN, "title": "Not everything could be checked", "text": unread}
    return {"status": OK, "title": "Everything is working", "text": "Nothing needs a look."}


# ── The Compute PC ───────────────────────────────────────────────────────────

FRESH_MINUTES = 20      # a guard report newer than this describes the PC now (it reports every 10 min)
REASON = {"hard_limit": "24 h limit after a TravelNet wake", "grace": "grace period: the boot was not a TravelNet wake",
          "lease": "lease", "shutdown_requested": "shutdown requested"}
# A wake or shutdown in progress: what the client watches for, how long it usually takes and what to say.
TRANSITIONS = {
    "wake": {"target": "on", "expected_s": 60, "limit_s": 300, "label": "Waking the PC", "usual": "usually about a minute",
             "late": "The PC is still not reachable after {clock}. It may be off at the wall, or WSL did not start."},
    "shutdown": {"target": "off", "expected_s": 20, "limit_s": 180, "label": "Shutting down", "usual": "usually under 30 s",
                 "late": "The PC still looks on after {clock}. Check it, or try Shut down again."},
    # No SSH route reached the PC: TravelNet recorded the request and the PC's power guard carries it out.
    "shutdown_requested": {"target": "off", "expected_s": 300, "limit_s": 900, "label": "Shutdown requested",
                           "usual": "no SSH route reached the PC; its power guard turns it off at its next check, within 10 min",
                           "late": "The power guard has not reported turning the PC off after {clock}. Someone may be "
                                   "signed in at the PC, or the guard is not running."},
}


def duration(seconds):
    mins = max(0, int(seconds / 60 + 0.5))
    if mins < 60:
        return f"{mins} min"
    h, m = divmod(mins, 60)
    if h < 48:
        return f"{h} h {m} min" if m else f"{h} h"
    return f"{h // 24} d {h % 24} h"


def compute(state, now):
    """The Compute PC from /api/compute/state: {lease, ssh_reachable, ssh_polling, ssh_changed_at, probe, heartbeat, error}."""
    t = now.timestamp()
    hb = state.get("heartbeat") or None
    lease = state.get("lease") or {}
    hb_at = _epoch(hb.get("at")) if hb else None
    requested = _epoch(lease.get("shutdown_requested_at"))
    # A recent guard report means the PC is on, unless a shutdown was requested after it, or TravelNet saw the PC become
    # unreachable after it (turned off at home).
    off_times = []
    if state.get("ssh_polling") is True and state.get("ssh_reachable") is False:
        off_times.append(_epoch(state.get("ssh_changed_at")))
    # TravelNet's live look at the PC's SSH ports. "stable" means the last two readings agree.
    probe = state.get("probe") if (state.get("probe") or {}).get("stable") is True else None
    if probe and probe.get("open") is False:
        off_times.append(_epoch(probe.get("changed_at")))
    went_off = max((x for x in off_times if x is not None), default=None)
    recent = hb_at is not None and t - hb_at <= FRESH_MINUTES * 60
    # The guard's own report that it is turning the PC off: the report then no longer means "on".
    guard_off = bool(recent and hb.get("action") == "shutdown"
                     and (hb.get("mode") == "live" or hb.get("reason") == "shutdown_requested"))
    fresh = bool(recent and not guard_off and not (requested is not None and requested > hb_at)
                 and not (went_off is not None and went_off > hb_at))
    on = state.get("ssh_reachable") is True or bool(probe and probe.get("wsl") is True) or fresh
    status = "on" if on else ("unknown" if state.get("error") and not hb else "off")

    lease_until = _epoch(lease.get("lease_until"))
    has_lease = lease_until is not None and lease_until > t
    reason = lease.get("lease_reason")

    deadline = None
    if on and fresh and hb.get("situation") == "person_signed_in":
        deadline = {"text": "No automatic shutdown while someone is signed in at the PC", "at": None, "note": None,
                    "status": None}
    elif on and fresh and _epoch(hb.get("deadline")) is not None:
        until = _epoch(hb["deadline"])
        left = until - t
        why = REASON.get(hb.get("reason")) or hb.get("reason") or "limit"
        if hb.get("reason") == "lease" and reason:
            why = f"lease: {reason}"
        shadow = hb.get("mode") != "live"
        if left > 0:
            start = "Would shut down (shadow mode)" if shadow else "Shuts down"
            deadline = {"text": f"{start} in {duration(left)}, at", "at": _moment(until), "note": why,
                        "status": WARN if left <= 3600 and not shadow else None}
        else:
            text = "Past the deadline; live mode would have shut it down" if shadow else "Past its deadline"
            deadline = {"text": text, "at": None, "note": why, "status": None if shadow else WARN}

    # One shutdown line only: the guard's deadline already accounts for the lease.
    lease_line = None
    if not deadline:
        if has_lease:
            note = f"{duration(lease_until - t)} left" + (f": {reason}" if reason else "")
            lease_line = {"text": "Kept on until", "at": _moment(lease_until), "note": note}
        else:
            lease_line = {"text": "No lease", "at": None, "note": None}

    guard = "Not reporting yet"
    if hb:
        guard = "Live" if hb.get("mode") == "live" else "Shadow"
        if hb.get("guard_version"):
            guard += f" · v{hb['guard_version']}"
        if not fresh and hb_at is not None:
            guard += f" · last report {duration(t - hb_at)} ago"

    hint = "Keep on sets a lease: the PC stays on until it ends (the power guard waits for it)." if on else \
        "Keep on only sets a lease. It does not turn the PC on: press Wake as well (in either order)."
    return {"status": status, "status_text": {"on": "On", "off": "Off", "unknown": "Unknown"}[status],
            "tone": {"on": OK, "off": UNKNOWN, "unknown": WARN}[status], "woken_at": _moment(lease.get("woken_at")),
            "guard": guard, "deadline": deadline, "lease": lease_line, "has_lease": has_lease,
            "max_lease_hours": lease.get("lease_max_hours") or 168, "can_wake": status != "on",
            "can_shutdown": status == "on", "guard_off": guard_off, "hint": hint, "error": state.get("error") or None,
            "transitions": TRANSITIONS}


# ── Jobs ─────────────────────────────────────────────────────────────────────

GROUPS = (("frequent", "Frequent"), ("daily", "Daily"), ("scheduled", "Scheduled"), ("manual", "Manual only"))
MANUAL_SHOWS = 30 * 60              # how long a manual run's result is the job's state
AUTO_SHOWS = 7 * 24 * 60 * 60       # and a scheduled run's
_RESULT = {"COMPLETED": (OK, "Completed"), "FAILED": (BAD, "Failed"), "CRASHED": (BAD, "Failed")}


def _group(schedule):
    if not schedule.get("cron"):
        return "manual"
    if schedule.get("is_daily"):
        return "daily"
    return "frequent" if str(schedule.get("label") or "").startswith("Every") else "scheduled"


def _until(epoch, now):
    if not epoch:
        return None
    mins = round((epoch - now.timestamp()) / 60)
    if mins < 0:
        return "overdue"
    if mins < 60:
        return f"in {mins}m"
    h, m = divmod(mins, 60)
    if h < 24:
        return f"in {h}h {m}m" if m else f"in {h}h"
    return f"in {h // 24}d"


def _job(dep, now):
    t = now.timestamp()
    auto, manual = dep.get("last_auto_run"), dep.get("last_manual_run")

    def started(run):
        return _epoch((run or {}).get("start_time_iso")) or 0

    # A recent manual result is the job's state, else a recent scheduled one.
    shown, result = None, None
    for run, window, kind in ((manual, MANUAL_SHOWS, "manual"), (auto, AUTO_SHOWS, "scheduled")):
        if started(run) and t - started(run) < window and str(run.get("state_type")).upper() in _RESULT:
            shown, result = (run, kind), _RESULT[str(run["state_type"]).upper()]
            break
    if shown:
        run, kind = shown
    else:
        run, kind = (manual, "manual") if manual and started(manual) >= started(auto) else (auto, "scheduled")
    paused = bool(dep.get("paused"))
    schedule = dep.get("schedule") or {}
    if result:
        status, label = result
    elif paused:
        status, label = WARN, "Paused"
    else:
        status, label = UNKNOWN, "Scheduled" if schedule.get("cron") else "Manual"
    last = None
    if run and run.get("start_time_iso"):
        last = {"at": _moment(run["start_time_iso"]), "ago": _ago(run["start_time_iso"], now),
                "duration": run.get("duration_human"), "kind": kind,
                "label": "Last manual run" if kind == "manual" else "Last scheduled run"}
    return {"id": dep["id"], "name": dep.get("name") or "", "description": dep.get("description") or None,
            "paused": paused, "status": status, "status_label": label, "group": _group(schedule),
            "schedule": schedule.get("label") or schedule.get("cron"), "timezone": schedule.get("timezone"),
            "next_at": _moment(schedule.get("next_run_epoch")), "next_in": _until(schedule.get("next_run_epoch"), now),
            "last_run": last, "run_id": (run or {}).get("flow_run_id"), "can_run": not paused}


def jobs(deployments, now):
    """``deployments`` is the list behind /api/prefect/deployments, or None when Prefect could not be asked."""
    if deployments is None:
        return {"line": {"status": UNKNOWN, "text": "The scheduler could not be read", "link": None}, "groups": []}
    every = [_job(d, now) for d in deployments]
    groups = []
    for key, label in GROUPS:
        rows = [j for j in every if j["group"] == key]
        if key == "manual":
            rows.sort(key=lambda j: j["name"].lower())
        else:
            rows.sort(key=lambda j: (j["next_at"] or "~", j["name"]))
        if rows:
            groups.append({"key": key, "label": label, "jobs": rows})
    failed = [j["name"] for j in every if j["status"] == BAD]
    if failed:
        text = f"{_plural(len(failed), 'job')} failed lately: {', '.join(failed[:3])}"
        text += f" and {len(failed) - 3} more" if len(failed) > 3 else ""
        line = {"status": BAD, "text": text, "link": None}
    else:
        line = {"status": OK, "text": f"No job has failed lately, of {len(every)}", "link": None}
    return {"line": line, "groups": groups}


def _seconds(total):
    if not total:
        return None
    total = round(total)
    h, m, s = total // 3600, total % 3600 // 60, total % 60
    if h:
        return f"{h}h {m}m {s}s"
    return f"{m}m {s}s" if m else f"{s}s"


def job_run(run):
    """One run, as /api/prefect/flow-run/<id> answers it."""
    state = run.get("state") or {}
    kind = str(state.get("type") or "").upper()
    status = {"COMPLETED": OK, "FAILED": BAD, "CRASHED": BAD, "RUNNING": WARN, "PENDING": WARN}.get(kind, UNKNOWN)
    result = run.get("result")
    if isinstance(result, str):
        try:
            result = json.loads(result)
        except ValueError:
            pass
    if result is not None and not isinstance(result, str):
        result = json.dumps(result, indent=2)
    return {"status": status, "status_label": state.get("name") or kind.title() or "—",
            "done": kind in ("COMPLETED", "FAILED", "CRASHED", "CANCELLED"),
            "kind_label": "Scheduled run" if run.get("auto_scheduled") else "Manual run",
            "started_at": _moment(run.get("start_time")), "duration": _seconds(run.get("total_run_time")),
            "result": result, "ui_url": run.get("prefect_ui_url")}


# ── The log digest ───────────────────────────────────────────────────────────

def digest(rows, pending):
    """``rows`` are log_digest, newest first; ``pending`` the warnings not yet sent in a digest (None if unknown)."""
    def status(level):
        return BAD if level in ("ERROR", "CRITICAL") else WARN if level == "WARNING" else None

    out = [{"id": r.get("id"), "at": _moment(r.get("ts")), "level": r.get("level") or "—",
            "status": status(r.get("level")), "logger": r.get("logger") or "—",
            "message": (r.get("message") or "—")[:160]} for r in rows]
    if pending:
        line = {"status": WARN, "text": f"{_plural(pending, 'warning')} waiting for the next digest", "link": None}
    elif pending is None:
        line = {"status": UNKNOWN, "text": "The number waiting could not be read", "link": None}
    else:
        line = {"status": OK, "text": "Nothing is waiting for the next digest", "link": None}
    return {"line": line, "rows": out, "empty_text": "No log digest entries."}
