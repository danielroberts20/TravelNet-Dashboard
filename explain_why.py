"""Why an Overview card is warning: the reasons behind its figures, worked out here from the database.

The lines this returns are shown under the card and are also the only extra thing Trevor is sent, so what you read is
what leaves the Pi. Keep them to counts, GBP totals, account labels and dates: no merchant or payee names, no single
transactions, no places or coordinates, no device names. Nothing here writes.
"""
import json
import re
from collections import Counter
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

LIST_NIGHTS = 5

# What a suggested action on a finance card means, and why it was suggested (TravelNet database/review/txn_mismatch.py).
_ACTIONS = {"dismiss": "to dismiss", "accept_api": "to accept the bank's figure", "snooze": "to check again later"}
_CODES = {
    "zero_amount": "zero amount", "before_link": "from before the account was linked", "rounding": "rounding",
    "charge_vs_settled": "charge and settled amounts", "conversion_rate": "exchange rate", "date_basis": "which date is used",
    "weekend": "weekend booking", "month_end": "month end", "pending_vs_booked": "still pending",
    "statement_not_uploaded": "statement not uploaded yet",
}
_TYPES = {
    "missing_in_manual": "in the bank feed but not on the statement",
    "missing_in_api": "on the statement but not in the bank feed",
    "amount_mismatch": "where the amounts differ",
    "date_mismatch": "where the dates differ",
    "weak_match": "possible matches to confirm",
}
# Card line label -> the builder that explains it, per card. Only lines that are not ok are explained.
_EXPLAINS = {
    "finance": {"Review": "finance_review", "Categoriser": "categoriser", "Bank API": "bank_api", "Manual uploads": "uploads"},
    "location": {"Address lookups": "lookups", "Review": "location_review"},
    "health": {"Review": "health_review", "Data gaps": "gaps"},
}
_LINKS = {
    "finance_review": "/review?area=finance", "categoriser": "/finance/transactions", "bank_api": "/system/data?area=finance&open=bank",
    "uploads": "/system/data?area=finance&open=uploads", "lookups": "/system/data?area=location&open=geo", "location_review": "/review?area=location",
    "health_review": "/review?area=health", "gaps": "/system/data?area=health&open=gaps",
}


def build(conn, table_exists, card: str, lines: list, *, deployments=lambda: [], now: datetime) -> list:
    """``[{label, link, lines: [sentence]}]`` for the card's lines that are not ok. A part that fails is left out."""
    wanted = _EXPLAINS.get(card, {})
    ctx = {"conn": conn, "has": lambda t: table_exists(conn, t), "deployments": deployments, "now": now}
    out = []
    for line in lines:
        if not isinstance(line, dict) or line.get("status") == "ok":
            continue
        name = wanted.get(line.get("label"))
        if not name:
            continue
        try:
            text = _BUILDERS[name](ctx)
        except Exception:       # one odd table must not cost the other reasons
            text = []
        if text:
            out.append({"label": line["label"], "link": _LINKS[name], "lines": text})
    return out


# ── small helpers ────────────────────────────────────────────────────────────

def _n(count: int, one: str, many: str = None) -> str:
    return f"{count:,} {one if count == 1 else (many or one + 's')}"


def _day(value) -> str:
    try:
        d = datetime.fromisoformat(str(value)[:10])
    except ValueError:
        return str(value)[:10]
    return f"{d:%a} {d.day} {d:%b}"


def _columns(conn, table: str) -> set:
    return {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}


def _open_items(ctx, domain: str) -> list:
    if not ctx["has"]("review_queue"):
        return []
    cols = _columns(ctx["conn"], "review_queue")
    extra = [c for c in ("payload", "explanation", "severity", "suggested_action", "snoozed_until", "deferred_at") if c in cols]
    sql = f"SELECT {', '.join(['kind', 'created_at', *extra])} FROM review_queue WHERE domain = ? AND status = 'open'"
    return [dict(r) for r in ctx["conn"].execute(sql, (domain,))]


