"""The Review inbox: every card that needs an answer, from finance, location and health, in one list.

TravelNet stores each card with its explanation and runs the answers. This module turns those into one card shape that any
client can draw without knowing the kind: the words, the evidence, and each action with where to post it and what fields it
asks for. The order and its one short reason are decided here. Pure functions over TravelNet's answers: no network, no
database. The routes are in api_v1.py and the writes stay on /api/review-queue (finance_hub.py).
"""

from datetime import datetime, timezone

AREAS = (("finance", "Finance"), ("location", "Location"), ("health", "Health"))
AREA_NAMES = dict(AREAS)

KIND_LABELS = {
    "txn_mismatch": "Bank mismatch", "unique_amount": "Unusual amount", "category_check": "Category check",
    "unusual_spend": "Unusual spend", "ambiguous_spend_note": "Spend note", "sleep_overlap": "Overlapping sleep",
    "hr_spike": "Heart rate spike", "low_sleep": "Short night", "health_spot_check": "Spot check",
    "unnamed_place": "Unnamed place", "suspicious_jump": "GPS jump", "detected_flight": "Flight",
    "duplicate_spot": "Duplicate spot", "new_spot": "New spot", "place_overlap": "Overlapping places",
    "place_pin": "Place pin", "place_radius": "Place size", "spot_fit": "Spot fit",
    "ml_cluster_suggestion": "Place suggestion", "ml_journey_mode": "Journey mode", "ml_phase_change": "Trip phase",
    "ml_place_type": "Place type", "ml_surprise_day": "Unusual day", "ml_stretch_purpose": "Work or explore",
}

# Most important first: money at stake, then what makes totals wrong, then what fades from memory, then tidying.
_WRONG, _MEMORY, _PLACES, _MODEL, _TIDY = 1, 2, 3, 4, 5
_WHILE_FRESH = "Easier to answer while you remember"
_LEARN = "Helps a model learn"
_PLACE_SIZE = "Keeps your places accurate"
_NAME_PLACE = "Names a place you visit"
PRIORITY = {
    "sleep_overlap": (_WRONG, "May count a night’s sleep twice"),
    "hr_spike": (_WRONG, "Skews your heart rate figures"),
    "suspicious_jump": (_WRONG, "Skews distances travelled"),
    "detected_flight": (_WRONG, "A flight may be missing from the trip"),
    "health_spot_check": (_WRONG, "Checks your figures against Apple Health"),
    "low_sleep": (_MEMORY, _WHILE_FRESH),
    "ml_surprise_day": (_MEMORY, _WHILE_FRESH),
    "ambiguous_spend_note": (_MEMORY, _WHILE_FRESH),
    "unusual_spend": (_MEMORY, _WHILE_FRESH),
    "unique_amount": (_MEMORY, "No name or place was applied"),
    "duplicate_spot": (_PLACES, _PLACE_SIZE), "place_overlap": (_PLACES, _PLACE_SIZE), "place_pin": (_PLACES, _PLACE_SIZE),
    "place_radius": (_PLACES, _PLACE_SIZE), "spot_fit": (_PLACES, _PLACE_SIZE),
    "unnamed_place": (_PLACES, _NAME_PLACE), "new_spot": (_PLACES, _NAME_PLACE), "ml_cluster_suggestion": (_PLACES, _NAME_PLACE),
    "ml_journey_mode": (_MODEL, _LEARN), "ml_place_type": (_MODEL, _LEARN), "ml_phase_change": (_MODEL, _LEARN),
    "ml_stretch_purpose": (_MEMORY, "Records what a stretch was for"),
    "category_check": (_MODEL, "Helps the categoriser learn"),
    "txn_mismatch": (_TIDY, "Nothing at stake, just tidying"),
}
DEFERRED_REASON = "You asked to be asked later"

DISMISS_REASONS = {
    "fee_folded": "Fee folded into another row", "bank_rounding": "Bank rounding", "known_quirk": "Known quirk",
    "before_link_date": "Before the account was linked", "zero_amount": "Zero amount", "bad_fix": "Bad GPS fix",
    "real_travel": "Real travel (no flight logged)", "not_a_place": "Not a place worth naming",
    "separate_places": "They are separate places", "circle_is_right": "The circle is right",
    "pin_is_right": "The pin is right", "normal_for_me": "Normal for me", "planned": "Planned, I expected it",
    "data_wrong": "The data is wrong", "not_sure": "Not sure", "other": "Other",
}
# What a dismiss offers when the card does not name its own list (bank mismatches).
STANDARD_REASONS = ("fee_folded", "bank_rounding", "known_quirk", "before_link_date", "zero_amount", "other")
SNOOZE_CHOICES = {"1d": "1 day", "7d": "7 days", "next_upload": "Until the next statement upload"}

