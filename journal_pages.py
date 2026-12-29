"""What the Journal pages say: the day cards, one day in full, and the list of entries.

Every sentence and label is made here, so that each client shows the same page. The data is TravelNet's. A time of day
is sent as a moment, for the client to show in the trip's zone; a plain date is a trip day and is shown as written.
"""
from datetime import date

from status_cards import _moment, _plural

MAX_ENTRY_DAYS = 14     # mirrors TravelNet's MAX_COVERS_DAYS
PAGE_SIZE = 25
LONG_TEXT = 280
SPEND_ROWS = 40         # TravelNet sends no more than this for a day

MODES = [{"key": "gaps", "label": "Missing"}, {"key": "all", "label": "Every day"}]
RULE = "A day counts once an entry covers it. A single day written more than 3 days later does not."
PROVENANCE = {"contemporaneous": ("At the time", "green"), "retro": ("Written later", "orange"),
              "drafted_from_telemetry": ("Drafted from data", "orange")}
SOURCES = {"quick": "Quick", "full": "Full", "retro": "Catch-up", "drafted": "Drafted", "import": "Imported"}

SYMBOLS = {"GBP": "£", "USD": "US$", "AUD": "A$", "CAD": "CA$", "NZD": "NZ$", "HKD": "HK$", "EUR": "€", "JPY": "JP¥",
           "VND": "₫"}
NO_PENCE = {"JPY", "KRW", "VND"}

# WMO weather codes (Open-Meteo)
WEATHER = {0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "fog", 51: "light drizzle",
           53: "drizzle", 55: "heavy drizzle", 61: "light rain", 63: "rain", 65: "heavy rain", 71: "light snow",
           73: "snow", 75: "heavy snow", 80: "showers", 81: "showers", 82: "heavy showers", 95: "thunderstorm",
           96: "thunderstorm", 99: "thunderstorm"}


# ── Words ────────────────────────────────────────────────────────────────────

def day_label(iso):
    """"Sat 12 Dec 2026"."""
    d = date.fromisoformat(iso)
    return f"{d:%a} {d.day} {d:%b %Y}"


def span_label(start, end):
    if not start:
        return "—"
    return day_label(start) if not end or start == end else f"{day_label(start)} → {day_label(end)}"


def money(amount, currency):
    currency = currency or "GBP"
    digits = f"{abs(amount):,.0f}" if currency in NO_PENCE else f"{abs(amount):,.2f}"
    symbol = SYMBOLS.get(currency)
    sign = "-" if amount < 0 else ""
    return f"{sign}{symbol}{digits}" if symbol else f"{sign}{currency}\u00a0{digits}"


def money_both(amount, currency, gbp):
    """The amount in the currency it was spent in, with the sterling figure in brackets."""
    local = money(amount, currency)
    return local if currency == "GBP" or gbp is None else f"{local} ({money(gbp, 'GBP')})"


def spend_text(spend):
    if not spend:
        return None
    local = " + ".join(money(e["local"], e["currency"]) for e in spend)
    if all(e["currency"] == "GBP" for e in spend):
        return local
    return f"{local} ({money(sum(e['gbp'] for e in spend), 'GBP')})"


def weather_text(code):
    return None if code is None else WEATHER.get(code, f"code {code}")


def _number(value, places=0):
    text = f"{value:,.{places}f}"
    return text.rstrip("0").rstrip(".") if places else text


def place_line(s):
    return ", ".join(x for x in (s.get("city"), s.get("country")) if x)


def _visit_name(v):
    return v.get("label") or v.get("locality") or v.get("city") or "Unlabelled place"