def _json(text) -> dict:
    try:
        d = json.loads(text) if text else {}
    except ValueError:
        return {}
    return d if isinstance(d, dict) else {}


def _split_snoozed(items: list) -> tuple:
    """(items in the inbox now, how many are snoozed). The card counts both; only the first are worth explaining."""
    active = [i for i in items if not i.get("snoozed_until")]
    return active, len(items) - len(active)


def _left_out(active: list, snoozed: int) -> list:
    out = []
    later = sum(1 for i in active if i.get("deferred_at"))
    if later:
        out.append(f"You chose ask me later on {later} of these.")
    if snoozed and active:
        out.append(f"{_n(snoozed, 'snoozed item is', 'snoozed items are')} left out.")
    elif snoozed:
        out.append("The only open item is snoozed, so there is nothing to review now." if snoozed == 1 else
                   f"All {snoozed} open items are snoozed, so there is nothing to review now.")
    return out


def _account_label(ctx, source: str) -> str:
    m = re.fullmatch(r"\d+_([A-Z]{3})", source or "")
    if not m:
        return (source or "another account").title()
    row = ctx["conn"].execute("SELECT bank FROM transactions WHERE source = ? AND bank IS NOT NULL LIMIT 1", (source,)).fetchone() \
        if ctx["has"]("transactions") else None
    return f"{row[0] if row else 'Bank'} {m[1]}"


def _job(ctx, name: str) -> dict:
    """When a scheduled job last ran and next runs, in the schedule's own timezone. Empty if Prefect cannot say."""
    try:
        dep = next((d for d in ctx["deployments"]() if (d.get("name") or "").lower() == name.lower()), None)
    except Exception:
        return {}
    if not dep:
        return {}
    out = {}
    sched = dep.get("schedule") or {}
    if sched.get("next_run_epoch") and not dep.get("paused"):
        when = datetime.fromtimestamp(sched["next_run_epoch"], ZoneInfo(sched.get("timezone") or "UTC"))
        out["next"] = f"{when:%a} {when.day} {when:%b} at {when:%H:%M}"
    runs = [r for r in (dep.get("last_auto_run"), dep.get("last_manual_run")) if r and r.get("start_time_iso")]
    if runs:
        last = max(runs, key=lambda r: r["start_time_iso"])
        out["last_iso"] = last["start_time_iso"]
        out["last"] = _day(last.get("start_time") or last["start_time_iso"])
        out["last_state"] = last.get("state_type")
    out["paused"] = bool(dep.get("paused"))
    return out


# ── finance ──────────────────────────────────────────────────────────────────

def _finance_review(ctx) -> list:
    items, snoozed = _split_snoozed(_open_items(ctx, "finance"))
    suggested, unsure, other = [], [], Counter()
    for item in items:
        expl = _json(item.get("explanation"))
        if item["kind"] != "txn_mismatch" or not expl:
            other[item["kind"].replace("_", " ")] += 1
        elif (expl.get("suggestion") or {}).get("action") in _ACTIONS:
            suggested.append((item, expl))
        else:
            unsure.append((item, expl))
    out = []
    if suggested:
        groups = Counter((e["suggestion"]["action"], e["suggestion"].get("code")) for _, e in suggested)
        parts = []
        for action, words in _ACTIONS.items():
            codes = [(c, n) for (a, c), n in groups.most_common() if a == action]
            if codes:
                why = ", ".join(f"{n} {_CODES.get(c, str(c).replace('_', ' '))}" for c, n in codes)
                parts.append(f"{sum(n for _, n in codes)} {words} ({why})")
        out.append(f"{_n(len(suggested), 'item has', 'items have')} a suggested answer: {'; '.join(parts)}.")
    if unsure:
        total = sum(abs(i.get("severity") or 0) for i, _ in unsure)
        groups = Counter((e.get("type"), (e.get("scope") or {}).get("source")) for _, e in unsure)
        top = groups.most_common(3)
        parts = [f"{n} {_account_label(ctx, src)} {_TYPES.get(typ, 'of another kind')}" for (typ, src), n in top]
        rest = len(unsure) - sum(n for _, n in top)
        if rest:
            parts.append(f"{rest} others")
        money = f", £{total:,.0f} between them" if total >= 1 else ""
        out.append(f"{_n(len(unsure), 'needs', 'need')} a look by hand{money}: {'; '.join(parts)}.")
    for kind, n in other.most_common():
        out.append(f"{n} waiting under {kind}.")
    return out + _left_out(items, snoozed)


