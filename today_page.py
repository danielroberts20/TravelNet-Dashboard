"""What the Today page says: the day so far in each area, what is wrong on the server, and Trevor's brief.

Every decision and every word is made here, so that each client shows the same page. Pure functions over the hub
summaries, a database connection and the other services' answers.
"""
from datetime import datetime, timedelta, timezone

import finance_hub
import health_hub
import status_cards as sc

DISK_WARN_PCT, DISK_BAD_PCT = 85, 95
HOT_CELSIUS = 80
API_QUOTAS = {"exchangerate.host": 100, "open-meteo": 300_000}     # calls a month
API_WARN_SHARE = 0.85
SLEEP_IS_LAST_NIGHT_HOURS = 36      # older than this and it is not "last night"


def _figure(key, label, value, note=None, since=None):
    return {"key": key, "label": label, "value": value, "note": note or None, "since": since}


# ── The day so far ───────────────────────────────────────────────────────────

def location_figures(summary, now):
    """The same three figures as under the live map, so the two pages never disagree."""
    return sc.location_now(summary, now)["tiles"]


def _pounds(x):
    return f"£{x:,.2f}"


def finance_figures(conn, table_exists, tz, now):
    if not table_exists(conn, "transactions"):
        return [_figure("spent", "Spent today", "—"), _figure("week", "Last 7 days", "—"),
                _figure("latest", "Latest payment", "—")]

    def spent(days_back):
        row = conn.execute(
            "SELECT COUNT(*) AS n, COALESCE(-SUM(amount_gbp), 0) AS gbp FROM transactions "
            f"WHERE is_internal = 0 AND {finance_hub.NOT_SPENT} AND amount_gbp < 0 AND timestamp >= ?",
            (health_hub.local_midnight_utc(now, tz, days_back),)).fetchone()
        return row["n"], float(row["gbp"])

    n, today = spent(0)
    _, week = spent(6)
    last = conn.execute(
        "SELECT MAX(timestamp) FROM transactions WHERE is_internal = 0 AND amount_gbp < 0 "
        f"AND {finance_hub.NOT_SPENT}").fetchone()[0]
    return [
        _figure("spent", "Spent today", _pounds(today), sc._plural(n, "payment") if n else "No payments recorded yet"),
        _figure("week", "Last 7 days", _pounds(week), f"{_pounds(week / 7)} a day"),
        # Payments arrive by bank sync or upload, so this says how far "today" can be trusted.
        _figure("latest", "Latest payment", sc._ago(last, now) if last else "—"),
    ]


def health_figures(summary, tz, now):
    today = summary.get("today") or {}
    midnight = sc._epoch(health_hub.local_midnight_utc(now, tz))

    night = today.get("sleep")
    age = sc._age((night or {}).get("ended"), now)
    if night and age is not None and age > SLEEP_IS_LAST_NIGHT_HOURS * 3600:
        sleep = _figure("sleep", "Sleep last night", "—", f"Last recorded {sc._ago(night['ended'], now)}")
    else:
        card = sc.sleep(night)
        issue = (night or {}).get("issue")
        sleep = _figure("sleep", "Sleep last night", card["headline"] if night else "—",
                        "Flagged for review" if issue else card["detail"] if night else "Not recorded")

    newest = sc._epoch((summary.get("latest") or {}).get("quantity"))
    average = today.get("steps_avg_7d") or 0
    average = f"7-day average {average:,}" if average else None
    if newest is not None and newest >= midnight:
        steps = _figure("steps", "Steps", f"{today.get('steps') or 0:,}", average)
    else:
        steps = _figure("steps", "Steps", "—", "No data yet today")

    beat = today.get("heart_rate")
    resting = (today.get("resting_hr") or {}).get("value")
    resting = f"resting {sc._round(resting)}" if resting else None
    if beat and beat.get("avg") is not None:
        span = None
        if beat.get("lo") is not None and beat.get("hi") is not None:
            span = f"{sc._round(beat['lo'])} to {sc._round(beat['hi'])}"
        heart = _figure("heart", "Heart rate", f"{sc._round(beat['avg'])} bpm", " · ".join(x for x in (span, resting) if x))
    else:
        heart = _figure("heart", "Heart rate", "—", "No data yet today")
    return [sleep, steps, heart]


def _check(lines):
    """How the area's data is doing, in two or three words."""
    wrong = sum(1 for line in lines if line["status"] in (sc.WARN, sc.BAD))
    if wrong:
        return f"{wrong} to check"
    return "All fine" if any(line["status"] == sc.OK for line in lines) else "Not known"


def areas(domains, figures):
    """``domains`` are status_cards.domain_cards; ``figures`` is {area: list, or None when it could not be read}."""
    return [{**card, "check": _check(card["lines"]), "figures": figures.get(card["key"]) or []} for card in domains]


# ── What needs a look ────────────────────────────────────────────────────────