def facts_text(summary, detail=None):
    """Plain facts for one day, which start Trevor's interview and draft when the day brief cannot be had."""
    s = summary
    lines = [f"Date: {day_label(s['date'])}"]
    if place_line(s):
        lines.append(f"Place: {place_line(s)}")
    if s.get("was_in_transit"):
        lines.append("A travelling day (flight or timezone change).")
    if s.get("steps") is not None:
        distance = f", distance {_number(s['distance_km'], 1)} km" if s.get("distance_km") is not None else ""
        lines.append(f"Steps: {_number(s['steps'])}{distance}")
    spend = (detail or {}).get("spend")
    spend = spend_text(s.get("spend") if spend is None else spend)
    if spend:
        count = f" across {s['transaction_count']} transactions" if s.get("transaction_count") else ""
        lines.append(f"Spend: {spend}{count}")
    if s.get("photo_count"):
        lines.append(f"Photos taken: {s['photo_count']}")
    weather = weather_text(s.get("weathercode"))
    top = s.get("temp_max_c")
    if top is not None or weather:
        parts = [None if top is None else f"max {_number(top)}°C", weather]
        lines.append("Weather: " + ", ".join(p for p in parts if p))
    if s.get("sleep_hours") is not None:
        lines.append(f"Sleep: {_number(s['sleep_hours'], 1)} h")
    if s.get("avg_valence") is not None:
        lines.append(f"Mood check-in average: {_number(s['avg_valence'], 2)} (-1 to 1)")
    if detail:
        visits = [f"{v['label']}" + (f" ({v['duration_mins']} min)" if v.get("duration_mins") else "")
                  for v in detail.get("visits") or [] if v.get("label")]
        if visits:
            lines.append("Known places visited: " + ", ".join(visits))
        spent = [f"{t.get('merchant') or t.get('description') or 'unknown'} {_amount(t)}"
                 + (f" [{t['category']}]" if t.get("category") else "")
                 for t in (detail.get("transactions") or [])[:8]]
        if spent:
            lines.append("Spending: " + "; ".join(spent))
        flights = [f"{f.get('origin_iata') or f.get('origin_city')} → {f.get('destination_iata') or f.get('destination_city')}"
                   for f in detail.get("flights") or []]
        if flights:
            lines.append("Flights: " + ", ".join(flights))
    return "\n".join(lines)


def _amount(t):
    sterling = t.get("amount_gbp")
    return money_both(abs(t["amount"]), t.get("currency"), None if sterling is None else abs(sterling))


def _badge(label, tone):
    return {"label": label, "tone": tone}


# ── Days ─────────────────────────────────────────────────────────────────────

def _card(d):
    entries = d.get("entries") or []
    counted = bool(d.get("counted"))
    weak = bool(entries) and not counted
    weather = weather_text(d.get("weathercode"))
    top = d.get("temp_max_c")
    total = d.get("photos_total") or 0
    photos = d.get("photo_count")
    facts = [
        None if d.get("steps") is None else f"{_number(d['steps'])} steps",
        None if d.get("distance_km") is None else f"{d['distance_km']:.1f} km",
        spend_text(d.get("spend")),
        _plural(photos, "photo") if photos else None,
        None if top is None else f"{_number(top)}°C" + (f" {weather}" if weather else ""),
        None if d.get("sleep_hours") is None else f"{d['sleep_hours']:.1f} h sleep",
    ]
    badges = [
        _badge("Travelling", "orange") if d.get("was_in_transit") else None,
        _badge("Written", "green") if counted else None,
        _badge("Weak entry", "orange") if weak else None,
        _badge("Locked", "gray") if d.get("locked") else None,
        None if d.get("avg_valence") is None else _badge(f"Mood {d['avg_valence']:.2f}", "blue"),
    ]
    snippet = (entries[0].get("snippet") or entries[0].get("text") or "") if weak else ""
    shown = (d.get("photos") or [])[:4]
    return {
        "date": d["date"], "title": day_label(d["date"]), "month": f"{date.fromisoformat(d['date']):%B %Y}",
        "place": place_line(d) or "No location summary yet",
        "facts": [f for f in facts if f], "badges": [b for b in badges if b],
        "weak_text": (snippet[:90] + ("…" if len(snippet) > 90 else "")) or None,
        "photo_ids": shown, "photos_total": total, "photos_more": max(0, total - len(shown)),
        "locked": bool(d.get("locked")), "completed": bool(entries), "facts_text": facts_text(d),
    }


