"""What the Watchdog page says: the verdict, the nine checks, incidents, what it did by itself, and its own health.

The Watchdog is a separate small computer. This module reads it with the read-only key, keeps the last good answer, and
writes every sentence, so that each client shows the same page. Nothing here can change anything on the Watchdog.

An answer never holds a network address, a file path, an email address or a key: ``clean`` is applied to every text
that comes from the Watchdog.
"""
import json
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor

from status_cards import BAD, OK, UNKNOWN, WARN, _ago, _epoch, _moment, _plural

RANGES = (6, 24, 72, 336)       # hours the uptime strips can show
CELLS = 48
KEPT_SECONDS = 10               # one answer is shared by everyone asking within this time
SAVE_EVERY_SECONDS = 60         # the saved copy is written at most this often
STOPPED_AFTER = 300             # seconds without a check (they run about once a minute)
SILENT_AFTER = 300              # seconds without a heartbeat in TravelNet
MAX_INCIDENTS, MAX_ACTIONS, MAX_LISTED = 300, 300, 30

# Each part and the Watchdog route it comes from. Only the first one is needed for a page.
PARTS = {"status": "/status", "history": f"/history?hours={max(RANGES)}", "incidents": f"/incidents?n={MAX_INCIDENTS}",
         "own": "/self", "actions": f"/actions/log?n={MAX_ACTIONS}", "settings": "/settings"}
PART_NAMES = {"history": "uptime", "incidents": "older incidents", "own": "the Watchdog Pi's own health",
              "actions": "action history", "settings": "settings"}

CHECKS = (("internet", "Internet"), ("lan", "Home network"), ("tailscale", "Tailscale"), ("api", "TravelNet API"),
          ("shelly", "Smart plug"), ("cloudflare", "Cloudflare"), ("prefect", "Prefect"),
          ("ssh_tailscale", "SSH over Tailscale"), ("ssh_lan", "SSH at home"))
CHECK_NAMES = dict(CHECKS)
SIGNALS = {**CHECK_NAMES, "ssh": "SSH"}
HOST_FACTS = {"storage_trouble": "the TravelNet Pi had storage trouble", "overloaded": "the TravelNet Pi was overloaded"}
STREAMS = {"location_overland": "Location, Overland", "location_shortcuts": "Location, Shortcuts", "health": "Health",
           "workouts": "Workouts", "transactions": "Transactions", "fx_rates": "Exchange rates"}
ACTIONS = {"restart-docker": "Restart Docker stack", "rebuild-docker": "Rebuild Docker stack",
           "reboot-travelnet": "Reboot TravelNet Pi", "power-cycle": "Power cycle TravelNet Pi",
           "wake-pc": "Wake the Compute PC", "shutdown-pc": "Shut down the Compute PC"}
MODES = (("ACTION_MODE", "action_mode", "Recovery actions"), ("CONTAINER_RECOVERY", "container_recovery", "Container recovery"),
         ("COORDINATOR", "coordinator", "One action at a time"), ("APPROVALS", "approvals", "Phone approvals"))
_SPELL = {"api": "API", "ssh": "SSH", "ttl": "TTL", "pc": "PC", "docker": "Docker", "xcheck": "cross-check"}

_HIDE = re.compile(r"""https?://\S+ | [\w.+-]+@[\w-]+\.[\w.-]+ | \b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b
                       | \b(?:[0-9a-f]{1,4}:){3,}[0-9a-f:]* | \b[0-9a-f:]*::[0-9a-f:]+ | \b[\w.-]+\.ts\.net\b | (?<![\w.])/(?:[\w.-]+/)+[\w.-]*""", re.X | re.I)


def clean(text):
    """A text from the Watchdog without addresses, paths or logins."""
    return _HIDE.sub("(hidden)", str(text or "")).strip()


# ── Reading it ───────────────────────────────────────────────────────────────

