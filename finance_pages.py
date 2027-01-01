"""The Finance pages (Spending, Transactions, Merchants, Sources), worked out on the server.

Every client shows the same figures and words. Pure functions over the reads in finance_hub.py and the Backups answer:
no database, no network. api_v1.py serves them; its docstring lists the shapes.
"""

from datetime import timedelta
import re

from status_cards import (BAD, OK, UNKNOWN, WARN, _ago, _backup_info, _days_until, _freshness, _is_stale, _moment,
                          _plural, backups_card, bank_api, fx, manual_uploads)

_RANK = {BAD: 3, WARN: 2, UNKNOWN: 1, OK: 0}
SOURCES_PAGE = "/system/data?area=finance"


def money(n, currency="GBP"):
    """"£1,234.00" for sterling; other currencies keep their code. None stays None."""
    if n is None:
        return None
    v = float(n)
    digits = f"{abs(v):,.2f}"
    sign = "-" if v < 0 and digits != "0.00" else ""
    return f"{sign}£{digits}" if currency == "GBP" else f"{sign}{digits} {currency}"


def _day(value):
    """The plain date at the start of a stored moment, or None."""
    return str(value)[:10] if value else None


def _consent_problem(accounts, now):
    """The sentence for a bank consent that needs renewing when that is all that is wrong with the feed, else None."""
    active = [a for a in accounts or [] if not a.get("sandbox") and a.get("mode") != "off"]
    synced = max((a["last_sync_at"] for a in active if a.get("last_sync_at")), default=None)
    if any(a.get("last_error") for a in active) or _freshness(synced, 6, 24, now) != OK:
        return None
    days = [d for d in (_days_until(a.get("consent_renewal_due"), now) for a in active) if d is not None]
    if not days or min(days) > 14:
        return None
    return "Bank consent has expired" if min(days) <= 0 else f"Bank consent renews in {_plural(min(days), 'day')}"


def line(s, backups, now):
    """The one line at the top of each Finance page: quiet when the feeds are fine, a link to the problem when not."""
    if not (s.get("totals") or {}).get("n"):
        return {"status": UNKNOWN, "text": "No transactions yet", "link": None}
    problems = []
    bank = bank_api(s.get("accounts"), now)
    if bank["status"] in (WARN, BAD):
        problems.append((bank["status"], _consent_problem(s.get("accounts"), now) or f"Bank feed: {bank['detail']}"))
    uploads = manual_uploads(s.get("sources"), backups, now)
    if uploads["status"] == WARN:
        problems.append((WARN, f"Uploads out of date: {uploads['detail']}"))
    if backups is None:
        problems.append((UNKNOWN, "Could not check the uploads, rates and backups"))
    else:
        if fx(s.get("fx_latest"), backups)["status"] == WARN:
            problems.append((WARN, "Exchange rates are out of date"))
        saved = backups_card(backups)
        if saved["status"] == BAD:
            problems.append((BAD, f"Backups: {saved['headline']}"))
    if not problems:
        real = [a for a in s.get("accounts") or [] if not a.get("sandbox") and a.get("mode") != "off"]
        synced = max((a["last_sync_at"] for a in real if a.get("last_sync_at")), default=None)
        uploaded = max((x["last_upload"] for x in s.get("sources") or [] if x.get("last_upload")), default=None)
        bits = [f"bank synced {_ago(synced, now)}" if synced else None,
                f"last upload {_ago(uploaded, now)}" if uploaded else None]
        told = ", ".join(b for b in bits if b)
        return {"status": OK, "text": "Up to date" + (f". {told[0].upper()}{told[1:]}" if told else ""), "link": None}
    problems.sort(key=lambda p: -_RANK[p[0]])
    status, text = problems[0]
    if len(problems) > 1:
        text += f", and {len(problems) - 1} more"
    return {"status": status, "text": text, "link": SOURCES_PAGE}


def _head(s, backups, now):
    return {"line": line(s, backups, now), "review_count": (s.get("queue") or {}).get("total") or 0}


# ── Spending ─────────────────────────────────────────────────────────────────

def story(payload, now):
    """Trevor's latest weekly spending story, or None until there is one."""
    items = (payload or {}).get("items") or []
    item = items[0] if items else None
    said = (item or {}).get("explanation")
    if not said or not said.get("summary"):
        return None
    subject = str(item.get("subject") or "")
    return {
        "week_to": subject.removeprefix("weekly:")[:10] if subject.startswith("weekly:") else None,
        "made_ago": _ago(item.get("created_at"), now),
        "summary": said["summary"],
        "reasons": [r["text"] for r in said.get("reasons") or [] if r.get("text")],
        "uncertainty": said.get("uncertainty") or None,
    }


def _daily(s, days, now):
    """Every day of the window, with nought for a day with no spending, so the line has no gaps."""
    spent = {d["day"]: d["gbp"] or 0 for d in s.get("daily_spend") or []}
    first = now.date() - timedelta(days=days)
    every = {(first + timedelta(days=n)).isoformat() for n in range(days + 1)} | set(spent)
    return [{"day": day, "gbp": spent.get(day, 0), "text": money(spent.get(day, 0))} for day in sorted(every)]


