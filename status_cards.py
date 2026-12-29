"""What each status card says: its status, headline, detail and link, and what "needs attention" on the Overview.

These decisions used to be made in the browser. They are made here so that every client (the web app now, a phone app
later) shows the same words. Pure functions over the hub summaries and TravelNet's answers: no database, no network.

A card is ``{key, label, status, headline, detail, link}``. ``detail`` and ``link`` are None when there is none.
"""

import math
from datetime import datetime, timezone

OK, WARN, BAD, UNKNOWN = "ok", "warn", "bad", "unknown"
_RANK = {BAD: 3, WARN: 2, OK: 1, UNKNOWN: 0}

_HOUR = 3600
_DAY = 24 * _HOUR


# ── Times and numbers ────────────────────────────────────────────────────────

def _epoch(ts):
    """Seconds since 1970 for a timestamp (ISO text, a plain date, or a number of seconds), or None."""
    if not ts:
        return None
    if isinstance(ts, (int, float)):
        return float(ts)
    try:
        dt = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
    except ValueError:
        return None
    return (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).timestamp()


def _age(ts, now):
    """Seconds since a timestamp (never negative), or None when it is missing or unreadable."""
    t = _epoch(ts)
    return None if t is None else max(0.0, now.timestamp() - t)


def _ago(ts, now):
    """"5m ago", "3h ago", "2d ago"; "never" when there is no timestamp."""
    age = _age(ts, now)
    if age is None:
        return "never"
    if age < _HOUR:
        return f"{int(age // 60)}m ago"
    if age < _DAY:
        return f"{int(age // _HOUR)}h ago"
    return f"{int(age // _DAY)}d ago"


def _days_until(ts, now):
    t = _epoch(ts)
    return None if t is None else math.ceil((t - now.timestamp()) / _DAY)


def _freshness(ts, warn_hours, bad_hours, now):
    age = _age(ts, now)
    if age is None:
        return UNKNOWN
    if age > bad_hours * _HOUR:
        return BAD
    return WARN if age > warn_hours * _HOUR else OK


def _round(x):
    """Halves go up, as the pages always rounded them (Python's round() goes to the even number)."""
    return math.floor(x + 0.5)


def _number(x):
    """A number as the pages always printed it: no ".0" on a whole one."""
    return str(int(x)) if isinstance(x, float) and x.is_integer() else str(x)


def _hours(h):
    """"6h 10m" for a number of hours; "—" when missing."""
    if h is None:
        return "—"
    hh, mm = divmod(_round(float(h) * 60), 60)
    if hh:
        return f"{hh}h {mm}m" if mm else f"{hh}h"
    return f"{mm}m"


def _words(s):
    """"slightly_pleasant" becomes "Slightly pleasant"."""
    t = str(s or "").replace("_", " ")
    return t[:1].upper() + t[1:]


def _plural(n, word):
    return f"{n} {word}{'' if n == 1 else 's'}"


def _latest(values):
    return max((v for v in values if v), default=None)


def _card(status, headline, detail=None):
    return {"status": status, "headline": headline, "detail": detail or None}


def _place(key, label, card, link=None):
    return {"key": key, "label": label, **card, "link": link}


# ── Finance ──────────────────────────────────────────────────────────────────

def bank_api(accounts, now):
    """Any error is bad; a stale sync or a consent renewal inside two weeks is a warning. The provider's own test
    accounts are left out."""
    real = [a for a in accounts or [] if not a.get("sandbox")]
    active = [a for a in real if a.get("mode") != "off"]
    if not active:
        return _card(UNKNOWN, "Not syncing", f"{_plural(len(real), 'account')} found, all off")
    errored = [a for a in active if a.get("last_error")]
    last_sync = _latest(a.get("last_sync_at") for a in active)
    renewals = [d for d in (_days_until(a.get("consent_renewal_due"), now) for a in active) if d is not None]
    soonest = min(renewals) if renewals else None
    status = _freshness(last_sync, 6, 24, now)          # the sync runs every 3 hours
    if status == UNKNOWN:
        status = WARN
    if soonest is not None and soonest <= 14 and status == OK:
        status = WARN
    if (soonest is not None and soonest <= 0) or errored:
        status = BAD
    counts = {mode: sum(1 for a in real if a.get("mode") == mode) for mode in ("live", "shadow", "off")}
    headline = " · ".join(f"{n} {mode}" for mode, n in counts.items() if n)
    if errored:
        detail = f"{_plural(len(errored), 'account')} failing"
    else:
        detail = f"synced {_ago(last_sync, now)}"
        if soonest is not None and soonest <= 30:
            detail += f" · consent renews in {soonest}d"
    return _card(status, headline, detail)


