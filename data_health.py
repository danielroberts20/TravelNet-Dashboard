"""System, Data health: is my data arriving and complete? One row per source, worst first.

Pure functions over the hub summaries, TravelNet's status and backup answers and the Watchdog's report. No "late" limit
is set here: each one comes from the rule that already holds it (status_cards, which Today reads too, and the Watchdog's
own limits for its data streams).

Order: problem, then check, then not known, then fine; inside each, the source quiet for longest comes first, and a row
with no arrival time comes after those that have one.
"""

from status_cards import (BAD, OK, UNKNOWN, WARN, _ago, _backup_info, _day_month, _duration, _epoch, _latest, _moment,
                          _plural, backups_card, bank_api, categoriser, data_gaps, fixes_today, fx, geocode, health_sync,
                          last_fix, manual_uploads, stale_backups, upload_limit_hours, upload_overdue)
import finance_pages

AREAS = (("location", "Location"), ("health", "Health"), ("finance", "Finance"))
_ORDER = {BAD: 0, WARN: 1, UNKNOWN: 2, OK: 3}
_WORDS = {BAD: "Problem", WARN: "Check", UNKNOWN: "Not known", OK: "Fine"}
AUTOMATION = "/system/automation"


def _over(hours):
    return f"{_plural(round(hours / 24), 'day')}" if hours > 48 else f"{round(hours)} hours"


def _stream(key, status, backups, watchdog, now):
    """What is wrong with one upload stream, as [(status, text)]: TravelNet's last upload against the limit Today uses,
    then the Watchdog's own limit."""
    last = (status or {}).get("last_upload") or {}
    if key in last and upload_overdue(last[key], upload_limit_hours(key, backups), now):
        limit = upload_limit_hours(key, backups)
        return [(WARN, "Nothing uploaded yet" if _epoch(last[key]) is None else f"No upload for over {_over(limit)}")]
    seen = (((watchdog or {}).get("data") or {}).get("streams") or {}).get(key) or {}
    age, limit = seen.get("age_s"), seen.get("limit_h")
    if age is not None and limit and age > limit * 3600:
        return [(WARN, f"The Watchdog has flagged it: nothing for over {_over(limit)}")]
    return []


def _row(key, area, name, status, *, at=None, arrived=None, problems=(), note=None, todo=None, link=None, label=None,
         detail=None, now=None):
    """``problems`` are [(status, text)]; the row takes the worst of them and ``status``."""
    worst = min([status] + [s for s, _ in problems], key=_ORDER.get)
    if arrived is None and at is not None:
        arrived = f"Last arrived {_ago(at, now)}"
    wrong = worst in (BAD, WARN)
    return {
        "key": key, "area": area, "name": name, "status": worst, "status_label": label or _WORDS[worst],
        "arrived_at": _moment(at), "arrived": arrived,
        "problem": ". ".join(text for _, text in problems) or None, "note": note,
        "todo": {"text": todo, "link": link} if todo and (wrong or link) else None, "detail": detail,
    }


def _upload_at(status, key):
    return ((status or {}).get("last_upload") or {}).get(key)


def _location(s, status, backups, watchdog, now):
    if s is None:
        return [_row("gps", "location", "GPS", UNKNOWN, problems=[(UNKNOWN, "Could not be read")], detail="location")]
    latest = s.get("latest")
    fix = last_fix(latest, now)["status"]
    problems = []
    if not latest:
        problems.append((UNKNOWN, "No location fixes yet"))
    elif fix in (WARN, BAD):
        problems.append((fix, "No new location"))
    elif fixes_today(s.get("points_today"), s.get("source_mix_7d"), now)["status"] == WARN:
        problems.append((WARN, "No fixes yet today"))
    problems += _stream("location_overland", status, backups, watchdog, now)
    today = (s.get("points_today") or {}).get("total") or 0
    rows = [_row("gps", "location", "GPS", fix, at=(latest or {}).get("timestamp"), problems=problems,
                 note=f"{today:,} fixes today", todo="Check that Overland on the phone is running and sending.",
                 detail="location", now=now)]

    rows.append(_row("shortcuts", "location", "Location from Shortcuts", OK if status else UNKNOWN,
                     at=_upload_at(status, "location_shortcuts"),
                     problems=_stream("location_shortcuts", status, backups, watchdog, now),
                     todo="Run the location Shortcut on the phone and check it uploads.", now=now))

    backlog = s.get("geocode_backlog") or 0
    geo = geocode(backlog)["status"]
    rows.append(_row("geo", "location", "Address lookups", geo,
                     problems=[] if geo == OK else [(geo, f"{_plural(backlog, 'place')} waiting for an address")],
                     note="No places are waiting" if geo == OK else None,
                     todo="Check the address job in Automation.", link=None if geo == OK else AUTOMATION, now=now))

    unnamed = (s.get("places") or {}).get("unnamed") or 0
    # A question for Review, not data that is missing: it never turns the row or the verdict.
    rows.append(_row("places", "location", "Place names", OK,
                     note=f"{_plural(unnamed, 'visited place')} with no name" if unnamed else "Every visited place has a name",
                     todo="Open Review" if unnamed else None, link="/review?area=location" if unnamed else None,
                     detail="unnamed" if unnamed else None, now=now))
    return rows