def _normalise(value) -> str:
    """Matches TravelNet's database/transaction/feedback.normalise_merchant."""
    return " ".join((value or "").lower().split())


def _categoriser(ctx) -> list:
    conn, has = ctx["conn"], ctx["has"]
    if not has("transactions"):
        return []
    live = "is_internal = 0 AND COALESCE(state, '') != 'PENDING'"
    waiting = conn.execute(f"SELECT merchant, amount FROM transactions WHERE category IS NULL AND {live}").fetchall()
    low = conn.execute(f"SELECT COUNT(*) FROM transactions WHERE category IS NOT NULL AND confidence <= 0.5 AND {live}").fetchone()[0]
    out = []
    if waiting:
        job = _job(ctx, "Categorise Transactions")
        when = f"; its next run is {job['next']}" if job.get("next") else ("; its schedule is paused" if job.get("paused") else "")
        last = f", last run {job['last']}" if job.get("last") else ""
        out.append(f"{_n(len(waiting), 'transaction is', 'transactions are')} waiting for the categoriser{last}{when}.")
        if job.get("last_state") in ("FAILED", "CRASHED"):
            out.append("Its last run failed, so check that before waiting for the next one.")
        if has("category_feedback"):
            # The categoriser reuses your decision for a merchant you have only ever filed one way (money in and out apart).
            answers: dict = {}
            for r in conn.execute("SELECT t.merchant, t.amount, f.category, f.sub_category FROM category_feedback f "
                                  "JOIN transactions t ON t.id = f.id AND t.source = f.source AND t.currency = f.currency "
                                  "WHERE TRIM(COALESCE(t.merchant, '')) != ''"):
                answers.setdefault((_normalise(r[0]), r[1] < 0), set()).add((r[2], r[3]))
            known = sum(1 for m, a in waiting if _normalise(m) and len(answers.get((_normalise(m), a < 0), ())) == 1)
            if known:
                out.append(f"{known} of the {len(waiting)} are from merchants you have filed before, so that run fills "
                           f"them in without asking the model.")
    if low:
        out.append(f"{_n(low, 'categorised transaction has', 'categorised transactions have')} low confidence.")
    return out


def _bank_api(ctx) -> list:
    if not ctx["has"]("bank_accounts"):
        return []
    rows = ctx["conn"].execute("SELECT last_sync_at, last_error, consent_renewal_due FROM bank_accounts "
                               "WHERE mode != 'off' AND COALESCE(sandbox, 0) = 0").fetchall()
    out = []
    failing = sum(1 for r in rows if r[1])
    if failing:
        out.append(f"{_n(failing, 'account')} reported an error on the last sync.")
    synced = max((r[0] for r in rows if r[0]), default=None)
    if synced:
        out.append(f"The newest sync was {_day(synced)}; it normally runs every 3 hours.")
    due = min((r[2] for r in rows if r[2]), default=None)
    if due:
        out.append(f"The next bank consent renewal is due {_day(due)}.")
    return out


def _uploads(ctx) -> list:
    if not ctx["has"]("upload_log"):
        return []
    return [f"{r[0].title()}: newest statement runs to {_day(r[1])}, uploaded {_day(r[2])}."
            for r in ctx["conn"].execute("SELECT source, MAX(period_end), MAX(uploaded_at) FROM upload_log GROUP BY source")
            if r[1] and r[2]]


# ── location ─────────────────────────────────────────────────────────────────

