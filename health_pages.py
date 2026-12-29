"""What the Health pages say: last night and today, the trends, workouts and mood, data gaps and sources.

Every sentence, label and decision is made here, so that each client shows the same page. The numbers come from
health_hub, so they match its older routes. The wording says what was recorded and how it compares with the owner's
own usual, never what that means for their health. A day with nothing recorded is null, never zero.
"""
from datetime import date, timedelta
from zoneinfo import ZoneInfo

import health_hub
from status_cards import BAD, OK, UNKNOWN, WARN, _ago, _freshness, _hours, _moment, _round, _words, data_gaps, health_sync

RANGES = (14, 30, 60)
LAST_NIGHT_HOURS = 36           # older than this and it is not "last night"
USUAL_NIGHTS, USUAL_MIN = 14, 5  # a night is compared with the recorded nights before it
STAGES = ("Deep", "REM", "Core")
ISSUES = {"watch_died": "Watch died mid-sleep", "watch_off": "Watch was taken off"}
_RANK = {BAD: 2, WARN: 1}


# ── The top of every page ────────────────────────────────────────────────────

def line(s, now):
    """One quiet line when the data is arriving, a link to the problem when not."""
    sync = health_sync(s.get("latest"), now)
    if sync["status"] == UNKNOWN:
        return {"status": UNKNOWN, "text": "No health data yet", "link": None}
    problems = []
    if sync["status"] in (WARN, BAD):
        problems.append((sync["status"], f"Newest health reading: {sync['headline']}", "/system/data?area=health&open=health"))
    gaps = data_gaps(s.get("gaps"))
    if gaps["status"] in (WARN, BAD):
        g = s.get("gaps") or {}
        count, critical = _gap_count(g), g.get("critical_open") or 0
        text = f"{count} data gap{'' if count == 1 else 's'} open" + (f", {critical} critical" if critical else "")
        problems.append((gaps["status"], text, "/system/data?area=health&open=gaps"))
    if not problems:
        return {"status": OK, "text": f"Up to date. Newest reading {sync['headline']}", "link": None}
    problems.sort(key=lambda p: -_RANK[p[0]])
    return {"status": problems[0][0], "text": "; ".join(p[1] for p in problems), "link": problems[0][2]}


def _gap_count(gaps):
    return (gaps.get("open") or 0) + (gaps.get("confirmed") or 0)


def head(s, now):
    return {"timezone": s.get("timezone") or "UTC", "line": line(s, now),
            "review_count": (s.get("queue") or {}).get("total") or 0, "gap_count": _gap_count(s.get("gaps") or {})}


def _local_day(ts, tz):
    return health_hub._parse(ts).astimezone(tz).date()


# ── Today ────────────────────────────────────────────────────────────────────

def _comparison(minutes, night, days):
    """How this night compares with the recorded nights before it, or None when there are too few."""
    before = [d["sleep_h"] * 60 for d in days if d.get("sleep_h") and d["day"] < night][-USUAL_NIGHTS:]
    if len(before) < USUAL_MIN:
        return None
    usual = sum(before) / len(before)
    basis = f"your usual {_hours(usual / 60)} (average of your last {len(before)} recorded nights)"
    if abs(minutes - usual) < 15:
        return f"About the same as {basis}."
    return f"{_hours(abs(minutes - usual) / 60)} {'more' if minutes > usual else 'less'} than {basis}."


def _sleep(night, days, tz, now):
    if not night:
        return None
    stages = night.get("stages") or {}
    ordered = [{"name": n, "minutes": _round(stages[n] * 60)} for n in STAGES if stages.get(n)]
    other = sum(h or 0 for n, h in stages.items() if n not in STAGES)
    if other:
        ordered.append({"name": "Other", "minutes": _round(other * 60)})
    minutes = _round((night.get("hours") or 0) * 60)
    ended = night.get("ended")
    day = _local_day(ended, tz).isoformat() if ended else None
    recent = bool(ended) and (now - health_hub._parse(ended)) <= timedelta(hours=LAST_NIGHT_HOURS)
    issue = night.get("issue")
    note = (f"{ISSUES.get(issue, 'Partly recorded')}: this is only the part that was recorded, "
            "and it is left out of averages.") if issue else None
    return {"title": "Last night" if recent else "Last recorded night", "night": day,
            "started_at": _moment(night.get("started")), "ended_at": _moment(ended), "minutes": minutes,
            "stages": ordered, "note": note,
            "comparison": None if issue or not day else _comparison(minutes, day, days)}