class Source:
    """``get(path)`` returns the Watchdog's JSON and raises when it cannot be read. ``path`` is the saved copy."""

    def __init__(self, get, path):
        self.get, self.path = get, path
        self._lock = threading.Lock()
        self._kept, self._saved_at = None, 0.0

    def read(self, now):
        """{parts, at, live, missing}: the newest answer, or the saved one (live False), or parts None."""
        with self._lock:
            if self._kept and time.monotonic() - self._kept["read"] < KEPT_SECONDS:
                return self._kept["answer"]
            answer = self._fetch(now)
            self._kept = {"read": time.monotonic(), "answer": answer}
            return answer

    def _fetch(self, now):
        with ThreadPoolExecutor(max_workers=len(PARTS)) as pool:
            futures = {name: pool.submit(self.get, path) for name, path in PARTS.items()}
        parts, missing = {}, []
        for name, future in futures.items():
            try:
                parts[name] = future.result()
                if not isinstance(parts[name], dict):
                    raise ValueError("not an answer")
            except Exception:
                parts[name] = None
                missing.append(name)
        if parts["status"] is None or not parts["status"].get("checks"):
            saved = self._load()
            return {"parts": saved and saved["parts"], "at": saved and saved["at"], "live": False, "missing": ["watchdog"]}
        answer = {"parts": parts, "at": now.timestamp(), "live": True, "missing": missing}
        self._save(answer)
        return answer

    def _load(self):
        try:
            with open(self.path) as f:
                saved = json.load(f)
            return saved if saved["parts"]["status"]["checks"] and isinstance(saved["at"], (int, float)) else None
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def _save(self, answer):
        if time.monotonic() - self._saved_at < SAVE_EVERY_SECONDS and self._saved_at:
            return
        try:
            temporary = f"{self.path}.{os.getpid()}.tmp"
            with open(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
                json.dump({"at": answer["at"], "parts": answer["parts"]}, f)
            os.replace(temporary, self.path)
            self._saved_at = time.monotonic()
        except OSError:
            pass                # no saved copy is better than no page


# ── Words for lengths of time ────────────────────────────────────────────────

def _length(seconds):
    """ "40 s", "5 min", "3 h 20 min", "2 d 4 h"."""
    s = max(0, int(seconds))
    if s < 90:
        return f"{s} s"
    if s < 3600:
        return f"{round(s / 60)} min"
    if s < 2 * 86400:
        h, m = divmod(round(s / 60), 60)
        return f"{h} h {m} min" if m else f"{h} h"
    d, h = divmod(round(s / 3600), 24)
    return f"{d} d {h} h" if h else f"{d} d"


def _since(ts, now):
    """How long ago, to the second for the last minute and a half."""
    at = _epoch(ts)
    if at is None:
        return "at an unknown time"
    return f"{_length(now.timestamp() - at)} ago"


def _and(words):
    return words[0] if len(words) == 1 else f"{', '.join(words[:-1])} and {words[-1]}"


# ── The verdict ──────────────────────────────────────────────────────────────

def failing(status):
    return [label for key, label in CHECKS if ((status.get("checks") or {}).get(key) or {}).get("ok") is False]


def stopped(status, now):
    """Has the Watchdog stopped running its checks? Not known counts as no."""
    at = _epoch(status.get("last_check_at") or status.get("timestamp"))
    return at is not None and now.timestamp() - at > STOPPED_AFTER


def silent(heartbeat, now):
    """Has TravelNet heard nothing from the Watchdog lately?"""
    at = _epoch(heartbeat)
    return at is None or now.timestamp() - at > SILENT_AFTER


def _troubles(status):
    out = []
    names = failing(status)
    if names:
        out.append(f"{_and(names)} {'is' if len(names) == 1 else 'are'} failing")
    late = [s["label"] for s in data_ages(status) if s["status"] == WARN]
    if late:
        out.append(f"new data is late for {_and(late)}")
    host = status.get("host") or {}
    if host.get("storage_trouble"):
        out.append("the TravelNet Pi has storage trouble")
    if host.get("overloaded"):
        out.append("the TravelNet Pi is overloaded")
    if (status.get("xcheck") or {}).get("disagreements"):
        out.append("it sees a problem the TravelNet Pi does not report")
    if any(c["status"] != OK for c in certificates(status)):
        out.append("a certificate needs renewing")
    return out


def _live_verdict(status, now):
    checked = _since(status.get("last_check_at"), now)
    if stopped(status, now):
        return WARN, "The Watchdog’s checks have stopped", f"It still answers, but its last check was {checked}."
    if status.get("maintenance_mode"):
        until = _epoch(status.get("maintenance_until"))
        left = f" for another {_length(until - now.timestamp())}" if until and until > now.timestamp() else ""
        return WARN, "Paused for maintenance", f"It counts no failures and recovers nothing{left}."
    opened = (status.get("incidents") or {}).get("open")
    names = failing(status)
    if opened:
        what = [SIGNALS.get(s, _name(s)) for s in opened.get("signals") or []]
        return BAD, "Something is down", f"{_and(what) if what else 'A check'} failing for {_since(opened.get('start'), now)[:-4]}."
    troubles = _troubles(status)
    if troubles:
        text = "; ".join(troubles)
        return (BAD if names else WARN), "Needs a look", f"{text[:1].upper()}{text[1:]}."
    return OK, "Everything it watches is working", f"Checked {checked}."


def verdict(got, heartbeat, now, heartbeat_known=True):
    """{state, status, title, text}. ``state`` is live, stopped, unreachable (it still checks in) or silent."""
    if got["live"]:
        status = got["parts"]["status"]
        word, title, text = _live_verdict(status, now)
        return {"state": "stopped" if stopped(status, now) else "live", "status": word, "title": title, "text": text}
    saved = f" Below is its last answer, from {_since(got['at'], now)}." if got["parts"] else " There is no saved answer to show."
    if not heartbeat_known:
        return {"state": "unreachable", "status": WARN, "title": "Can’t read the Watchdog",
                "text": f"TravelNet could not say when it last checked in either.{saved}"}
    if silent(heartbeat, now):
        last = "It has never checked in." if _epoch(heartbeat) is None else f"It last checked in {_since(heartbeat, now)}."
        return {"state": "silent", "status": BAD, "title": "The Watchdog is not responding, so nothing is guarding TravelNet",
                "text": last + saved}
    return {"state": "unreachable", "status": WARN, "title": "Can’t read the Watchdog, but it is still checking in",
            "text": f"It checked in {_since(heartbeat, now)}.{saved}"}


# ── The parts of the page ────────────────────────────────────────────────────

def _strip(events, key, start, end):
    """One word per cell (ok, bad or unknown; bad if it failed at any point in the cell) and the share of time it was up."""
    mine = sorted((e for e in events if e.get("s") == key and isinstance(e.get("ok"), bool)), key=lambda e: e["t"])
    width = (end - start) / CELLS
    before = [e for e in mine if e["t"] <= start]
    state, at, down, known = (before[-1]["ok"] if before else None), start, 0.0, 0.0
    cells = [None] * CELLS

    def fill(state, a, b):
        if state is None or b <= a:
            return
        for i in range(int((a - start) / width), min(CELLS - 1, int((b - start) / width - 1e-9)) + 1):
            cells[i] = BAD if not state or cells[i] == BAD else OK

    for e in [*(e for e in mine if start < e["t"] < end), {"t": end, "ok": None}]:
        fill(state, at, e["t"])
        if state is not None:
            known += e["t"] - at
            down += 0 if state else e["t"] - at
        state, at = e["ok"], e["t"]
    return [c or UNKNOWN for c in cells], (None if known <= 0 else 100 * (1 - down / known))


def _percent(share):
    """Never rounded up to 100 when it was down for a moment."""
    if share >= 100:
        return "100% up"
    return f"{min(share, 99.99):.2f}% up" if share > 99.9 else f"{share:.1f}% up"


def checks(status, history, hours):
    """Failing ones first, then in the usual order."""
    rows = []
    for key, label in CHECKS:
        got = (status.get("checks") or {}).get(key) or {}
        word = OK if got.get("ok") is True else BAD if got.get("ok") is False else UNKNOWN
        cells, up = [], None
        if history:
            end = history["now"]
            cells, up = _strip(history.get("events") or [], key, end - hours * 3600, end)
        detail = clean(got.get("detail"))
        rows.append({"key": key, "label": label, "status": word,
                     "status_label": {OK: "Working", BAD: "Failing", UNKNOWN: "Not known"}[word],
                     "detail": detail if detail and detail.lower() != "ok" and word != OK else None,
                     "cells": cells, "uptime": None if up is None else _percent(up)})
    return sorted(rows, key=lambda r: r["status"] != BAD)


def _name(key):
    words = str(key or "").replace("-", "_").split("_")
    text = " ".join(_SPELL.get(w.lower(), w.lower()) for w in words if w)
    return clean(text[:1].upper() + text[1:])


def _action(key):
    """An action's usual name; one started with a button is stored as "manual: its-key"."""
    by_hand = str(key or "").startswith("manual: ")
    key = str(key or "").removeprefix("manual: ")
    return ACTIONS.get(key, ACTIONS.get(key.replace("_", "-"), _name(key))) + (" (by hand)" if by_hand else "")


def _incident(i, now, is_open=False):
    seconds = now.timestamp() - i["start"] if is_open else i.get("duration_s")
    facts = []
    if i.get("max_failures"):
        facts.append("1 failed check" if i["max_failures"] == 1 else f"Up to {i['max_failures']} failed checks in a row")
    facts += [HOST_FACTS.get(h, _name(h)) for h in i.get("host") or []]
    if i.get("restarted"):
        facts.append("the Watchdog restarted during it")
    if i.get("clock_suspect"):
        facts.append("the clock jumped, so the length may be wrong")
    names = [SIGNALS.get(s, _name(s)) for s in i.get("signals") or []]
    return {"key": str(int(i["start"])), "signals": list(i.get("signals") or []),
            "title": _and(names) if names else "Unknown cause", "started_at": _moment(i["start"]),
            "ended_at": None if is_open else _moment(i.get("end")),
            "length": "Length not known" if seconds is None else f"{'Going on for' if is_open else 'Lasted'} {_length(seconds)}",
            "facts": facts,
            "actions": [{"at": _moment(a.get("at")), "text": _action(a.get("action"))} for a in i.get("actions") or []]}


def incidents(status, older, now):
    known = status.get("incidents") or {}
    rows = [i for i in ((older or {}).get("incidents") or known.get("recent") or []) if i.get("start")]
    rows.sort(key=lambda i: i["start"], reverse=True)
    lengths = [i["duration_s"] for i in rows if i.get("duration_s") is not None]
    week = sum(1 for i in rows if i["start"] > now.timestamp() - 7 * 86400)
    counts = {}
    for i in rows:
        for s in i.get("signals") or []:
            counts[s] = counts.get(s, 0) + 1
    summary = "No incident has been recorded."
    if rows:
        summary = f"{_plural(len(rows), 'incident')} recorded, {week} in the last 7 days."
        if lengths:
            summary += f" The longest lasted {_length(max(lengths))}, the average {_length(sum(lengths) / len(lengths))}."
    opened = known.get("open")
    return {"open": _incident(opened, now, True) if opened and opened.get("start") else None, "summary": summary,
            "filters": [{"key": "all", "label": "All", "count": len(rows)},
                        *({"key": k, "label": SIGNALS.get(k, _name(k)), "count": n}
                          for k, n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])))] if rows else [],
            "items": [_incident(i, now) for i in rows]}