def _health(s, status, backups, watchdog, now):
    if s is None:
        return [_row("health", "health", "Health readings", UNKNOWN, problems=[(UNKNOWN, "Could not be read")],
                     detail="health")]
    sync = health_sync(s.get("latest"), now)["status"]
    newest = _latest((s.get("latest") or {}).get(k) for k in ("heart_rate", "quantity"))
    problems = []
    if sync == UNKNOWN:
        problems.append((UNKNOWN, "No health data yet"))
    elif sync in (WARN, BAD):
        problems.append((sync, "No new readings"))
    problems += _stream("health", status, backups, watchdog, now)
    rows = [_row("health", "health", "Health readings", sync, at=newest, problems=problems,
                 todo="Open Health Auto Export on the phone and check it has sent.", detail="health", now=now)]

    gaps = s.get("gaps") or {}
    card = data_gaps(gaps)
    open_ = (gaps.get("open") or 0) + (gaps.get("confirmed") or 0)
    critical = gaps.get("critical_open") or 0
    text = f"{_plural(open_, 'gap')} open" + (f", {critical} critical" if critical else "")
    rows.append(_row("gaps", "health", "Gaps in health data", card["status"],
                     problems=[(card["status"], text)] if open_ else [], note=None if open_ else card["detail"],
                     label=f"{open_} open" if open_ else None,
                     detail="gaps", now=now))

    rows.append(_row("workouts", "health", "Workouts", OK if status else UNKNOWN, at=_upload_at(status, "workouts"),
                     problems=_stream("workouts", status, backups, watchdog, now),
                     todo="Send workouts from Health Auto Export. A quiet spell is normal if you did none.", now=now))
    return rows


def _finance(s, status, backups, watchdog, now):
    if s is None:
        return [_row("uploads", "finance", "Card and bank exports", UNKNOWN, problems=[(UNKNOWN, "Could not be read")],
                     detail="uploads")]
    accounts = s.get("accounts")
    bank = bank_api(accounts, now)
    synced = _latest(a.get("last_sync_at") for a in accounts or [] if not a.get("sandbox") and a.get("mode") != "off")
    problems, todo, link = [], None, None
    if bank["status"] in (WARN, BAD):
        consent = finance_pages._consent_problem(accounts, now)
        failing = [a for a in accounts or [] if not a.get("sandbox") and a.get("mode") != "off" and a.get("last_error")]
        if consent:
            text, todo = consent, "Renew the consent with the bank before the feed stops."
        elif failing:
            text = f"{_plural(len(failing), 'account')} failing to sync"
            todo = "Open the row to see which account and why."
        else:
            text = f"Bank feed: {bank['detail']}"
            todo, link = "Check the bank sync job in Automation.", AUTOMATION
        problems.append((bank["status"], text))
    rows = [_row("bank", "finance", "Bank feeds", bank["status"], at=synced,
                 arrived=f"Last synced {_ago(synced, now)}" if synced else None, problems=problems,
                 note=f"{bank['headline']}: {bank['detail']}" if bank["status"] == UNKNOWN else bank["headline"], todo=todo, link=link, detail="bank", now=now)]

    uploads = manual_uploads(s.get("sources"), backups, now)
    problems = [(WARN, f"Out of date: {uploads['detail']}")] if uploads["status"] == WARN else []
    problems += _stream("transactions", status, backups, watchdog, now)
    last = _upload_at(status, "transactions") or _latest(x.get("last_upload") for x in s.get("sources") or [])
    rows.append(_row("uploads", "finance", "Card and bank exports",
                     UNKNOWN if backups is None else uploads["status"], at=last, problems=problems,
                     note="No backup record to check it against" if uploads["status"] == UNKNOWN or backups is None else None,
                     todo="Export from the bank or card and upload the file.", detail="uploads", now=now))

    rates = s.get("fx_latest")
    state = fx(rates, backups)["status"]
    problems = [(WARN, "Exchange rates are out of date")] if state == WARN else []
    problems += _stream("fx_rates", status, backups, watchdog, now)
    rows.append(_row("fx", "finance", "Exchange rates", state, at=rates,
                     arrived=f"Newest rate {_day_month(rates)}" if rates else None, problems=problems,
                     todo="Check the exchange rate job in Automation.",
                     link=AUTOMATION if problems else None, now=now))

    card, stale = backups_card(backups), stale_backups(backups)
    state = BAD if stale else UNKNOWN if backups is None else card["status"]
    text = f"Stale: {', '.join(stale)}" if stale else card["headline"]
    saved = (_backup_info(backups, "db") or {}).get("modified")
    rows.append(_row("backups", "finance", "Backups", state, at=saved if _epoch(saved) else None,
                     arrived=f"Database saved {_ago(saved, now)}" if _epoch(saved) else None,
                     problems=[(state, "Could not be read" if backups is None else text)] if state != OK else [],
                     note=card["headline"] if state == OK else None, todo="Open Backups", link="/system/backups", now=now))
    return rows