def _backup_info(backups, key):
    return ((backups or {}).get("local") or {}).get(key)


def _is_stale(info):
    return bool(info.get("stale") or info.get("error"))


def manual_uploads(sources, backups, now):
    """TravelNet decides what "stale" means per source; this only reads its verdict."""
    manual = [s for s in sources or [] if s.get("uploads") or s.get("last_upload")]
    if not manual:
        return _card(UNKNOWN, "No uploads yet")
    stale, known = [], False
    for s in manual:
        info = _backup_info(backups, "wise" if s["source"].startswith("wise") else s["source"])
        if info is not None:
            known = True
            if _is_stale(info):
                stale.append(s["source"])
    if stale:
        return _card(WARN, f"{len(stale)} stale", ", ".join(stale))
    newest = _latest(s.get("last_upload") for s in manual)
    return _card(OK if known else UNKNOWN, "Up to date", f"last upload {_ago(newest, now)}")


def _day_month(value):
    """"6 Dec" for a stored date or moment."""
    t = _epoch(value)
    if t is None:
        return str(value or "")
    d = datetime.fromtimestamp(t, timezone.utc)
    return f"{d.day} {d:%b}"


def backups_card(backups):
    """Every database and upload backup the Backups answer lists. None means it could not be read."""
    if backups is None:
        return _card(UNKNOWN, "Loading")
    local = backups.get("local") or {}
    infos = [i for i in (local.get("db"), backups.get("remote"), local.get("revolut"), local.get("wise"), local.get("fx"))
             if i is not None]
    if not infos:
        return _card(UNKNOWN, "No backups listed")
    bad = [i for i in infos if _is_stale(i)]
    modified = (local.get("db") or {}).get("modified")
    return _card(BAD if bad else OK, f"{len(bad)} of {len(infos)} stale" if bad else f"{len(infos)} fresh",
                 f"database: {modified}" if modified else None)


def fx(fx_latest, backups):
    info = _backup_info(backups, "fx")
    status = UNKNOWN if not fx_latest or info is None else WARN if _is_stale(info) else OK
    return _card(status, fx_latest or "No rates", "newest rate date")


def categoriser(c):
    c = c or {}
    open_, low = c.get("uncategorised") or 0, c.get("low_confidence") or 0
    return _card(WARN if open_ > 0 or low > 0 else OK, f"{open_} uncategorised" if open_ > 0 else "All categorised",
                 f"{low} low confidence · {c.get('reviewed') or 0} reviewed")


def review_queue(queue):
    queue = queue or {}
    n = queue.get("total") or 0
    kinds = ", ".join(f"{v} {k.replace('_', ' ')}" for k, v in sorted((queue.get("kinds") or {}).items()))
    return _card(WARN if n > 0 else OK, f"{n} to review" if n > 0 else "Nothing to review", kinds)


# ── Location ─────────────────────────────────────────────────────────────────

def last_fix(latest, now):
    """The phone reports every few minutes, so a few hours of silence is worth a look."""
    if not latest:
        return _card(UNKNOWN, "No fixes yet")
    battery = latest.get("battery")
    detail = str(latest.get("source")) + (f" · battery {_round(battery)}%" if battery is not None else "")
    return _card(_freshness(latest.get("timestamp"), 3, 12, now), _ago(latest.get("timestamp"), now), detail)


def fixes_today(today, mix, now):
    """Fixes since midnight UTC. Zero is only worrying once the day is well under way."""
    total = (today or {}).get("total") or 0
    text = " · ".join(f"{n} {source}" for source, n in sorted((mix or {}).items()) if n > 0)
    status = OK if total > 0 else WARN if now.astimezone(timezone.utc).hour >= 6 else UNKNOWN
    return _card(status, f"{total:,} today", f"7 days: {text}" if text else None)