def recovery(status, now):
    """What it may do by itself, and what it has done or is waiting for: rows of {key, label, status, text}."""
    rows = []

    def add(key, label, word, text):
        rows.append({"key": key, "label": label, "status": word, "text": text})

    modes = [(label, status.get(field) if isinstance(status.get(field), str) else (status.get(field) or {}).get("mode"))
             for _, field, label in MODES]
    off = [label for label, mode in modes if mode != "live"]
    add("modes", "Automatic modes", WARN if off else OK,
        "All live" if not off else f"Not live: {_and(off)}. The Watchdog only records what it would have done")
    c = status.get("coordinator") or {}
    flight, settling = c.get("in_flight"), c.get("settling")
    done = [r for r in c.get("recent") or [] if r.get("action")]
    if flight:
        add("running", "Running now", WARN, f"{_action(flight.get('action'))} {clean(flight.get('target'))}".strip())
    elif settling:
        add("running", "Running now", WARN, f"Waiting {_length(settling.get('seconds_left') or 0)} for the TravelNet Pi to settle")
    else:
        add("running", "Running now", OK, "Nothing")
    for n, r in enumerate(reversed(done[-5:])):
        end = {True: "Worked", False: "Failed"}.get(r.get("ok"), "Still running")
        add(f"recent-{n}", f"{_action(r['action'])} {clean(r.get('target'))}".strip(), BAD if r.get("ok") is False else OK,
            f"{end}, {_length(r.get('ago_s') or 0)} ago")
    b = status.get("container_recovery") or {}
    down, restarts = b.get("tracking") or {}, b.get("restarts") or {}
    text = "Every container it tracks is up" if not down else "; ".join(
        f"{clean(k)} down for {_length((v or {}).get('down_for_s') or 0)}" for k, v in sorted(down.items()))
    if restarts:
        text += f". Restarted lately: {', '.join(f'{clean(k)} {n} times' if n != 1 else f'{clean(k)} once' for k, n in sorted(restarts.items()))}"
    add("containers", "Containers", BAD if down else OK, text)
    waiting = [p for p in (status.get("approvals") or {}).get("pending") or [] if p.get("status") == "pending"]
    add("approvals", "Waiting for your approval", WARN if waiting else OK, "Nothing" if not waiting else "; ".join(
        f"{_action(p.get('action'))} {clean(p.get('target'))}".strip() + f", for another {_length(p.get('expires_in_s') or 0)}" for p in waiting))
    x = status.get("xcheck") or {}
    if not x.get("available"):
        add("crosscheck", "Second opinion on the Pi", UNKNOWN, "The comparison has not run yet")
    elif x.get("disagreements"):
        add("crosscheck", "Second opinion on the Pi", WARN,
            f"The Watchdog sees what the TravelNet Pi does not report: {', '.join(clean(d) for d in x['disagreements'])}")
    else:
        seen = [clean(s) for s in x.get("seen") or []]
        add("crosscheck", "Second opinion on the Pi", OK, "Both see the same" + (f": {', '.join(seen)}" if seen else ", no problems"))
    last = status.get("last_action") or {}
    if last.get("name"):
        end = "running" if last.get("running") else "worked" if last.get("success") else "failed"
        add("manual", "Last button pressed", OK if end != "failed" else BAD,
            f"{_action(last['name'])}, {end}, {_since(last.get('started_at'), now)}")
    return rows