def days(answer, mode):
    cards = [_card(d) for d in answer.get("days") or []]
    missing = mode == "gaps"
    return {
        "mode": mode, "modes": MODES, "rule": RULE if missing else None, "max_entry_days": MAX_ENTRY_DAYS,
        "count_label": _plural(len(cards), "day") + (" with no entry" if missing else ""),
        "empty_text": "Nothing missing. Every day has an entry that counts." if missing else "No days yet.",
        "days": cards,
    }


# ── One day ──────────────────────────────────────────────────────────────────

def _photo(p):
    return {
        "id": p["id"], "taken_at": _moment(p.get("taken_at")), "latitude": p.get("latitude"),
        "longitude": p.get("longitude"), "has_file": bool(p.get("has_file")), "hidden": bool(p.get("hidden")),
        "comment": p.get("comment"), "comment_trevor": bool(p.get("comment_trevor")),
        "description": p.get("description"), "description_status": p.get("description_status"),
        "description_keywords": p.get("description_keywords") or [], "description_version": p.get("description_version"),
        "redescribe_queued": bool(p.get("redescribe_queued")),
    }


def _map_places(visits):
    """One dot for each known place; a place visited twice gets one dot with the total time."""
    seen = {}
    for v in visits:
        if v.get("latitude") is None:
            continue
        key = (round(v["latitude"], 5), round(v["longitude"], 5))
        dot = seen.setdefault(key, {"latitude": v["latitude"], "longitude": v["longitude"], "name": _visit_name(v),
                                    "minutes": 0})
        dot["minutes"] += v.get("duration_mins") or 0
    return [{"latitude": d["latitude"], "longitude": d["longitude"], "name": d["name"],
             "label": d["name"] + (f" · {d['minutes']} min" if d["minutes"] else "")} for d in seen.values()]


def _day_entry(e, day):
    label, tone = PROVENANCE.get(e.get("provenance"), (e.get("provenance") or "Entry", "gray"))
    start = e.get("covers_start") or e.get("local_date") or day
    return {
        "id": str(e["id"]), "badge": _badge(label, tone), "span_label": span_label(start, e.get("covers_end")),
        "note": f"written {_plural(e['lag_days'], 'day')} later" if e.get("lag_days") else None, "text": e["text"],
    }