BULK_ACTIONS = (("accept_api", "Accept the API version"), ("accept_statement", "Accept the statement version"),
                ("dismiss", "Dismiss"), ("snooze", "Snooze"), ("ask_later", "Ask me later"))

DONE = {
    "add_flight": "Added the flight", "edit_flight": "Added the flight", "replace_entry": "Replaced your entry",
    "not_a_flight": "Marked as not a flight", "accept_api": "Accepted the API version",
    "accept_statement": "Accepted the statement version", "edit": "Edited the ledger row",
    "confirm_category": "Confirmed the category", "set_category": "Set the category", "confirm_unusual": "Marked as unusual",
    "remove_duplicates": "Removed the duplicate records", "watch_died": "Marked as the watch dying",
    "watch_off": "Marked as the watch taken off", "real_short": "Kept as a real short night",
    "confirm": "Confirmed the stretch", "rename": "Named the stretch", "not_a_change": "Marked as not a change",
    "name_spot": "Named the spot", "mark_main": "Saved as the place itself", "merge": "Merged the two spots",
    "keep_both": "Kept both spots", "rename_first": "Renamed the spot", "rename_second": "Renamed the spot",
    "widen": "Widened the circle", "shrink": "Shrank the place", "move_pin": "Moved the pin", "dismiss": "Dismissed",
    "snooze": "Snoozed", "ask_later": "Moved to the bottom", "resolve": "Done",
}
_ORDER = ("accept_api", "accept_statement", "confirm_category", "set_category", "confirm_unusual", "edit", "replace_entry",
          "add_flight", "edit_flight", "not_a_flight", "dismiss", "snooze", "ask_later")
_CONFIDENCE = {"high": "High confidence", "medium": "Medium confidence", "low": "Low confidence"}


def _num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f == f and f not in (float("inf"), float("-inf")) else None


def _text(v):
    """A value as the words a table shows."""
    if v is None or v == "":
        return "—"
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, (dict, list)):
        return ", ".join(_text(x) for x in v) if isinstance(v, list) else ", ".join(f"{k}: {_text(x)}" for k, x in v.items())
    return str(v)


def _moment(v):
    """A stored moment as UTC ISO 8601 ending in Z, or None."""
    if not v:
        return None
    try:
        dt = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None
    dt = dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def money(severity) -> str | None:
    v = _num(severity)
    return f"£{v:,.2f}" if v and v > 0 else None


# ── Order ────────────────────────────────────────────────────────────────────

def priority(item: dict) -> tuple[tuple, str]:
    """(sort key, one short reason). Lower sorts first. Within a level: most money, then longest waiting."""
    stake = _num(item.get("severity")) or 0
    created = str(item.get("created_at") or "")
    if stake > 0:
        level, reason = 0, f"{money(stake)} at stake"
    else:
        level, reason = PRIORITY.get(item.get("kind"), (_PLACES, "Waiting for an answer"))
    if item.get("deferred_at"):
        return (1, level, -stake, created, item.get("id", 0)), DEFERRED_REASON
    return (0, level, -stake, created, item.get("id", 0)), reason


def ordered(items: list[dict]) -> list[dict]:
    return sorted(items, key=lambda i: priority(i)[0])


# ── Fields and actions ───────────────────────────────────────────────────────

def _field(key, label, type_, *, options=None, options_by=None, option_sets=None, value=None, required=True,
           max_length=None, min_=None, max_=None, min_choices=None, pattern=None, placeholder=None, in_="params",
           current=None):
    return {"key": key, "label": label, "type": type_, "options": options, "options_by": options_by,
            "option_sets": option_sets, "value": value, "required": required, "max_length": max_length, "min": min_,
            "max": max_, "min_choices": min_choices, "pattern": pattern, "placeholder": placeholder, "in": in_,
            "current": current}


def _options(pairs):
    return [{"value": v, "label": label} for v, label in pairs]


def _note_field(label="Note (optional)", value=None, long=False):
    return _field("note", label, "longtext" if long else "text", value=value, required=False, max_length=300, in_="note")