def today(summary, days, now):
    """``days`` are health_hub.build_trends rows, newest last, at least a month of them."""
    tz = ZoneInfo(summary.get("timezone") or "UTC")
    t = summary.get("today") or {}
    day = now.astimezone(tz).date().isoformat()
    row = next((d for d in days if d["day"] == day), {})
    beat, resting = t.get("heart_rate"), t.get("resting_hr")
    w = summary.get("workouts") or {}
    last = w.get("last")
    return {
        "date": day,
        "sleep": _sleep(t.get("sleep"), days, tz, now),
        "steps": t.get("steps") if row.get("steps") is not None else None,
        "steps_average": t.get("steps_avg_7d") or None,
        "heart_rate": {"avg": _round(beat["avg"]), "lo": _round(beat["lo"]), "hi": _round(beat["hi"])}
        if beat and None not in (beat.get("avg"), beat.get("lo"), beat.get("hi")) else None,
        "resting_heart_rate": {"bpm": _round(resting["value"]), "day": _local_day(resting["timestamp"], tz).isoformat()}
        if resting and resting.get("value") is not None else None,
        "workouts": {"week_count": w.get("week_count") or 0, "week_minutes": w.get("week_minutes") or 0,
                     "last": {"name": last.get("name"), "started_at": _moment(last.get("start_ts")),
                              "minutes": _round((last.get("duration_s") or 0) / 60)} if last else None},
    }


# ── Trends ───────────────────────────────────────────────────────────────────

def _mean(values):
    return sum(values) / len(values) if values else None


def _date_words(day):
    """"2026-01-09" becomes "Fri 9 Jan"."""
    d = date.fromisoformat(day)
    return f"{d:%a} {d.day} {d:%b}"


def _recent(days, key, before):
    """Values of ``key`` on the last seven finished days."""
    return [d[key] for d in [d for d in days if d["day"] < before][-7:] if d.get(key)]


def _against(recent, usual, fmt, small, fewer="less"):
    """" The last 7 days averaged X, Y more." — empty when there are too few days to say."""
    if len(recent) < 3:
        return ""
    value = _mean(recent)
    gap = value - usual
    if abs(gap) < small:
        return f" The last 7 days were about the same, at {fmt(value)}."
    return f" The last 7 days averaged {fmt(value)}, {fmt(abs(gap))} {'more' if gap > 0 else fewer}."


def _series(*items):
    return [{"key": k, "label": label, "tone": tone} for k, label, tone in items]


def _point(day, values, text):
    return {"day": day, "values": values, "text": f"{_date_words(day)}: {text}"}


def _sleep_chart(days):
    points, partial = [], 0
    for d in days:
        issue = d.get("sleep_issue")
        if issue:
            partial += 1
            points.append({**_point(d["day"], None, f"{ISSUES.get(issue, 'Partly recorded')}, left out"), "flagged": True})
        elif d.get("sleep_h"):
            total = _round(d["sleep_h"] * 60)
            parts = [_round(d.get(k, 0) * 60) for k in ("deep_h", "rem_h", "core_h")]
            other = total - sum(parts)
            parts.append(other if other > 1 else 0)      # rounding can leave a minute over
            named = ", ".join(f"{n} {_hours(m / 60)}" for n, m in zip(("Deep", "REM", "Core", "other"), parts) if m)
            points.append(_point(d["day"], parts, _hours(total / 60) + (f" ({named})" if named else "")))
        else:
            points.append(_point(d["day"], None, "no sleep recorded"))
    series = _series(("deep", "Deep", "indigo"), ("rem", "REM", "teal"), ("core", "Core", "blue"), ("other", "Other", "gray"))
    if not any(p["values"] and p["values"][3] for p in points):
        series = series[:3]
        for p in points:
            p["values"] = p["values"][:3] if p["values"] else None
    nights = [d["sleep_h"] for d in days if d.get("sleep_h")]
    if nights:
        sentence = f"{_hours(_mean(nights))} of sleep a night on average, over {len(nights)} recorded night" \
                   f"{'' if len(nights) == 1 else 's'}."
        recent = [d["sleep_h"] for d in days[-7:] if d.get("sleep_h")]
        sentence += _against(recent, _mean(nights), _hours, 0.25)
    else:
        sentence = f"No sleep was recorded in these {len(days)} days."
    if partial:
        sentence += f" {partial} partly recorded night{' is' if partial == 1 else 's are'} left out."
    return {"key": "sleep", "title": "Sleep per night", "kind": "bars", "sentence": sentence, "series": series,
            "points": points, "max_label": _hours(max(nights)) if nights else None, "min_label": None}