def geocode(backlog):
    """Places still waiting for an address. A handful is normal between runs; a pile is not."""
    n = backlog or 0
    return _card(OK if n == 0 else BAD if n > 200 else WARN, "None waiting" if n == 0 else f"{n} waiting",
                 "places without an address lookup")


def unnamed_places(places):
    places = places or {}
    n = places.get("unnamed") or 0
    return _card(OK if n == 0 else WARN, "All named" if n == 0 else f"{n} unnamed",
                 f"{places.get('known') or 0} known places")


def where(country, tz, places):
    if not country:
        return _card(UNKNOWN, "Unknown")
    bits = [f"day {country['days'] + 1}"]
    if (tz or {}).get("to_tz"):
        bits.append(tz["to_tz"])
    here = ((places or {}).get("current") or {}).get("label")
    return _card(OK, country["country"], (f"at {here} · " if here else "") + " · ".join(bits))


# ── Location pages: Now and Places ───────────────────────────────────────────

def location_line(s, now):
    """The one line at the top of Now and Places: quiet when the data is arriving, a link to the problem when not."""
    latest = s.get("latest")
    fix = last_fix(latest, now)["status"]
    today = (s.get("points_today") or {}).get("total") or 0
    backlog = s.get("geocode_backlog") or 0
    problems = []
    if not latest:
        problems.append((UNKNOWN, "No location fixes yet"))
    elif fix in (WARN, BAD):
        problems.append((fix, f"No location since {_ago(latest.get('timestamp'), now)}"))
    elif fixes_today(s.get("points_today"), s.get("source_mix_7d"), now)["status"] == WARN:
        problems.append((WARN, "No fixes yet today"))
    geo = geocode(backlog)["status"]
    if geo != OK:
        problems.append((geo, f"{_plural(backlog, 'place')} waiting for an address"))
    if not problems:
        battery = latest.get("battery")
        charge = "" if battery is None else f", battery {_round(battery)}%"
        return {"status": OK, "text": f"Up to date. Last fix {_ago(latest.get('timestamp'), now)}{charge}, {today:,} today",
                "link": None}
    problems.sort(key=lambda p: -_RANK[p[0]])          # the sort is stable, so the fix comes first among equals
    status, text = problems[0]
    if len(problems) > 1:
        text += f", and {len(problems) - 1} more"
    return {"status": status, "text": text, "link": "/system/data?area=location"}


def _moment(ts):
    """The contract's form of a moment, "2026-12-06T05:00:00Z", or None."""
    t = _epoch(ts)
    return None if t is None else datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _tile(key, label, value, note=None, since=None):
    return {"key": key, "label": label, "value": value, "note": note or None, "since": since}


def location_now(s, now):
    """The line, the three figures under the live map and how many questions wait in Review."""
    distance, country, places = s.get("distance_km") or {}, s.get("country"), s.get("places") or {}
    here = places.get("current")
    tz = (s.get("timezone") or {}).get("to_tz")
    return {
        "line": location_line(s, now),
        "tiles": [
            _tile("distance", "Distance today", f"{_number(distance.get('today') or 0)} km",
                  f"{_number(distance.get('week') or 0)} km in {distance.get('days') or 7} days"),
            _tile("country", "Days in country", str(country["days"] + 1) if country else "—",
                  " · ".join(x for x in (country["country"], tz) if x) if country else None),
            _tile("place", "Current place", (here.get("label") or "Unnamed place") if here else "Between places",
                  since=_moment(here.get("arrived_at")) if here else None),
        ],
        "review_count": (s.get("queue") or {}).get("total") or 0,
    }


# What each place type from the model is called (ml/location place types in TravelNet).
PLACE_FAMILIES = {
    "sleep": "Sleep", "food": "Food and drink", "shopping": "Shopping", "transport": "Transport",
    "outdoors": "Outdoors and exercise", "culture": "Culture", "work": "Work", "social": "Seeing people",
    "other": "Something else", "unknown": "Unknown",
}