def _fields(action: dict, item: dict, suggestion: dict, categories: dict) -> list[dict]:
    aid, needs = action.get("id"), action.get("needs") or []
    defaults = action.get("defaults") or {}
    suggested = (suggestion.get("params") or {}) if suggestion.get("action") == aid else {}
    start = {**defaults, **suggested}
    if "reason" in needs:
        codes = action.get("reasons") or STANDARD_REASONS
        reasons = [(c, DISMISS_REASONS[c]) for c in codes if c in DISMISS_REASONS]
        value = start.get("reason") or ("known_quirk" if "known_quirk" in codes else reasons[0][0] if reasons else None)
        return [_field("reason", "Reason", "choice", options=_options(reasons), value=value), _note_field()]
    if "until" in needs:
        codes = action.get("untils") or list(SNOOZE_CHOICES)
        choices = [(c, SNOOZE_CHOICES[c]) for c in codes if c in SNOOZE_CHOICES]
        value = start.get("until") or (choices[0][0] if choices else None)
        return [_field("until", "Snooze until", "choice", options=_options(choices), value=value)]
    if "modes" in needs:
        return [_field("modes", "Each way you travelled, two or more", "choices", min_choices=2,
                       options=_options(action.get("options") or []), value=[])]
    if "value" in needs:
        return [_field("value", action.get("label") or "Value", "text", max_length=20,
                       placeholder=defaults.get("placeholder") or "Value")]
    if "category" in needs:
        picked = start if start.get("category") in categories else {}
        return [_field("category", "Category", "choice", options=_options((c, c) for c in categories),
                       value=picked.get("category")),
                _field("sub_category", "Sub-category", "choice", options_by="category",
                       option_sets={c: _options((s, s) for s in subs) for c, subs in categories.items()},
                       value=picked.get("sub_category"))]
    if "flight" in needs:
        iata = dict(max_length=3, pattern="[A-Za-z]{3}")
        local = lambda key, label: _field(key, label, "datetime", value=start.get(key))  # noqa: E731
        return [_field("origin_iata", "From (airport code)", "text", value=start.get("origin_iata"), **iata),
                _field("destination_iata", "To (airport code)", "text", value=start.get("destination_iata"), **iata),
                local("departed_at", "Left (local time there)"), local("arrived_at", "Landed (local time there)"),
                _field("airline", "Airline (optional)", "text", value=start.get("airline"), required=False, max_length=80),
                _field("flight_number", "Flight number (optional)", "text", value=start.get("flight_number"),
                       required=False, max_length=80)]
    if aid == "edit":
        row = (item.get("payload") or {}).get("manual") or {}
        amount = start.get("amount", row.get("amount"))
        described = row.get("description") or ""
        return [_field("amount", f"Amount ({row.get('currency') or 'ledger currency'})", "decimal", value=amount,
                       required=False, current=row.get("amount")),
                _field("timestamp", "Date and time (UTC)", "text", value=start.get("timestamp") or row.get("timestamp"),
                       required=False, current=row.get("timestamp")),
                _field("description", "Description", "text", value=described, required=False, max_length=200,
                       current=described)]
    if aid == "name_spot":
        return [_field("name", "Name", "text", max_length=80),
                _field("type", "Type (optional)", "text", required=False, max_length=40),
                _field("radius_m", "Radius (m)", "number", value=defaults.get("radius_m"), required=False,
                       min_=10, max_=200)]
    if "name" in needs:
        return [_field("name", "Name", "text", max_length=80)]
    if aid == "confirm_unusual":
        return [_note_field("Why was it unusual? (optional)", value=defaults.get("note"), long=True)]
    return []


def actions(item: dict, explanation: dict, categories: dict) -> list[dict]:
    """Every action the card offers: the suggested one first and marked, then a fixed order. ``direct`` means a tap runs it
    at once with ``body``; otherwise the fields (or the confirmation) are asked first."""
    suggestion = explanation.get("suggestion") or {}
    want = suggestion.get("action")
    offered = explanation.get("actions") or []
    rank = lambda a: -1 if a.get("id") == want else _ORDER.index(a["id"]) if a.get("id") in _ORDER else len(_ORDER)  # noqa: E731
    chips = [a for a in offered if a.get("chip")]                    # one-tap answers keep the server's order
    out = []
    for a in chips + sorted((a for a in offered if not a.get("chip")), key=rank):
        aid, suggested = a.get("id"), a.get("id") == want
        fields = _fields(a, item, suggestion, categories)
        params = (suggestion.get("params") or {}) if suggested else {}
        needs = a.get("needs") or []
        confirm = bool(a.get("confirm")) or aid == "edit"
        direct = not confirm and aid not in ("set_category", "confirm_unusual") and (not needs or bool(params))
        body = {"action": aid, "params": params if direct else {}}
        if item.get("domain") == "location" and explanation.get("hash"):
            body["expected"] = explanation["hash"]             # nothing happens if the card changed since it was shown
        out.append({
            "id": aid, "label": a.get("label") or aid, "consequence": a.get("consequence") or None,
            "suggested": suggested, "chip": bool(a.get("chip")), "highlight": bool(a.get("highlight")),
            "confirm": confirm, "direct": direct, "post": f"/api/review-queue/{item['id']}/action", "body": body,
            "fields": fields, "done": DONE.get(aid, "Done"),
        })
    return out