def server_attention(*, server=None, budget=None, usage=None):
    """Trouble with the server and its services, which the System page shows in full. None means "could not read"."""
    items = []

    def add(key, severity, text):
        items.append({"key": key, "severity": severity, "text": text, "link": "/system/status"})

    for name, pct in ((server or {}).get("disks") or {}).items():
        if pct is not None and pct >= DISK_WARN_PCT:
            add(f"disk-{name.lower()}", sc.BAD if pct >= DISK_BAD_PCT else sc.WARN, f"{name} is {sc._round(pct)}% full")
    for name, drive in ((server or {}).get("smart") or {}).items():
        if isinstance(drive, dict) and drive.get("health") == "FAILED":
            add(f"smart-{name}", sc.BAD, f"{name.upper()} failed its health check")
    temps = (server or {}).get("temps") or {}
    hot = [t for t in temps.values() if t is not None and t >= HOT_CELSIUS]
    if hot:
        add("temperature", sc.WARN, f"The Pi is running hot: {sc._round(max(hot))}°C")

    if budget and budget.get("configured") is not False and budget.get("low") and budget.get("remaining") is not None:
        add("openai", sc.WARN, f"OpenAI credit is low: ${budget['remaining']:,.2f} left")

    for service, quota in API_QUOTAS.items():
        used = (usage or {}).get(service) or 0
        if used >= quota * API_WARN_SHARE:
            add(f"quota-{service}", sc.WARN, f"{service} has used {sc._round(used / quota * 100)}% of its monthly calls")
    return items


def api_calls(conn, table_exists, now):
    """{service: calls this month}."""
    if not table_exists(conn, "api_usage"):
        return {}
    month = now.strftime("%Y-%m")
    rows = conn.execute("SELECT service, count FROM api_usage WHERE month = ?", (month,)).fetchall()
    return {r["service"]: int(r["count"] or 0) for r in rows}


def attention_line(items, unavailable):
    """The line under the list. "All clear" only when everything that could hide a problem was read."""
    if set(unavailable) & {"backups", "logs", "reviews", "server", "status", "watchdog"}:
        return {"status": sc.UNKNOWN, "text": "Not everything could be checked"}
    return None if items else {"status": sc.OK, "text": "All clear"}


# ── Trevor ───────────────────────────────────────────────────────────────────

# A small picture for each kind of fact, chosen here (not by the model) from the FACTS key an item rests on.
_FACT_ICONS = (
    (("needs_you",), "list", "blue"),
    (("system",), "check", "green"),
    (("sleep",), "moon", "indigo"),
    (("step", "distance", "walk"), "walk", "teal"),
    (("spend", "gbp", "transaction"), "wallet", "green"),
    (("city", "country", "place", "location"), "pin", "teal"),
    (("heart", "hr"), "heart", "pink"),
)


def _fact_icon(fact):
    fact = str(fact or "").lower()
    for words, icon, tone in _FACT_ICONS:
        if any(fact.startswith(w) if w in ("needs_you", "system") else w in fact for w in words):
            return icon, tone
    return "list", "gray"


def brief(answer, now):
    """(the brief or None, the note to show when there is none)."""
    if answer is None:
        return None, "Trevor is not reachable."
    insight = answer.get("insight") or {}
    content = insight.get("brief")
    if not content:
        note = None if answer.get("paused") else "Trevor's brief arrives each morning once it has run."
        return None, note
    headline = str(content.get("headline") or "")
    items = []
    for item in content.get("items") or []:
        text = str(item.get("text") or "")
        if text.strip() == headline.strip():
            continue
        icon, tone = _fact_icon(item.get("fact"))
        items.append({"text": text, "icon": icon, "tone": tone})
    created = insight.get("created_at")
    return {
        "day": insight.get("subject"), "made_at": sc._moment(created), "made_ago": sc._ago(created, now),
        "paused": bool(answer.get("paused")), "headline": headline, "highlight": content.get("highlight") or None,
        "items": items,
    }, None


def _first_sentence(text):
    for i, ch in enumerate(text):
        if ch in ".!?" and (i + 1 == len(text) or text[i + 1].isspace()):
            return text[:i + 1].strip()
    return text.strip()


def failures(answer, now):
    """Trevor's notes on flow runs that failed in the last two days."""
    out = []
    for item in (answer or {}).get("items") or []:
        note = item.get("explanation")
        if not note or not note.get("summary"):
            continue
        summary = str(note["summary"])
        out.append({"id": item.get("id"), "title": _first_sentence(summary), "summary": summary,
                    "reasons": [str(r.get("text") or "") for r in note.get("reasons") or []],
                    "at": sc._moment(item.get("created_at")), "ago": sc._ago(item.get("created_at"), now)})
    return out


def day(tz, now):
    """Today's date where the trip is."""
    return (now if now.tzinfo else now.replace(tzinfo=timezone.utc)).astimezone(tz).date().isoformat()