def _figure(key, label, value, share, warn_at, bad_at):
    word = UNKNOWN if share is None else BAD if share >= bad_at else WARN if share >= warn_at else OK
    return {"key": key, "label": label, "value": value, "share": None if share is None else round(min(max(share, 0), 100) / 100, 3), "status": word}


def host(status, history, now):
    """The TravelNet Pi as the Watchdog sees it, or None before the first reading."""
    h = status.get("host") or {}
    if not h.get("known"):
        return None
    m = h.get("metrics") or {}
    load = 100 * m["load1"] / m["cpus"] if m.get("load1") is not None and m.get("cpus") else None
    problems = []
    if h.get("storage_trouble"):
        problems.append("Storage trouble")
    if h.get("overloaded"):
        problems.append("Overloaded")
    problems += [_name(k) for k in h.get("alert_keys") or []]
    problems += [f"Its own check crashed: {_name(k)}" for k in h.get("crashed_checks") or []]
    series = (history or {}).get("series") or {}
    times = series.get("t") or []
    trend = None
    if len(times) > 1:
        whole = lambda values: [None if v is None else round(v) for v in values]
        trend = {"text": f"Last {_length(times[-1] - times[0])}", "load": whole(series.get("load_pct") or []),
                 "memory": whole(series.get("mem_pct") or [])}
    part = lambda key: None if m.get(key) is None else f"{round(m[key])}%"
    return {"read": f"Read {_since(h.get('polled_at'), now)}", "problems": problems, "trend": trend, "figures": [
        _figure("load", "Processor load", None if load is None else f"{m['load1']} of {m['cpus']} cores", load, 70, 100),
        _figure("memory", "Memory", part("mem_pct"), m.get("mem_pct"), 80, 92),
        _figure("swap", "Swap", part("swap_pct"), m.get("swap_pct"), 30, 70)]}