def _closing_actions(item: dict) -> list[dict]:
    """For a card with no explanation: the two generic closes."""
    base = {"consequence": None, "suggested": False, "chip": False, "highlight": False, "confirm": False, "direct": True,
            "fields": []}
    return [{**base, "id": "resolve", "label": "Done", "post": f"/api/review-queue/{item['id']}/resolve",
             "body": {"resolution": "done"}, "done": "Done"},
            {**base, "id": "dismiss", "label": "Not a problem", "post": f"/api/review-queue/{item['id']}/dismiss",
             "body": {"resolution": "not a problem"}, "done": "Dismissed"}]


# ── Evidence ─────────────────────────────────────────────────────────────────

def _diff_line(diff: dict | None) -> str | None:
    if not diff or (diff.get("amount") is None and diff.get("days") is None):
        return None
    parts = []
    amount, percent, days = _num(diff.get("amount")), _num(diff.get("percent")), diff.get("days")
    if amount:
        pct = "" if percent is None else f" ({'+' if percent > 0 else ''}{percent:g}%)"
        parts.append(f"API amount is {abs(amount):.2f} {'smaller' if amount < 0 else 'larger'}{pct}")
    if days:
        parts.append(f"API date is {abs(days)} day{'' if abs(days) == 1 else 's'} {'earlier' if days < 0 else 'later'}")
    elif days == 0:
        parts.append("same day")
    return ", ".join(parts) or None


def _evidence(ex: dict) -> tuple[dict | None, dict | None]:
    """(two sources side by side, plain table): at most one of them."""
    ev = ex.get("evidence") or {}
    table = ev.get("table")
    if table:
        return None, {"columns": [_text(c) if c else "" for c in table.get("columns") or []],
                      "rows": [[_text(v) for v in r] for r in table.get("rows") or []],
                      "truncated": int(ev.get("truncated") or 0)}
    rows = [r for r in ev.get("rows") or [] if r.get("api") is not None or r.get("manual") is not None]
    if not rows:
        return None, None
    side = lambda v: "no matching row" if v is None else _text(v)  # noqa: E731
    return {"columns": ["Bank API", "Statement"],
            "rows": [{"label": r.get("field"), "a": side(r.get("api")), "b": side(r.get("manual")),
                      "differs": bool(r.get("differs"))} for r in rows],
            "note": _diff_line(ev.get("diff"))}, None


def _more(ex: dict) -> list[dict]:
    """The extra fields of each side and the nearby rows, for "More and nearby rows"."""
    ev, ctx = ex.get("evidence") or {}, ex.get("context") or {}
    out = []
    for key, label in (("api", "API"), ("manual", "Statement")):
        values = (ev.get("more") or {}).get(key) or {}
        if values:
            out.append({"label": label, "text": " · ".join(f"{k.replace('_', ' ')}: {_text(v)}" for k, v in values.items())})
    for key, label in (("same_day", "Same day"), ("same_amount", "Same amount this week"),
                       ("same_merchant", "Same merchant"), ("conversion_legs", "Other leg of the conversion")):
        rows = ctx.get(key)
        if rows:
            out.append({"label": label, "text": " · ".join(
                f"{r.get('date')} {r.get('text')} {r.get('amount')} {r.get('currency')} ({r.get('side')})" for r in rows)})
    return out


# ── Cards ────────────────────────────────────────────────────────────────────