def day(detail):
    iso = detail["date"]
    s = {**(detail.get("summary") or {}), "date": iso}
    visits = detail.get("visits") or []
    transactions = detail.get("transactions") or []
    photos = [_photo(p) for p in detail.get("photos") or []]
    entries = detail.get("entries") or []
    locked = bool(detail.get("locked"))
    weather = weather_text(s.get("weathercode"))
    top = s.get("temp_max_c")
    spend = detail.get("spend")
    facts = [
        ("Where", place_line(s) or None),
        ("Steps", None if s.get("steps") is None else _number(s["steps"])),
        ("Distance", None if s.get("distance_km") is None else f"{s['distance_km']:.1f} km"),
        ("Spend", spend_text(s.get("spend") if spend is None else spend)),
        ("Photos", str(s["photo_count"]) if s.get("photo_count") else None),
        ("Weather", weather if top is None else f"{_number(top)}°C" + (f" · {weather}" if weather else "")),
        ("Sleep", None if s.get("sleep_hours") is None else f"{s['sleep_hours']:.1f} h"),
    ]
    badges = [
        _badge("Locked", "orange") if locked else None,
        _badge("Entries cannot be changed" if locked else "Has an entry", "green") if entries else None,
        _badge("Travelling", "orange") if s.get("was_in_transit") else None,
    ]
    pending = sum(1 for p in photos if not p["has_file"])
    return {
        "date": iso, "title": day_label(iso), "timezone": s.get("timezone"), "locked": locked,
        "completed": bool(entries), "badges": [b for b in badges if b],
        "facts": [{"label": label, "value": value} for label, value in facts if value],
        "photos_title": f"Photos ({len(photos) - pending})", "photos": photos,
        "photos_pending_text": f"{_plural(pending, 'photo')} from this day not uploaded yet." if pending else None,
        "map": {"track": detail.get("track") or [], "places": _map_places(visits)},
        "visits": [{"arrived_at": _moment(v.get("arrived_at")), "departed_at": _moment(v.get("departed_at")),
                    "name": _visit_name(v),
                    "duration_label": f"{v['duration_mins']} min" if v.get("duration_mins") else None} for v in visits],
        "flights": [{"route": f"{f.get('origin_city') or f.get('origin_iata')} → "
                              f"{f.get('destination_city') or f.get('destination_iata')}",
                     "departed_at": _moment(f.get("departed_at"))} for f in detail.get("flights") or []],
        "spending_title": "Spending (first 40)" if len(transactions) >= SPEND_ROWS else "Spending",
        "spending": [{"at": _moment(t.get("timestamp")), "name": t.get("merchant") or t.get("description") or "Unknown",
                      "category": t.get("category"), "amount": _amount(t)} for t in transactions],
        "entries": [_day_entry(e, iso) for e in entries],
        "facts_text": facts_text(s, detail),
    }


# ── Entries ──────────────────────────────────────────────────────────────────

def _entry(e):
    first = e.get("covers_start") or e.get("local_date")
    last = e.get("covers_end") or first
    locked, hidden = bool(e.get("locked")), e.get("trevor_visible") == 0
    label, tone = PROVENANCE.get(e.get("provenance"), (e.get("provenance") or "Entry", "gray"))
    badges = [_badge(label, tone), _badge(SOURCES.get(e.get("source"), e.get("source") or "Unknown"), "gray"),
              _badge("Locked", "orange") if locked else None,
              _badge("Hidden from Trevor", "trevor") if hidden else None]
    notes = [f"written {_plural(e['lag_days'], 'day')} later" if e.get("lag_days") else None,
             None if e.get("rating") is None else f"rating {e['rating']}",
             None if e.get("energy") is None else f"energy {e['energy']}",
             None if e.get("mood_self") is None else f"mood tap {e['mood_self']}",
             f"#{e['tags']}" if e.get("tags") else None]
    text = e.get("text") or ""
    return {
        "id": str(e["id"]), "span_label": span_label(first, last), "local_date": e.get("local_date") or first,
        "covers_start": first, "covers_end": last, "badges": [b for b in badges if b],
        "note": " · ".join(n for n in notes if n) or None, "text": text,
        "preview": text[:LONG_TEXT] + "…" if len(text) > LONG_TEXT else None,
        "rating": e.get("rating"), "energy": e.get("energy"), "tags": e.get("tags"), "locked": locked, "hidden": hidden,
    }


def _choices(all_label, labels):
    return [{"key": "", "label": all_label}] + [{"key": key, "label": label} for key, label in labels]


def entries(answer, offset):
    rows = answer.get("entries") or []
    total = answer.get("total") or 0
    return {
        "total": total,
        "range_label": f"{offset + 1}–{min(offset + PAGE_SIZE, total)} of {total}" if total else None,
        "newer_offset": max(0, offset - PAGE_SIZE) if offset else None,
        "older_offset": offset + PAGE_SIZE if offset + PAGE_SIZE < total else None,
        "provenances": _choices("Any", ((k, v[0]) for k, v in PROVENANCE.items())),
        "sources": _choices("Any", SOURCES.items()),
        "empty_text": "No entries match.", "entries": [_entry(e) for e in rows],
    }