def data_ages(status):
    """The newest record of each data stream against how old it may get."""
    rows = []
    for key, s in ((status.get("data") or {}).get("streams") or {}).items():
        age, limit = s.get("age_s"), s.get("limit_h")
        share = age / (limit * 3600) if age is not None and limit else None
        rows.append({"key": key, "label": STREAMS.get(key, _name(key)),
                     "value": "No data" if age is None else _length(age),
                     "limit": f"up to {_length(limit * 3600)}" if limit else None,
                     "share": None if share is None else round(min(share, 1), 3),
                     "status": UNKNOWN if share is None else WARN if share > 1 else OK})
    return rows


def certificates(status):
    return [{"name": clean(c.get("name")),
             "status": {"ok": OK, "warn": WARN, "critical": BAD, "expired": BAD}.get(c.get("status"), UNKNOWN),
             "text": "Expiry not known" if c.get("days_remaining") is None else
                     f"{_plural(c['days_remaining'], 'day')} left" if c["days_remaining"] >= 0 else "Expired",
             "expires": c.get("expiry_date")} for c in status.get("certs") or []]


def own_health(s):
    """The Watchdog's own computer, or None when it could not be read."""
    if not s:
        return None
    rows = []

    def add(key, label, value, word=OK):
        rows.append({"key": key, "label": label, "value": value, "status": word})

    power = s.get("throttled") or {}
    now_low, was_low = power.get("undervoltage_now"), power.get("undervoltage_occurred")
    if power:
        add("power", "Power", "Too low now" if now_low else "Was too low since it started" if was_low else "Good",
            BAD if now_low else WARN if was_low else OK)
    if s.get("temp_c") is not None:
        add("temperature", "Temperature", f"{s['temp_c']:.0f} °C", BAD if s["temp_c"] >= 80 else WARN if s["temp_c"] >= 70 else OK)
    if (s.get("disk") or {}).get("used_pct") is not None:
        used = s["disk"]["used_pct"]
        add("disk", "SD card used", f"{used:.0f}%", BAD if used >= 95 else WARN if used >= 85 else OK)
    if s.get("mem_pct") is not None:
        add("memory", "Memory used", f"{s['mem_pct']:.0f}%", WARN if s["mem_pct"] >= 85 else OK)
    if s.get("ntp_synced") is not None:
        add("clock", "Clock", "In sync" if s["ntp_synced"] else "Not in sync", OK if s["ntp_synced"] else WARN)
    if s.get("uptime_s") is not None:
        add("uptime", "Computer running for", _length(s["uptime_s"]))
    if s.get("process_uptime_s") is not None:
        add("program", "Watchdog running for", _length(s["process_uptime_s"]))
    if s.get("version"):
        add("version", "Version", clean(s["version"]))
    return rows