def place_type(row):
    """One place's type, saying whether you confirmed it or the model guessed."""
    confirmed = row.get("source") == "label"
    confidence = row.get("confidence")
    sure = "Confirmed by you" if confirmed else "Guess" if confidence is None else f"Guess, {_round(confidence * 100)}% sure"
    return {"place_id": row["id"], "label": PLACE_FAMILIES.get(row["family"], _words(row["family"])), "sure": sure,
            "confirmed": confirmed}


def location_places(s, types, now):
    """The line, the counts above the list and each place's type."""
    places = s.get("places") or {}
    parts = [_plural(places.get("known") or 0, "place"), f"{places.get('visited_30d') or 0} visited in 30 days"]
    if places.get("unnamed"):
        parts.append(f"{places['unnamed']} unnamed")
    return {
        "line": location_line(s, now),
        "summary": " · ".join(parts),
        "types": [place_type(r) for r in types or []],
        "review_count": (s.get("queue") or {}).get("total") or 0,
    }


def _duration(mins):
    if mins is None:
        return "—"
    if mins < 60:
        return f"{round(mins)}m"
    h, m = int(mins // 60), round(mins % 60)
    return f"{h}h {m}m" if m else f"{h}h"


def location_trips(s, trips, now):
    """The line, then the countries, flights and time zone changes as the Trips page shows them."""
    flights = trips.get("flights") or []
    count = len(flights)
    return {
        "line": location_line(s, now),
        "countries": [{"id": c["id"], "country": c["country"] or c["country_code"] or "Unknown country",
                       "current": bool(c["current"]), "entered_at": _moment(c["entered_at"]),
                       "departed_at": _moment(c["departed_at"]), "days": c["days"]} for c in trips.get("countries") or []],
        "flights": [{"id": f["id"], "route": f"{f['origin_iata']} → {f['destination_iata']}",
                     "cities": " → ".join(x for x in (f["origin_city"], f["destination_city"]) if x) or None,
                     "departed_at": _moment(f["departed_at"]), "duration": _duration(f["duration_mins"]),
                     "distance": f"{round(f['distance_km']):,} km" if f["distance_km"] else "—",
                     "airline": f["airline"] or None} for f in flights],
        "flight_summary": f"{_plural(count, 'flight')} · about {trips.get('flight_km') or 0:,} km" if count else None,
        "timezones": [{"at": _moment(t["transitioned_at"]), "from_tz": t["from_tz"] or None, "to_tz": t["to_tz"],
                       "offset": str(t["to_offset"]) if t["to_offset"] is not None else None}
                      for t in trips.get("timezones") or []],
        "review_count": (s.get("queue") or {}).get("total") or 0,
    }


def location_patterns(s, now):
    return {"line": location_line(s, now), "review_count": (s.get("queue") or {}).get("total") or 0}


# ── Health ───────────────────────────────────────────────────────────────────

def health_sync(latest, now):
    """The watch syncs through the day, so hours of silence are worth a look."""
    stamps = [(k, latest[k]) for k in ("heart_rate", "quantity") if (latest or {}).get(k)]
    if not stamps:
        return _card(UNKNOWN, "No data yet")
    key, ts = max(stamps, key=lambda kv: _epoch(kv[1]) or 0)
    return _card(_freshness(ts, 6, 24, now), _ago(ts, now), "heart rate" if key == "heart_rate" else "measurements")


_SLEEP_ISSUES = {"watch_died": "Watch died", "watch_off": "Watch taken off"}


def sleep(night):
    """Under six hours is worth a note, under four is poor. A partly recorded night is neither."""
    if not night:
        return _card(UNKNOWN, "No sleep recorded")
    if night.get("issue"):
        return _card(UNKNOWN, _SLEEP_ISSUES.get(night["issue"], "Partly recorded"), "night partly recorded")
    stages = night.get("stages") or {}
    bits = " · ".join(f"{k.lower()} {_hours(stages[k])}" for k in ("Deep", "REM", "Core") if stages.get(k))
    hours = night.get("hours") or 0
    return _card(BAD if hours < 4 else WARN if hours < 6 else OK, _hours(night.get("hours")), bits)


def data_gaps(gaps):
    """A critical open one is bad, any open one is a warning."""
    gaps = gaps or {}
    open_ = (gaps.get("open") or 0) + (gaps.get("confirmed") or 0)
    critical = gaps.get("critical_open") or 0
    if critical > 0:
        detail = f"{critical} critical"
    elif gaps.get("explained"):
        detail = f"{gaps['explained']} from a watch night you flagged"
    else:
        detail = f"{gaps.get('resolved') or 0} resolved · {gaps.get('unrecoverable') or 0} lost"
    return _card(BAD if critical > 0 else WARN if open_ > 0 else OK, f"{open_} open" if open_ > 0 else "No open gaps",
                 detail)


def workouts(w, now):
    last = (w or {}).get("last")
    if not w or not w.get("week_count"):
        return _card(UNKNOWN, "None this week", f"last {_ago(last['start_ts'], now)}" if last else None)
    detail = f"{_number(w.get('week_minutes'))} min" + (f" · last {_ago(last['start_ts'], now)}" if last else "")
    return _card(OK, f"{w['week_count']} this week", detail)


def mood(m, now):
    """How long since the last entry (a prompt to log one), with the 14-day average."""
    last = (m or {}).get("last")
    if not last:
        return _card(UNKNOWN, "No entries")
    avg = m.get("avg_14d")
    tail = "" if avg is None else f" · 14-day average {'+' if avg > 0 else ''}{_number(avg)}"
    return _card(_freshness(last.get("start_ts"), 48, 96, now), _words(last.get("classification")),
                 f"{_ago(last.get('start_ts'), now)}{tail}")


# ── Card rows ────────────────────────────────────────────────────────────────

def finance_cards(s, backups, now):
    return [
        _place("bank", "Bank API", bank_api(s.get("accounts"), now), "/system/data?area=finance&open=bank"),
        _place("uploads", "Manual uploads", manual_uploads(s.get("sources"), backups, now), "/system/data?area=finance&open=uploads"),
        _place("backups", "Backups", backups_card(backups), "/system/backups"),
        _place("fx", "FX rates", fx(s.get("fx_latest"), backups)),
        _place("cat", "Categoriser", categoriser(s.get("categoriser")), "/review?area=finance&kind=category_check"),
        _place("queue", "Review queue", review_queue(s.get("queue")), "/review?area=finance"),
    ]


def location_cards(s, now):
    return [
        _place("fix", "Last fix", last_fix(s.get("latest"), now), "/location/now"),
        _place("points", "Fixes today", fixes_today(s.get("points_today"), s.get("source_mix_7d"), now),
               "/system/data?area=location&open=gps"),
        _place("where", "Where", where(s.get("country"), s.get("timezone"), s.get("places")), "/location/trips"),
        _place("geo", "Address lookups", geocode(s.get("geocode_backlog")), "/system/data?area=location&open=geo"),
        _place("unnamed", "Places", unnamed_places(s.get("places")), "/system/data?area=location&open=places"),
        _place("queue", "Review queue", review_queue(s.get("queue")), "/review?area=location"),
    ]


def health_cards(s, now):
    return [
        _place("sync", "Last data", health_sync(s.get("latest"), now), "/system/data?area=health&open=health"),
        _place("sleep", "Sleep last night", sleep((s.get("today") or {}).get("sleep")), "/health/trends"),
        _place("gaps", "Data gaps", data_gaps(s.get("gaps")), "/system/data?area=health&open=gaps"),
        _place("workouts", "Workouts", workouts(s.get("workouts"), now), "/health/body"),
        _place("mood", "Mood", mood(s.get("mood"), now), "/health/body"),
        _place("queue", "Review queue", review_queue(s.get("queue")), "/review?area=health"),
    ]


# ── Overview ─────────────────────────────────────────────────────────────────

# The domain cards reuse the hubs' own cards, so the two pages never disagree: (hub card key, label on the Overview).
_DOMAINS = (
    ("finance", "Finance", (("bank", "Bank API"), ("uploads", "Manual uploads"), ("cat", "Categoriser"), ("queue", "Review"))),
    ("location", "Location", (("fix", "Last fix"), ("where", "Where"), ("geo", "Address lookups"), ("queue", "Review"))),
    ("health", "Health", (("sync", "Last data"), ("sleep", "Sleep last night"), ("gaps", "Data gaps"), ("queue", "Review"))),
)


def domain_cards(finance, location, health, backups, now):
    """One card per hub: the worst status of its lines. A summary that could not be read gives an unknown card."""
    rows = {
        "finance": None if finance is None else finance_cards(finance, backups, now),
        "location": None if location is None else location_cards(location, now),
        "health": None if health is None else health_cards(health, now),
    }
    cards = []
    for key, title, wanted in _DOMAINS:
        by_key = {c["key"]: c for c in rows[key] or []}
        lines = [{**by_key[k], "label": label} for k, label in wanted if k in by_key]
        status = max((line["status"] for line in lines), key=_RANK.get, default=UNKNOWN)
        cards.append({"key": key, "title": title, "link": f"/{key}", "status": status, "lines": lines})
    return cards


_UPLOAD_LABELS = (
    ("location_shortcuts", "Location (Shortcuts)"), ("location_overland", "Location (Overland)"), ("health", "Health"),
    ("transactions", "Transactions"), ("fx_rates", "FX Rates"), ("workouts", "Workouts"),
)


def upload_limit_hours(key, backups):
    """How long a stream may go without an upload. Transactions come from manual monthly exports, so they use the
    longest of those limits; a stream with no limit of its own gets 48 hours."""
    by = (backups or {}).get("stale_days_by_source") or {}
    days = None
    if key == "fx_rates":
        days = by.get("fx")
    elif key == "transactions":
        days = max(by.get("revolut") or 0, by.get("wise") or 0, by.get("commbank") or 0) or 35
    return days * 24 if days else 48


def upload_overdue(ts, limit_hours, now):
    """No upload at all counts."""
    t = _epoch(ts)
    if t is None:
        return True
    return now.timestamp() - t > limit_hours * _HOUR


def stale_backups(backups):
    """The names of the backups TravelNet says are stale, in the words Today uses."""
    if backups is None:
        return []
    local = backups.get("local") or {}
    location = local.get("location") or {}
    rows = (("database", local.get("db")), ("remote database", backups.get("remote")), ("health", local.get("health")),
            ("workouts", local.get("workouts")), ("Shortcuts location", location.get("shortcut")),
            ("Overland location", location.get("overland")), ("Revolut", local.get("revolut")),
            ("Wise", local.get("wise")), ("FX", local.get("fx")))
    return [name for name, info in rows if info is not None and _is_stale(info)]


def attention(*, counts=None, watchdog=None, status=None, backups=None, logs=None, now):
    """Everything that needs a look, worst first. Inputs that are None are skipped, so a source that could not be
    read never looks like a problem with what it reports on. ``link`` is a page, or an anchor starting with "#".
    ``watchdog`` is what watchdog_page.attention said about it: {severity, text}."""
    items = []

    def add(key, severity, text, link):
        items.append({"key": key, "severity": severity, "text": text, "link": link})

    if watchdog:
        add("watchdog", watchdog["severity"], watchdog["text"], "/system/watchdog")

    stale = stale_backups(backups)
    if stale:
        add("backups", BAD, f"Stale backups: {', '.join(stale)}", "/system/backups")

    last = (status or {}).get("last_upload")
    if last:
        stale = [label for key, label in _UPLOAD_LABELS
                 if key in last and upload_overdue(last[key], upload_limit_hours(key, backups), now)]
        if stale:
            add("uploads", WARN, f"No recent upload: {', '.join(stale)}", "/system/data")

    def recent_error(row):
        if (row.get("levelname") or row.get("level") or "") not in ("ERROR", "CRITICAL"):
            return False
        t = _epoch(row.get("ts") or row.get("created") or row.get("timestamp"))
        return t is None or now.timestamp() - t <= _DAY

    errors = sum(1 for row in logs or [] if recent_error(row))
    if errors:
        add("errors", WARN, f"{_plural(errors, 'error')} in the logs in the last day", "/system/automation/logs")

    digest = (status or {}).get("pending_digest_records") or 0
    if digest > 0:
        add("digest", WARN, _plural(digest, "undigested warning"), "/system/automation/digest")

    for domain, label, _ in _DOMAINS:
        n = ((counts or {}).get(domain) or {}).get("total") or 0
        if n > 0:
            add(f"review-{domain}", WARN, f"{label}: {_plural(n, 'item')} to review", f"/review?area={domain}")

    return sorted(items, key=lambda i: i["severity"] != BAD)