_UNEXPLAINED = {
    "unique_amount": "Far from the usual amount for this merchant, so no name or place was applied. Is it a different kind of purchase?",
    "unnamed_place": "The map has a circle here but no name yet.",
    "suspicious_jump": "Faster than a plane with no flight on record, so probably a bad GPS fix the noise checks missed.",
    "hr_spike": "Outside what a heart does, so probably a bad sensor reading.",
    "sleep_overlap": "Two sleep records cover the same time, so that night’s sleep may be counted twice.",
    "low_sleep": "Say whether the watch recorded the whole night.",
    "ml_surprise_day": "Say what was different, or that nothing was.",
    "ml_phase_change": "A stretch or type of day to confirm or name.",
    "ml_stretch_purpose": "Say whether you were working or exploring.",
}


def _fact(label, value=None, at=None):
    return {"label": label, "value": None if value is None else _text(value), "at": at}


def _facts(item: dict) -> list[dict]:
    """What a card with no explanation recorded. A moment is sent as ``at`` for the client to show in trip time."""
    p, kind = item.get("payload") or {}, item.get("kind")
    cur = p.get("currency") or ""
    amount = lambda v: None if _num(v) is None else f"{_num(v):,.2f} {cur}".strip()  # noqa: E731
    if kind == "unique_amount":
        return [_fact("When", at=_moment(p.get("timestamp"))), _fact("Amount", amount(p.get("amount"))),
                _fact("Usually about", amount(p.get("usual_amount")))]
    if kind == "unnamed_place":
        return [_fact("Visits", p.get("visits")), _fact("Minutes in total", p.get("minutes")),
                _fact("Last there", at=_moment(p.get("last_visited")))]
    if kind == "suspicious_jump":
        facts = [_fact("When", at=_moment(p.get("timestamp"))), _fact("Distance", f"about {p.get('distance_km')} km")]
        return facts + ([_fact("Speed", f"roughly {p.get('speed_kmh')} km/h")] if p.get("speed_kmh") else [])
    if kind == "hr_spike":
        facts = [_fact("When", at=_moment(p.get("timestamp"))),
                 _fact("Heart rate", f"{p.get('min_bpm')} to {p.get('max_bpm')} bpm, average {p.get('avg_bpm')}")]
        return facts + ([_fact("Source", p["source"])] if p.get("source") else [])
    if kind == "sleep_overlap":
        return [_fact("Overlapping records", p.get("overlaps")), _fact("Sources", ", ".join(p.get("sources") or []) or None)]
    return [_fact(k.replace("_", " ").capitalize(), v) for k, v in p.items() if isinstance(v, (str, int, float))][:5]


def _links(item: dict, ex: dict) -> list[dict]:
    links = [{"text": x.get("label"), "link": x.get("to")} for x in ex.get("links") or [] if x.get("to")]
    p, kind = item.get("payload") or {}, item.get("kind")
    if kind == "unnamed_place" and p.get("known_place_id") is not None:
        links.append({"text": "Name it on the places map", "link": f"/location/places?place={p['known_place_id']}"})
    if kind == "suspicious_jump" and p.get("timestamp"):
        links.append({"text": "View on map", "link": f"/location/now?date={str(p['timestamp'])[:10]}"})
    return links


def _snoozed_text(v):
    return None if not v else str(v).replace("upload>", "a new upload after ")


def card(item: dict, categories: dict | None = None) -> dict:
    ex = item.get("explanation")
    ex = ex if isinstance(ex, dict) and isinstance(ex.get("actions"), list) else None
    p = item.get("payload") or {}
    kind, area = item.get("kind") or "", item.get("domain") or ""
    is_open = item.get("status", "open") == "open"
    suggestion = (ex or {}).get("suggestion") or {}
    compare, table = _evidence(ex or {})
    draft = (ex or {}).get("draft")
    offered = [] if not is_open else actions(item, ex, categories or {}) if ex else _closing_actions(item)
    reason = suggestion.get("reason") or None
    rename = None
    if kind == "unique_amount" and is_open and p.get("id") is not None:
        rename = {k: p.get(k) for k in ("id", "source", "currency", "amount", "merchant", "timestamp")}
    title = (ex or {}).get("headline") or (kind == "unique_amount" and p.get("merchant")) or item.get("title") or "Card"
    return {
        "id": item.get("id"), "area": area, "area_label": AREA_NAMES.get(area, area.title()),
        "kind": kind, "kind_label": KIND_LABELS.get(kind, kind.replace("_", " ").capitalize()),
        "headline": title, "reason": (ex or {}).get("reason") or _UNEXPLAINED.get(kind),
        "cause": ((ex or {}).get("cause") or {}).get("text"),
        "priority": priority(item)[1], "stake": money(item.get("severity")),
        "created_at": _moment(item.get("created_at")), "snoozed": _snoozed_text(item.get("snoozed_until")),
        "compare": compare, "table": table, "more": _more(ex) if ex and compare else [],
        "facts": [] if ex else _facts(item),
        "draft": None if not draft else {
            "text": draft.get("text"),
            "note": (f"Based on {draft['basis']}. " if draft.get("basis") else "")
                    + "A guess until you save it under “Yes, unusual”, where you can change it."},
        "map": (ex or {}).get("map") or None, "links": _links(item, ex or {}), "rename": rename,
        "suggestion": None if not suggestion.get("action") and not reason else {
            "action": suggestion.get("action"), "reason": reason,
            "confidence": suggestion.get("confidence") if suggestion.get("confidence") in _CONFIDENCE else "low",
            "confidence_label": _CONFIDENCE.get(suggestion.get("confidence"), "Low confidence")},
        "actions": offered,
        "bulk": bool(ex) and area == "finance" and is_open and not item.get("snoozed_until"),
    }