def _who(via):
    """Who asked, without the login itself."""
    v = str(via or "")
    return "You, signed in by Tailscale" if v.startswith("tailscale:") else "TravelNet or a script" if v == "token" else "The Watchdog"


def action_history(got):
    """Requests to the Watchdog, newest first. The same thing many times in a row is one row with a count, because the
    TravelNet Pi pauses the Watchdog before each of its own restarts."""
    if not got:
        return None
    rows = []
    for e in sorted(got.get("entries") or [], key=lambda e: e.get("t") or 0, reverse=True):
        if e.get("event") == "maintenance":
            text, result = {"on": "Paused for maintenance", "forced": "Paused for maintenance, forced"}.get(
                e.get("status"), "Maintenance ended"), None
        else:
            text, result = _action(e.get("name")), {
                "started": "Started", "ok": "Worked", "failed": "Failed", "refused": "Refused"}.get(e.get("status"), _name(e.get("status")))
        who = _who(e.get("via"))
        if rows and (rows[-1]["text"], rows[-1]["result"], rows[-1]["who"]) == (text, result, who):
            rows[-1]["count"] += 1
            rows[-1]["first_at"] = _moment(e.get("t"))
        else:
            rows.append({"text": text, "result": result, "who": who, "count": 1, "at": _moment(e.get("t")),
                         "first_at": _moment(e.get("t")), "status": BAD if e.get("status") == "failed" else OK})
    return rows[:MAX_LISTED]