def _overall(s):
    """Spending since the first transaction, before and after what friends and shops paid back. None without any."""
    o = s.get("overall") or {}
    if not o.get("spent"):
        return None
    back = o.get("paid_back") or 0
    return {"since": _day(o.get("first")), "spent": money(o["spent"]), "paid_back": money(back),
            "after": money(o["spent"] - back)}


def spending(s, trevor_story, backups, now):
    days = s.get("spend_days") or 30
    window, totals, names = s.get("window") or {}, s.get("totals") or {}, s.get("names") or {}
    spent, back = window.get("spent") or 0, window.get("paid_back") or 0
    daily = _daily(s, days, now)
    peak = max(daily, key=lambda d: d["gbp"], default=None)
    categories = s.get("spend_by_category") or []
    largest = max([c["gbp"] or 0 for c in categories] + [1])
    return {
        **_head(s, backups, now),
        "days": days,
        "spent": {"label": f"Spent in {days} days", "value": money(spent), "note": f"About {money(spent / days)} a day",
                  "after": f"{money(spent - back)} after paybacks" if back else None},
        "overall": _overall(s),
        "tiles": [
            {"key": "received", "label": f"Received in {days} days", "value": money(window.get("received") or 0),
             "note": "Not counting your own transfers", "since": None},
            {"key": "transactions", "label": "Transactions", "value": f"{totals.get('n') or 0:,}", "note": None,
             "since": _day(totals.get("first"))},
            {"key": "named", "label": "Named", "value": f"{names.get('named') or 0:,}",
             "note": _plural(names.get("rules") or 0, "name rule"), "since": None},
        ],
        "daily": daily,
        "peak": {"day": peak["day"], "text": peak["text"]} if peak and peak["gbp"] > 0 else None,
        "categories": [{"label": c["category"], "count": c["n"], "value": money(c["gbp"] or 0),
                        "share": round(max(0, c["gbp"] or 0) / largest, 4)} for c in categories],
        "merchants": [{"name": m["name"], "count": m["n"], "value": money(m["gbp"] or 0), "versions": m.get("versions") or 0}
                      for m in s.get("top_merchants") or []],
        "story": story(trevor_story, now),
    }


# ── Transactions ─────────────────────────────────────────────────────────────

def _transaction(t):
    raw = t.get("merchant") or t.get("description")
    currency = t["currency"]
    name = t.get("display_name") or t.get("combined")      # a name for this payment beats the merchant's
    return {
        "key": f"{t['source']}|{currency}|{t['id']}",
        "day": _day(t.get("timestamp")),
        "title": name or raw or "No description",
        "original": raw if name and raw and raw != name else None,
        "amount": money(t.get("amount"), currency),
        "sterling": money(t.get("amount_gbp")) if currency != "GBP" else None,
        "incoming": (t.get("amount") or 0) > 0,
        "category": t.get("category"),
        "sub_category": t.get("sub_category") or None,
        "place": t.get("place"),
        "sub_place": t.get("sub_place"),
        "by_rule": t.get("origin") == "rule",
        "note": t.get("note"),
        "named": bool(name or t.get("known_place_id") or t.get("note")),
        # What the naming sheet and the name routes need, under the names those routes use.
        "edit": {"id": t["id"], "source": t["source"], "currency": currency, "amount": t.get("amount"),
                 "merchant": t.get("merchant"), "description": t.get("description"),
                 "timestamp": t.get("timestamp"), "display_name": t.get("display_name"),
                 "known_place_id": t.get("known_place_id"), "sub_place_id": t.get("sub_place_id"),
                 "note_id": t.get("note_id"), "note": t.get("note")},
    }


def _note_state(n):
    status = n.get("status")
    if status == "matched":
        if n.get("matched_table") == "transactions_staging":
            return "Matched", OK, "Paired with a bank feed row that is not in the list yet"
        return "Matched", OK, "Paired with a transaction in the list"
    if status == "ambiguous":
        return "Needs review", WARN, "More than one transaction fits. Settle it in Review."
    if status == "expired":
        return "No match", BAD, "No transaction appeared after the bank feed had moved past this note"
    return "Waiting", UNKNOWN, "Waiting for the bank feed or a statement to bring the transaction in"


def spend_note(n):
    label, status, why = _note_state(n)
    amount = n.get("amount")
    return {
        "id": n["id"], "text": n["description"], "merchant": n.get("merchant"), "bank": n.get("bank"),
        "noted_at": _moment(n.get("noted_at")),
        "amount": money(-amount, n.get("currency") or "GBP") if amount is not None else None,
        "status": status, "status_label": label, "why": why,
        "hint": None if n.get("status") == "matched"
        else "To pair it yourself, open the transaction and pick this note in its note box.",
    }


def _choices(key, label, everything, options):
    return {"key": key, "label": label,
            "options": [{"value": "", "label": everything}] + [{"value": v, "label": t} for v, t in options]}