def needs_categories(items: list[dict]) -> bool:
    return any("category" in (a.get("needs") or []) for i in items
               for a in ((i.get("explanation") or {}).get("actions") or []))


# ── The list ─────────────────────────────────────────────────────────────────

def _plural(n, word):
    return f"{n} {word}{'' if n == 1 else 's'}"


TOOLS = {
    "location": {"key": "scan_location", "area": "location", "label": "Scan now", "post": "/api/location/scan",
                 "help": "Looks for visited places with no name and GPS jumps in the last 3 days. It also runs after every "
                         "noise check. Suggestions take a couple of minutes to appear."},
    "health": {"key": "scan_health", "area": "health", "label": "Scan now", "post": "/api/health/scan",
               "help": "Looks for implausible heart rates in the last 7 days and overlapping sleep records in the last 14. It "
                       "also runs after every daily health check."},
    "finance": {"key": "sample_categories", "area": "finance", "label": "Pull a category sample",
                "post": "/api/finance/category-sample",
                "help": "Adds up to 10 automatically categorised transactions to check, the unsure ones more often."},
}


def category_line(stats: dict | None) -> str | None:
    if not stats:
        return None
    reviewed = stats.get("reviewed") or 0
    waiting = f"{stats.get('waiting') or 0} automatic rows still unchecked."
    if not reviewed or stats.get("agreement") is None:
        return f"None checked yet. {waiting}"
    return (f"{reviewed} checked, {stats.get('corrected') or 0} changed. The model was right on "
            f"{round(stats['agreement'] * 100)}%. {waiting}")


def counts_view(counts: dict | None, area: str) -> dict:
    """Areas, kinds and snoozed total from TravelNet's /review-queue/counts."""
    counts = counts or {}
    per = {key: counts.get(key) or {} for key, _ in AREAS}
    chosen = [area] if area != "all" else [key for key, _ in AREAS]
    total = sum(per[k].get("total") or 0 for k in per)
    kinds = [{"key": kind, "label": KIND_LABELS.get(kind, kind.replace("_", " ").capitalize()), "count": n}
             for k in chosen for kind, n in (per[k].get("kinds") or {}).items() if n]
    return {
        "areas": [{"key": "all", "label": "All", "count": total}]
                 + [{"key": k, "label": label, "count": per[k].get("total") or 0} for k, label in AREAS],
        "kinds": sorted(kinds, key=lambda x: x["label"]),
        "total": sum(per[k].get("total") or 0 for k in chosen),
        "snoozed": sum(per[k].get("snoozed") or 0 for k in chosen),
    }


def views(area: str, total: int, snoozed: int) -> list[dict]:
    out = [{"key": "open", "label": "Open", "count": total}, {"key": "snoozed", "label": "Snoozed", "count": snoozed},
           {"key": "recent", "label": "Recent", "count": None}]
    if area in ("all", "finance"):          # rules only ever act on finance cards
        out += [{"key": "auto", "label": "Auto-handled", "count": None}, {"key": "rules", "label": "Rules", "count": None}]
    return out