def settings(got):
    if not got:
        return None

    def show(name, v):
        if isinstance(v, bool):
            return "Yes" if v else "No"
        if isinstance(v, dict):
            return ", ".join(f"{STREAMS.get(k, _name(k)).replace(',', '')}: {x}" for k, x in v.items())
        if isinstance(v, (list, tuple)):
            return ", ".join(clean(x) for x in v)
        if name.endswith("_SECONDS") and isinstance(v, (int, float)):
            return _length(v)
        return clean(v)

    def label(name):
        return _name(name.removesuffix("_SECONDS"))
    return [{"key": k.lower(), "label": label(k), "value": show(k, v)} for k, v in (got.get("settings") or {}).items()]


def build(got, heartbeat, hours, now, heartbeat_known=True):
    """The whole page, without generated_at and unavailable."""
    v = verdict(got, heartbeat, now, heartbeat_known)
    parts = got["parts"] or {}
    status = parts.get("status") or {}
    # A saved answer is described as it was when it was saved, not as if its times were read now.
    then = now if got["live"] or got["at"] is None else type(now).fromtimestamp(got["at"], now.tzinfo)
    missing = [PART_NAMES[m] for m in got["missing"] if m in PART_NAMES]
    window = hours * 3600 / CELLS
    return {
        "line": {"status": v["status"], "text": v["title"], "link": None if v["status"] == OK else "/system/watchdog"},
        "verdict": v,
        "missing": f"Could not be read just now: {_and(missing)}." if missing else None,
        "saved_at": None if got["live"] or got["at"] is None else _moment(got["at"]),
        "checked_at": _moment(status.get("last_check_at")),
        "heartbeat_at": _moment(heartbeat),
        "maintenance_until": _moment(status.get("maintenance_until")) if status.get("maintenance_mode") else None,
        "hours": hours,
        "ranges": [{"hours": r, "label": f"{r} hours" if r <= 24 else f"{r // 24} days"} for r in RANGES],
        "cell_text": f"Each block is {_length(window)}. A tall red block means it failed at some point in that time, an empty one that nothing was recorded.",
        "checks": checks(status, parts.get("history"), hours) if status else [],
        "incidents": incidents(status, parts.get("incidents"), then),
        "recovery": recovery(status, then) if status else [],
        "host": host(status, parts.get("history"), then),
        "data": data_ages(status),
        "certificates": certificates(status),
        "own": own_health(parts.get("own")),
        "history": action_history(parts.get("actions")),
        "settings": settings(parts.get("settings")),
    }


_LOG_LINE = re.compile(r"(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)[,.]?\d*\s*(?:\|\s*(\w+)\s*\||(\w+))\s*(.*)", re.S)
_LEVELS = {"WARNING": "warning", "ERROR": "error", "CRITICAL": "error"}


def log_lines(got):
    """[{at, level, text}], oldest first. A line without a time of its own (a traceback) goes with the one above it."""
    rows = []
    for line in (got or {}).get("lines") or []:
        m = _LOG_LINE.match(str(line))
        if m:
            rows.append({"at": _moment(m[1]), "level": _LEVELS.get((m[2] or m[3]).upper(), "info"), "text": clean(m[4])})
        elif str(line).strip():
            level = rows[-1]["level"] if rows else "info"
            rows.append({"at": None, "level": "error" if "Traceback" in str(line) else level, "text": clean(line)})
    return rows


# ── The one line elsewhere (Today and the overview) ──────────────────────────

def attention(status, travelnet, now):
    """{severity, text} when the Watchdog or something it watches needs a look, else None. ``status`` is None when the
    Watchdog did not answer; ``travelnet`` is TravelNet's status, which holds when it last heard from the Watchdog."""
    if status is None:
        if travelnet and "last_watchdog_heartbeat" in travelnet and silent(travelnet["last_watchdog_heartbeat"], now):
            return {"severity": BAD, "text": "The Watchdog is not responding, so nothing is guarding TravelNet"}
        return None
    if not status.get("checks"):
        return None
    if stopped(status, now):
        return {"severity": WARN, "text": f"The Watchdog’s checks have stopped: last one {_ago(status.get('last_check_at'), now)}"}
    names = failing(status)
    if names:
        return {"severity": BAD, "text": f"Watchdog: {_plural(len(names), 'check')} failing ({', '.join(names)})"}
    return None