def _count_chart(days, today_date, key, title, tone, fmt, words, small):
    """One bar a day. Today is drawn but kept out of the average, being unfinished."""
    points = [_point(d["day"], [_round(d[key])], fmt(d[key]) + (" so far" if d["day"] == today_date else ""))
              if d.get(key) is not None else _point(d["day"], None, "no data") for d in days]
    full = [d[key] for d in days if d.get(key) is not None and d["day"] < today_date]
    if full:
        sentence = words(fmt(_mean(full)), len(full)) + _against(_recent(days, key, today_date), _mean(full), fmt,
                                                               small(_mean(full)), "fewer" if key == "steps" else "less")
    else:
        sentence = f"No finished day with {title.lower().replace(' per day', '')} data in this period."
    shown = [p["values"][0] for p in points if p["values"]]
    return {"key": key, "title": title, "kind": "bars", "sentence": sentence, "series": _series((key, title, tone)),
            "points": points, "max_label": fmt(max(shown)) if shown else None, "min_label": None}


def _heart_chart(days):
    keys = (("avg_hr", "average"), ("resting_hr", "resting"))
    points = []
    for d in days:
        values = [d.get(k) for k, _ in keys]
        said = ", ".join(f"{name} {_round(d[k])} bpm" for k, name in keys if d.get(k) is not None)
        points.append(_point(d["day"], values if said else None, said or "no data"))
    means = {name: _mean([d[k] for d in days if d.get(k) is not None]) for k, name in keys}
    sentence = "No heart rate readings in this period."
    if any(v is not None for v in means.values()):
        heart, resting = means["average"], means["resting"]
        parts = [f"your heart rate averaged {_round(heart)} bpm" if heart is not None else None,
                 f"your resting heart rate {'averaged ' if heart is None else ''}{_round(resting)} bpm"
                 if resting is not None else None]
        sentence = f"Over the days with readings, {' and '.join(p for p in parts if p)}."
    every = [v for p in points if p["values"] for v in p["values"] if v is not None]
    return {"key": "heart", "title": "Heart rate per day", "kind": "lines", "sentence": sentence,
            "series": _series(("avg", "Average", "pink"), ("resting", "Resting", "indigo")), "points": points,
            "max_label": f"{_round(max(every))} bpm" if every else None,
            "min_label": f"{_round(min(every))} bpm" if every else None}


def trends(data, now):
    """``data`` is health_hub.build_trends' answer."""
    days = data["days"]
    today_date = now.astimezone(ZoneInfo(data["timezone"])).date().isoformat()

    def steps(v):
        return f"{_round(v):,}"

    def minutes(v):
        return f"{_round(v)} min"

    return {
        "days": len(days), "ranges": list(RANGES), "from": days[0]["day"], "to": days[-1]["day"],
        "charts": [
            _sleep_chart(days),
            _count_chart(days, today_date, "steps", "Steps per day", "teal", steps,
                         lambda avg, n: f"{avg} steps a day on average, over {n} finished day{'' if n == 1 else 's'} with data.",
                         lambda usual: usual * 0.05),
            _count_chart(days, today_date, "exercise_min", "Exercise minutes per day", "green", minutes,
                         lambda avg, n: f"{avg} of exercise a day on average, over {n} finished day"
                                        f"{'' if n == 1 else 's'} that recorded any.",
                         lambda usual: 5),
            _heart_chart(days),
        ],
    }


# ── Workouts and mood ────────────────────────────────────────────────────────

def _mood_tone(valence):
    return "green" if valence > 0.2 else "red" if valence < -0.2 else "gray"


def _signed(v):
    return f"{'+' if v > 0 else ''}{v:.2f}"