def _lookups(ctx) -> list:
    if not ctx["has"]("places"):
        return []
    cols = _columns(ctx["conn"], "places")
    created = "created_at" if "created_at" in cols else "NULL"
    rows = ctx["conn"].execute(f"SELECT {created}, geocoded_at FROM places "
                               "WHERE (geocoded_at IS NULL OR raw_json IS NULL) AND lat_snap IS NOT NULL").fetchall()
    if not rows:
        return []
    job = _job(ctx, "Geocode Places")
    oldest = min((r[0] for r in rows if r[0]), default=None)
    since = f", the oldest added {_day(oldest)}" if oldest else ""
    out = [f"{_n(len(rows), 'place is', 'places are')} waiting for an address{since}."]
    tried = sum(1 for r in rows if r[1])
    if tried:
        out.append(f"{tried} already had a lookup that returned nothing usable.")
    when = [f"last ran {job['last']}"] if job.get("last") else []
    if job.get("next"):
        when.append(f"next runs {job['next']}")
    if when:
        out.append(f"The daily lookup job {' and '.join(when)}.")
    if job.get("paused"):
        out.append("The lookup job's schedule is paused, so this will not clear on its own.")
    elif job.get("last_state") in ("FAILED", "CRASHED"):
        out.append("Its last run failed.")
    elif oldest and job.get("last_iso") and _before(oldest, job["last_iso"]) and not tried:
        out.append("A place was already waiting when the job last ran, so check that run.")
    elif job.get("next"):
        out.append("Nothing to do unless it is still waiting after that run.")
    return out


def _before(a: str, b: str) -> bool:
    def parse(s):       # SQLite stamps carry no zone and are UTC
        d = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    try:
        return parse(a) < parse(b)
    except ValueError:
        return False


def _location_review(ctx) -> list:
    items, snoozed = _split_snoozed(_open_items(ctx, "location"))
    kinds = Counter(i["kind"] for i in items)
    out = [f"{n} waiting under {kind.replace('_', ' ')}." for kind, n in kinds.most_common()]
    return out + _left_out(items, snoozed)


# ── health ───────────────────────────────────────────────────────────────────

def _health_review(ctx) -> list:
    items, snoozed = _split_snoozed(_open_items(ctx, "health"))
    nights = sorted((p for p in (_json(i.get("payload")) for i in items if i["kind"] == "sleep_overlap") if p.get("night")),
                    key=lambda p: p["night"], reverse=True)
    out = []
    if nights:
        shown = ", ".join(f"{_day(p['night'])} ({p.get('minutes')} min)" for p in nights[:LIST_NIGHTS])
        more = f" and {len(nights) - LIST_NIGHTS} earlier" if len(nights) > LIST_NIGHTS else ""
        out.append(f"{_n(len(nights), 'night has', 'nights have')} overlapping sleep records, so that time may be counted "
                   f"twice: {shown}{more}.")
    spikes = sum(1 for i in items if i["kind"] == "hr_spike")
    if spikes:
        out.append(f"{_n(spikes, 'heart rate sample is', 'heart rate samples are')} outside a plausible range, usually a "
                   f"sensor misreading.")
    for kind, n in Counter(i["kind"] for i in items if i["kind"] not in ("sleep_overlap", "hr_spike")).most_common():
        out.append(f"{n} waiting under {kind.replace('_', ' ')}.")
    if items:
        out.append("Review can dismiss or postpone these; it does not change the recorded figures.")
    return out + _left_out(items, snoozed)


def _gaps(ctx) -> list:
    if not ctx["has"]("health_gap_events"):
        return []
    r = ctx["conn"].execute("SELECT COUNT(*), MIN(window_start), COALESCE(SUM(critical = 1), 0) FROM health_gap_events "
                            "WHERE status IN ('open', 'confirmed')").fetchone()
    if not r[0]:
        return []
    critical = f", {r[2]} of them critical" if r[2] else ""
    return [f"{_n(r[0], 'gap is', 'gaps are')} open{critical}, the oldest from {_day(r[1])}."]


_BUILDERS = {
    "finance_review": _finance_review, "categoriser": _categoriser, "bank_api": _bank_api, "uploads": _uploads,
    "lookups": _lookups, "location_review": _location_review, "health_review": _health_review, "gaps": _gaps,
}