def inbox(items: list[dict], counts: dict | None, *, area: str, kind: str, view: str, categories: dict | None = None,
          stats: dict | None = None, focus: dict | None = None, focus_missing: bool = False,
          updating: bool = False) -> dict:
    """The list page. ``items`` are the open (or snoozed) items of the chosen area, unordered."""
    c = counts_view(counts, area)
    shown = [i for i in ordered(items) if not kind or i.get("kind") == kind]
    focus_card, note = None, None
    if focus is not None:
        focus_card = card(focus, categories)
        status = focus.get("status", "open")
        if status != "open":
            note = "That card has already been answered."
        elif focus.get("snoozed_until"):
            note = "That card is snoozed."
        shown = [i for i in shown if i.get("id") != focus.get("id")]
    elif focus_missing:
        note = "That card no longer exists."
    if view == "snoozed":
        empty = {"title": "Nothing is snoozed", "text": "A snoozed card comes back by itself."}
    else:
        empty = {"title": "Nothing to review", "text": "New cards appear here when a check finds something."}
    tools = [TOOLS[area]] if area in TOOLS and view == "open" else []
    waiting = c["total"]
    return {
        "line": {"status": "warn", "text": f"{_plural(waiting, 'card')} to answer", "link": None} if waiting else
                {"status": "ok", "text": "Nothing waiting", "link": None},
        "area": area, "kind": kind or None, "view": view,
        "areas": c["areas"], "kinds": c["kinds"], "views": views(area, c["total"], c["snoozed"]),
        "items": [card(i, categories) for i in shown], "focus": focus_card, "focus_note": note,
        "tools": tools,
        "category": None if area != "finance" or view != "open" else
                    {"text": category_line(stats), "link": "/insights/models?model=categoriser"},
        "bulk_actions": [{"id": aid, "label": label, "fields": _bulk_fields(aid)} for aid, label in BULK_ACTIONS],
        "groups_available": area in ("all", "finance") and view == "open",
        "updating": updating, "empty": empty,
    }


def _bulk_fields(aid: str) -> list[dict]:
    if aid == "dismiss":
        reasons = [("", "Each item’s own suggestion")] + [(c, DISMISS_REASONS[c]) for c in STANDARD_REASONS]
        return [_field("reason", "Reason", "choice", options=_options(reasons), value="", required=False), _note_field()]
    if aid == "snooze":
        return [_field("until", "Snooze until", "choice", options=_options(SNOOZE_CHOICES.items()), value="next_upload")]
    return []


# ── Groups, recent actions, rules, the auto-handled log and history ──────────

_TYPE_WORDS = {
    "missing_in_manual": "bank entries missing from the statement", "missing_in_api": "statement rows missing from the bank API",
    "amount_mismatch": "amounts that differ", "date_mismatch": "dates that differ", "weak_match": "weak matches",
}


def groups(answer: dict) -> dict:
    out = []
    labels = dict(BULK_ACTIONS)
    for g in answer.get("groups") or []:
        s = g.get("suggestion") or {}
        real = s if s.get("action") and s.get("action") != "ask_later" else None
        words = _TYPE_WORDS.get(g.get("type")) or str(g.get("type") or "mismatches").replace("_", " ")
        ids = g.get("item_ids") or []
        ordered_ids = ([real["action"]] if real else []) + [a for a, _ in BULK_ACTIONS if not real or a != real["action"]]
        out.append({
            "key": f"{g.get('key')}|{s.get('action')}",
            "title": f"{g.get('count')} × {words}" + (f" · {g['account']}" if g.get("account") else ""),
            "cause": g.get("cause") or None, "stake": money(g.get("severity")),
            "examples": [e.get("headline") for e in g.get("examples") or [] if e.get("headline")],
            "more": max(0, (g.get("count") or 0) - len(g.get("examples") or [])),
            "truncated": bool(g.get("truncated")), "item_ids": ids,
            "suggestion": None if not real else {
                "action": real["action"], "params": real.get("params") or {}, "reason": real.get("reason") or None,
                "confidence": real.get("confidence") if real.get("confidence") in _CONFIDENCE else "low",
                "confidence_label": _CONFIDENCE.get(real.get("confidence"), "Low confidence")},
            "actions": [{"id": a, "label": labels[a], "suggested": bool(real) and a == real["action"]} for a in ordered_ids],
        })
    singles = answer.get("singles") or 0
    return {"groups": out,
            "note": f"{_plural(singles, 'more card')} {'is a one-off' if singles == 1 else 'are one-offs'}, in the single list." if singles else None,
            "empty": {"title": "Nothing to act on in bulk",
                      "text": f"The {_plural(singles, 'open card')} {'is a one-off' if singles == 1 else 'are one-offs'}." if singles
                      else "Cards that look alike are grouped here."}}