def _verdict(rows, unread):
    wrong = [r for r in rows if r["status"] in (WARN, BAD)]
    if wrong:
        worst = BAD if any(r["status"] == BAD for r in wrong) else WARN
        text = f"{_plural(len(wrong), 'source')} need{'s' if len(wrong) == 1 else ''} a look"
        return {"status": worst, "text": text + ("; some could not be checked" if unread else "")}
    if unread or any(r["status"] == UNKNOWN for r in rows):
        return {"status": UNKNOWN, "text": "Not everything could be checked" if unread else "Not everything is known yet"}
    return {"status": OK, "text": "All data is arriving"}


def _waiting(location, health, finance):
    """What waits for an answer in Review, which is not a fault in the data."""
    out = []

    def add(area, key, text, link):
        out.append({"key": key, "area": area, "text": text, "link": link})

    for area, s in (("location", location), ("health", health), ("finance", finance)):
        n = ((s or {}).get("queue") or {}).get("total") or 0
        if n:
            add(area, f"review-{area}", f"{dict(AREAS)[area]}: {_plural(n, 'item')} to review", f"/review?area={area}")
    if finance is not None:
        c = categoriser(finance.get("categoriser"))
        if c["status"] != OK:
            add("finance", "categoriser", f"Categoriser: {c['headline'].lower()}, {c['detail']}",
                "/review?area=finance&kind=category_check")
    return out


def page(*, location, health, finance, status, backups, watchdog, now, unavailable=()):
    """Each argument is None when it could not be read."""
    rows = [*_location(location, status, backups, watchdog, now), *_health(health, status, backups, watchdog, now),
            *_finance(finance, status, backups, watchdog, now)]
    rows.sort(key=lambda r: (_ORDER[r["status"]], r["arrived_at"] is None, r["arrived_at"] or ""))
    unread = bool(unavailable)
    return {
        "rows": rows,
        "areas": [{"key": "all", "label": "All", "verdict": _verdict(rows, unread)}]
                 + [{"key": k, "label": label, "verdict": _verdict([r for r in rows if r["area"] == k], unread)}
                    for k, label in AREAS],
        "waiting": _waiting(location, health, finance),
    }


# ── The GPS row, opened ──────────────────────────────────────────────────────

_REASON_TONE = {"In flight": "blue", "Unknown": "orange"}


def location_detail(q):
    """``q`` is location_hub.build_quality's answer."""
    gaps = q["gaps"]
    unknown = sum(g["reason"] == "Unknown" for g in gaps)
    return {
        "gaps_title": f"Silences of {q['gap_hours']:g} hours or more, last {q['gap_days']} days",
        "gaps_summary": (f"{_plural(len(gaps), 'gap')}, {q['gap_total_hours']:g} h silent, {unknown} unexplained" if gaps
                         else "None. The phone has reported throughout."),
        "gaps": [{"at": _moment(g["start"]), "length": _duration(g["hours"] * 60), "reason": g["reason"],
                  "tone": _REASON_TONE.get(g["reason"], "gray")} for g in gaps],
        "days_title": f"Fixes per day, last {q['quality_days']} days",
        "days": [{"day": d["day"], "values": [d["overland"], d["shortcuts"]],
                  "text": f"{_day_month(d['day'])}: {d['overland']:,} from Overland, {d['shortcuts']:,} from Shortcuts"}
                 for d in q["daily"]],
        "noise_title": f"Noisy fixes, last {q['quality_days']} days",
        "noise_summary": (f"{q['noise']['total']:,} {'fix' if q['noise']['total'] == 1 else 'fixes'} flagged and left out of distances" if q["noise"]["total"]
                          else "Nothing flagged."),
        "noise": [{"label": f"Tier {n['tier']}: {str(n['reason']).replace('_', ' ')}", "value": f"{n['n']:,}"}
                  for n in q["noise"]["by_reason"]],
        "backlog": f"{_plural(q['geocode_backlog'], 'place')} waiting for an address lookup",
        "unnamed": [{"id": p["id"], "near": p["near"] or "Unknown area",
                     "detail": f"{_plural(p['visit_count'], 'visit')}, {_duration(p['total_time_mins'])}"}
                    for p in q["unnamed_places"]],
    }