def transaction_filters(found):
    """``found`` is finance_hub.filter_values: what the stored transactions actually hold."""
    return [
        _choices("source", "Source", "All sources", [(v, v) for v in found["sources"]]),
        _choices("currency", "Currency", "All currencies", [(v, v) for v in found["currencies"]]),
        _choices("category", "Category", "All categories",
                 [("__none__", "Uncategorised")] + [(v, v) for v in found["categories"]]),
        _choices("named", "Named", "Named or not", [("yes", "Named"), ("no", "Not named")]),
    ]


def transactions(s, data, found, notes, backups, now):
    total, limit, offset = data["total"], data["limit"], data["offset"]
    last = min(offset + limit, total)
    return {
        **_head(s, backups, now),
        "filters": transaction_filters(found),
        "items": [_transaction(t) for t in data["items"]],
        "total": total,
        "range_text": f"{offset + 1:,} to {last:,} of {total:,}" if data["items"] else "None",
        "newer_offset": max(0, offset - limit) if offset > 0 else None,
        "older_offset": offset + limit if offset + limit < total else None,
        "notes": [spend_note(n) for n in notes],
    }


# ── Merchants ────────────────────────────────────────────────────────────────

def merchants(s, rules, unnamed, groups, backups, now):
    return {
        **_head(s, backups, now),
        "groups": [{
            "id": g["id"], "name": g["name"], "total": money(g.get("gbp") or 0),
            "sub": f"{_plural(g.get('versions') or 0, 'version')} · {_plural(g.get('n') or 0, 'payment')}",
        } for g in groups],
        "rules": [{
            "id": r["id"], "merchant": r["merchant_key"], "name": r.get("friendly_name"),
            "usual": money(r.get("amount_centre"), r.get("currency") or "GBP"),
            "place": r.get("place"), "sub_place": r.get("sub_place"),
            "applied": r.get("applied_count") or 0,
            "applied_text": f"{r.get('applied_count') or 0} named",
            "confirm": f"Remove this rule and the {_plural(r.get('applied_count') or 0, 'name')} it applied?",
        } for r in rules],
        "unnamed": [{
            "name": m["name"], "count": m["n"], "total": money(m.get("gbp") or 0),
            "amount": m.get("amount"), "currency": m["currency"],
            "tx": {"id": m["id"], "source": m["source"], "currency": m["currency"], "amount": m.get("amount"),
                   "merchant": m["name"]},
        } for m in unnamed],
    }


# ── Sources ──────────────────────────────────────────────────────────────────

_SECRET = re.compile(r"https?://\S+|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{13,}\b"
                     r"|\b(?=[A-Za-z_]*\d)(?=\d*[A-Za-z_])[A-Za-z0-9_]{12,}\b|\b\d{6,}\b")


def _clean_error(text):
    return _SECRET.sub("…", str(text)) if text else None


def _account(a, now):
    mode = a.get("mode") or "off"
    days = _days_until(a.get("consent_renewal_due"), now)
    sync = _freshness(a.get("last_sync_at"), 6, 24, now)
    if a.get("last_error"):
        state = (BAD, "Failing")
    elif mode == "off":
        state = (UNKNOWN, "Off")
    else:
        state = (sync, {OK: "Syncing", WARN: "Late", BAD: "Stale", UNKNOWN: "Never synced"}[sync])
    name = " · ".join(x for x in (a.get("institution") or a.get("provider"), a.get("name")) if x)
    kind = " ".join(x for x in (a.get("currency"), a.get("account_type")) if x)
    if days is None:
        consent = (UNKNOWN, None)
    elif days <= 0:
        consent = (BAD, "Consent expired")
    else:
        consent = (WARN if days <= 14 else OK, f"Consent renews in {_plural(days, 'day')}")
    return {
        "id": str(a["id"]), "title": name, "kind": kind, "sandbox": bool(a.get("sandbox")), "mode": mode,
        "status": state[0], "status_label": state[1], "error": _clean_error(a.get("last_error")),
        "synced": None if mode == "off" else _ago(a.get("last_sync_at"), now),
        "newest_day": _day(a.get("shadow_last_txn")), "shadow_rows": a.get("shadow_rows") or 0,
        "consent": consent[1], "consent_status": consent[0],
    }


def _backup_state(source, backups):
    info = _backup_info(backups, "wise" if source.startswith("wise") else source)
    if not info:
        return None
    if info.get("error"):
        return {"status": BAD, "label": "Backup failed"}
    return {"status": WARN, "label": "Backup stale"} if _is_stale(info) else {"status": OK, "label": "Backup fresh"}


def sources(s, backups, now):
    return {
        **_head(s, backups, now),
        "accounts": [_account(a, now) for a in s.get("accounts") or []],
        "sources": [{
            "source": x["source"], "rows": x.get("rows") or 0, "rows_text": _plural(x.get("rows") or 0, "row"),
            "newest_day": _day(x.get("last_txn")),
            "uploaded": _ago(x["last_upload"], now) if x.get("last_upload") else None,
            "covered_to": _day(x.get("covered_to")),
            "backup": _backup_state(x["source"], backups),
        } for x in s.get("sources") or []],
    }