_UNDO = {"batch": "/api/review-queue/bulk/{}/undo", "category": "/api/review-queue/category-answers/{}/undo",
         "action": "/api/review-queue/actions/{}/undo"}


def recent(answers: dict[str, dict], limit: int) -> dict:
    """The newest answers across the areas asked for. ``answers`` maps area to TravelNet's /recent answer."""
    entries = [(area, e) for area, a in answers.items() for e in (a or {}).get("items") or []]
    entries.sort(key=lambda x: str(x[1].get("at") or ""), reverse=True)
    more = len(entries) > limit or any((a or {}).get("more") for a in answers.values())
    return {"items": [{
        "key": f"{e.get('kind')}-{e.get('id')}", "kind": e.get("kind"), "area": area, "area_label": AREA_NAMES[area],
        "title": e.get("title") or "Card",
        "what": (e.get("what") or "") + (f" · by {e['rule']}" if e.get("rule") else ""),
        "at": _moment(e.get("at")), "note": e.get("note") or None, "count": e.get("count") or 1,
        "can_undo": bool(e.get("can_undo")), "undo_post": _UNDO.get(e.get("kind"), _UNDO["action"]).format(e.get("id")),
        "undo_label": "Undo all" if (e.get("count") or 1) > 1 else "Undo", "by_rule": bool(e.get("rule")),
        "tx": e.get("tx"),
    } for area, e in entries[:limit]], "more": more,
        "empty": {"title": "Nothing answered yet", "text": "Your answers show here, each with Undo where it still can."}}


def rules(answer: dict) -> dict:
    out = []
    for r in answer.get("rules") or []:
        cond = r.get("condition") or {}
        cap, hits, on = _num(cond.get("max_severity")), r.get("hits") or 0, bool(r.get("enabled"))
        post = f"/api/review-queue/rules/{r.get('id')}"
        out.append({
            "id": r.get("id"), "name": r.get("name"), "description": r.get("description") or None,
            "merchant": cond.get("merchant") or None, "enabled": on,
            "hits": _plural(hits, "hit"), "last_hit_at": _moment(r.get("last_hit_at")),
            "cap": "any amount" if cap is None else f"up to £{cap:,.0f} at stake",
            "toggle": {"label": "Switch off" if on else "Switch on", "post": post, "body": {"enabled": not on}},
            "cap_action": {"label": "Cap at £50", "post": post, "body": {"max_severity": 50}} if cap is None
                          else {"label": "Remove the money cap", "post": post, "body": {"clear_cap": True}},
        })
    return {"rules": out, "empty": {"title": "No rules yet",
            "text": "After you make the same decision by hand three times, the card offers to make one. Nothing is made unless you say so."}}


_DID = {"dismiss": "dismissed", "accept_api": "accepted the API version of", "accept_statement": "accepted the statement version of",
        "snooze": "snoozed", "auto_resolve": "closed (now matched)"}


def auto_handled(answer: dict, days: int) -> dict:
    items = []
    for r in answer.get("items") or []:
        who = f"Rule “{r['rule_name']}”" if r.get("source") == "rule" and r.get("rule_name") else \
              "Rule" if r.get("source") == "rule" else "The reconcile run"
        items.append({
            "key": str(r.get("action_id")), "headline": r.get("headline"),
            "text": f"{who} {_DID.get(r.get('action'), r.get('action'))} this" + (" · undone" if r.get("undone") else ""),
            "at": _moment(r.get("handled_at")), "stake": money(r.get("severity")), "undone": bool(r.get("undone")),
            "undo_post": _UNDO["action"].format(r.get("action_id")) if r.get("undoable") else None,
        })
    return {"days": days, "items": items,
            "empty": {"title": "Nothing handled by itself", "text": "Nothing was closed without you in this time."}}


def history(detail: dict) -> dict:
    rows = detail.get("history") or []
    live = [h for h in rows if h.get("action") not in ("undo", "wake", "auto_resolve") and not h.get("undone_at")]
    last = live[-1]["id"] if live else None
    return {"rows": [{
        "id": h.get("id"), "at": _moment(h.get("created_at")),
        "text": f"{h.get('actor')} · {str(h.get('action')).replace('_', ' ')}" + (f" · {h['note']}" if h.get("note") else "")
                + (" · undone" if h.get("undone_at") else ""),
        "undo_post": _UNDO["action"].format(h.get("id")) if h.get("id") == last else None,
    } for h in rows]}