def body(data):
    """``data`` is health_hub.build_body's answer."""
    mood = [{"id": str(m["id"]), "at": _moment(m["start_ts"]), "kind": _words(m["kind"]),
             "feeling": _words(m["classification"]), "valence": round(m["valence"], 2), "score": _signed(m["valence"]),
             "tone": _mood_tone(m["valence"]), "labels": m["labels"]} for m in data["mood"]]
    average = data["mood_avg_14d"]
    if not mood:
        sentence = "No mood entries yet."
    else:
        sentence = f"Your entries averaged {_signed(average)} over the last 14 days." if average is not None \
            else "No mood entries in the last 14 days."
        if len(mood) > 1:
            sentence += f" Your latest {len(mood)} entries averaged {_signed(_mean([m['valence'] for m in mood]))}."
        sentence += " Scores run from -1, very unpleasant, to +1, very pleasant."

    def whole(v):
        return None if v is None else _round(v)

    return {
        "types": [{"name": t["name"], "count": t["n"], "minutes": _round(t["minutes"] or 0), "km": t["km"] or None}
                  for t in data["types"]],
        "workouts": [{"id": str(w["id"]), "name": w["name"], "started_at": _moment(w["start_ts"]),
                      "indoor": bool(w["is_indoor"]), "minutes": _round((w["duration_s"] or 0) / 60),
                      "km": round(w["distance_m"] / 1000, 1) if w["distance_m"] else None,
                      "avg_hr": whole(w["hr_avg"]), "max_hr": whole(w["hr_max"])} for w in data["workouts"]],
        "mood": {"average_14d": average, "sentence": sentence, "entries": mood},
    }


# ── Coverage and gaps ────────────────────────────────────────────────────────

GAP_FILTERS = (("attention", "Needs attention"), ("resolved", "Resolved"), ("lost", "Unrecoverable"), ("all", "All"))
_GAP_GROUP = {"open": "attention", "confirmed": "attention", "resolved": "resolved", "unrecoverable": "lost"}
_GAP_TONE = {"open": "orange", "confirmed": "red", "resolved": "green", "unrecoverable": "gray"}
GAP_HELP = ("A gap is a stretch where a measurement stopped arriving. Run a manual Health Auto Export for the range "
            "shown, then choose Mark exported: the next daily check looks again and marks it resolved, or "
            "unrecoverable if the data is not there.")


def _gap(g):
    status = g.get("status") or ""
    waiting = status in health_hub.OPEN_STATUSES
    notes = []
    if g.get("pull_attempts"):
        notes.append(f"{g['pull_attempts']} phone pull{'' if g['pull_attempts'] == 1 else 's'}")
    if g.get("exported_at"):
        notes.append("Marked exported")
    export = g.get("export_range") or [None, None]
    path = f"/api/health/gaps/{g['id']}"
    return {
        "id": g["id"], "group": _GAP_GROUP.get(status, "attention"), "metrics": ", ".join(g.get("metrics") or []),
        "started_at": _moment(g.get("window_start")), "ended_at": _moment(g.get("window_end")),
        "status": status, "status_label": _words(status), "tone": _GAP_TONE.get(status, "gray"),
        "critical": bool(g.get("critical")), "notes": notes,
        "export_from": _moment(export[0]), "export_to": _moment(export[1]),
        "mark_exported": f"{path}/exported" if waiting and not g.get("exported_at") else None,
        "dismiss": f"{path}/dismiss" if waiting else None,
    }


def gaps(rows):
    """``rows`` are TravelNet's gap events."""
    items = sorted((_gap(g) for g in rows), key=lambda g: g["started_at"] or "", reverse=True)
    return {"help": GAP_HELP,
            "filters": [{"key": k, "label": label,
                         "count": len(items) if k == "all" else sum(g["group"] == k for g in items)}
                        for k, label in GAP_FILTERS],
            "gaps": items}


def recover(deployments):
    """Where to post to pull confirmed gaps from the phone, or null when that job is not set up."""
    for d in deployments or []:
        if "".join(c for c in str(d.get("name") or "").lower() if c.isalpha()) == "recoverhealthgaps":
            return {"post": f"/api/prefect/run/{d['id']}"}
    return {"post": None}


# ── Sources ──────────────────────────────────────────────────────────────────

def sources(data, now):
    """``data`` is health_hub.build_sources' answer. A source is quiet after 12 hours, a measurement after two days."""
    def seen(row, warn, bad):
        return {"rows": row["rows"] if "rows" in row else row["n"], "last_at": _moment(row["last"]),
                "ago": _ago(row["last"], now), "status": _freshness(row["last"], warn, bad, now)}

    return {
        "sources": [{"name": s["source"], "streams": ", ".join(s["streams"]), **seen(s, 12, 72)} for s in data["sources"]],
        "metrics": [{"name": m["metric"], "unit": m["unit"], **seen(m, 48, 168)} for m in data["metrics"]],
    }
