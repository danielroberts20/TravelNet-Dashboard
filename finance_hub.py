"""Finance hub routes: the numbers and lists behind the Finance page, and relays for its writes.

Reads come straight from the database (mounted read-only). Writes never do: each one is forwarded to TravelNet, and only
the fields the page is expected to send are passed on. ``register`` is called once from app.py, which passes in its own
helpers so this file needs nothing from app.py at import time.

    GET  /api/hub/finance                   readiness cards and stats in one call
    GET  /api/finance/transactions          the transaction list, with names and places, filtered
    GET  /api/finance/spend-notes           the latest spend notes (Shortcut answers) with their match status
    GET  /api/finance/aliases               the name rules and how many transactions each named
    GET  /api/finance/unnamed-merchants     frequent merchants nobody has named yet (the best rules to make)
    GET  /api/finance/merchant-versions     every way a merchant has been written, for combining (relay)
    POST /api/finance/merchant-groups       combine versions into one merchant (relay)
    PUT  /api/finance/merchant-groups/<id>  change its name or versions (relay)
    DELETE /api/finance/merchant-groups/<id> split it again (relay)
    GET  /api/finance/places                known places and their sub-places, for the picker
    GET  /api/finance/similar               look-alike counts for one transaction (relay)
    GET  /api/review-queue[/counts]         the shared review queue (relay)
    POST /api/review-queue/<id>/<action>    resolve, dismiss or reopen an item (relay)
    GET  /api/review-queue/<id>             one item with its explanation and history (relay)
    POST /api/review-queue/<id>/action      accept, edit, dismiss with a reason, snooze, ask later (relay)
    POST /api/review-queue/actions/<n>/undo undo the newest action on an item (relay)
    GET  /api/review-queue/recent           the newest answers on one hub, with Undo (relay)
    POST /api/review-queue/category-answers/<n>/undo  undo one category spot check answer (relay)
    POST /api/finance/aliases/preview       what a rule would match (relay)
    POST /api/finance/aliases               make a rule and apply it (relay)
    DELETE /api/finance/aliases/<id>        remove a rule and what it applied (relay)
    POST /api/finance/aliases/apply         run every rule again (relay)
    POST /api/finance/category-sample       top the category spot check up in the review queue (relay)
    PUT  /api/finance/annotation            name or place one transaction (relay)
    POST /api/finance/annotation/clear      clear one transaction's name and place (relay)
    PUT  /api/finance/spend-note            add, reword or pair a spend note (relay)
    DELETE /api/finance/spend-note/<id>     delete a spend note (relay)
"""

import re
from datetime import datetime, timedelta, timezone

from flask import jsonify, request  # type: ignore

from plain_errors import plain

LIST_MAX = 200
SPEND_DAYS = 30
TX_KEY = ("id", "source", "currency")
# A bank statement still lists failed and reversed payments. No money moved, so no total counts them.
NOT_SPENT = "COALESCE(state, '') NOT IN ('FAILED', 'DECLINED', 'REVERTED')"
REVIEW_ACTIONS = ("resolve", "dismiss", "reopen")
# What a review card may send as `params`: TravelNet validates the values, this only limits which keys pass through.
# Every field a review card can send with an answer; anything left out here never reaches TravelNet.
REVIEW_PARAM_KEYS = ("reason", "note", "until", "amount", "timestamp", "description", "category", "sub_category",
                     "modes", "value", "name", "type", "radius_m",
                     "origin_iata", "destination_iata", "departed_at", "arrived_at", "airline", "flight_number")


# Money that came back for something already counted as spending: friends paying their share, and refunds. Pay, gifts and
# the owner's own transfers are not. An uncategorised credit is left out until it has a category.
PAID_BACK = ("amount_gbp > 0 AND (sub_category = 'Refund' OR category NOT IN "
             "('Income', 'Transfers', 'Savings & Investments', 'Gifts & Donations', 'Debt Repayment'))")


def _spent_and_back(conn, since=""):
    """{spent, paid_back, first} since a moment, or over the whole ledger."""
    return dict(conn.execute(
        "SELECT ROUND(COALESCE(-SUM(CASE WHEN amount_gbp < 0 THEN amount_gbp END), 0), 2) AS spent, "
        f"ROUND(COALESCE(SUM(CASE WHEN {PAID_BACK} THEN amount_gbp END), 0), 2) AS paid_back, MIN(timestamp) AS first "
        f"FROM transactions WHERE is_internal = 0 AND is_interest = 0 AND {NOT_SPENT} AND timestamp >= ?", (since,)).fetchone())


def _rows(conn, sql, args=()):
    return [dict(r) for r in conn.execute(sql, args).fetchall()]


def _merchant_expr(alias=""):
    p = f"{alias}." if alias else ""
    return f"COALESCE(NULLIF({p}merchant, ''), NULLIF({p}payee, ''), NULLIF({p}description, ''), '(no description)')"


def _combined(conn, table_exists):
    """(join, id, name) for the merchants the owner combined; a database from before that has no such tables."""
    if not table_exists(conn, "transaction_merchants"):
        return "", "NULL", "NULL"
    return (" LEFT JOIN transaction_merchants tm ON tm.id = t.id AND tm.source = t.source AND tm.currency = t.currency "
            "LEFT JOIN merchant_groups mg ON mg.id = tm.group_id"), "mg.id", "mg.name"


def build_summary(conn, table_exists, now: datetime | None = None) -> dict:
    """Everything the hub's status strip and Overview tab show. Tolerates tables that do not exist yet."""
    now = now or datetime.now(timezone.utc)
    since = (now - timedelta(days=SPEND_DAYS)).strftime("%Y-%m-%dT%H:%M:%SZ")
    has = lambda t: table_exists(conn, t)  # noqa: E731
    out: dict = {"generated_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "spend_days": SPEND_DAYS}

    if has("transactions"):
        t = conn.execute(
            "SELECT COUNT(*) AS n, MIN(timestamp) AS first, MAX(timestamp) AS last FROM transactions"
        ).fetchone()
        out["totals"] = dict(t)
        cat = conn.execute(
            "SELECT COALESCE(SUM(category IS NULL), 0) AS uncategorised, "
            "COALESCE(SUM(category IS NOT NULL AND confidence IS NOT NULL AND confidence <= 0.5), 0) AS low_confidence "
            "FROM transactions WHERE is_internal = 0 AND COALESCE(state, '') != 'PENDING'"
        ).fetchone()
        out["categoriser"] = dict(cat)
        out["categoriser"]["reviewed"] = (
            conn.execute("SELECT COUNT(*) FROM category_feedback").fetchone()[0] if has("category_feedback") else 0
        )
        out["spend_by_category"] = _rows(
            conn,
            "SELECT COALESCE(category, 'Uncategorised') AS category, ROUND(-SUM(amount_gbp), 2) AS gbp, COUNT(*) AS n "
            f"FROM transactions WHERE is_internal = 0 AND {NOT_SPENT} AND amount_gbp < 0 AND timestamp >= ? "
            "GROUP BY 1 ORDER BY gbp DESC LIMIT 12", (since,))
        out["daily_spend"] = _rows(
            conn,
            "SELECT substr(timestamp, 1, 10) AS day, ROUND(-SUM(amount_gbp), 2) AS gbp FROM transactions "
            f"WHERE is_internal = 0 AND {NOT_SPENT} AND amount_gbp < 0 AND timestamp >= ? GROUP BY 1 ORDER BY 1", (since,))
        join, group_id, group_name = _combined(conn, table_exists)
        versions = "COUNT(DISTINCT tm.merchant_key)" if join else "0"
        raw = _merchant_expr("t")
        out["top_merchants"] = _rows(
            conn,
            f"SELECT COALESCE({group_name}, {raw}) AS name, ROUND(-SUM(amount_gbp), 2) AS gbp, COUNT(*) AS n, "
            f"{versions} AS versions FROM transactions t{join} "
            f"WHERE is_internal = 0 AND {NOT_SPENT} AND amount_gbp < 0 AND timestamp >= ? "
            f"GROUP BY COALESCE('#' || {group_id}, {raw}) ORDER BY gbp DESC LIMIT 8", (since,))
        row = conn.execute(
            "SELECT ROUND(COALESCE(-SUM(CASE WHEN amount_gbp < 0 THEN amount_gbp END), 0), 2) AS spent, "
            "ROUND(COALESCE(SUM(CASE WHEN amount_gbp > 0 THEN amount_gbp END), 0), 2) AS received "
            f"FROM transactions WHERE is_internal = 0 AND {NOT_SPENT} AND timestamp >= ?", (since,)).fetchone()
        out["window"] = {**dict(row), "paid_back": _spent_and_back(conn, since)["paid_back"]}
        out["overall"] = _spent_and_back(conn)
        sources = {r["source"]: r for r in _rows(
            conn, "SELECT source, COUNT(*) AS rows, MAX(timestamp) AS last_txn FROM transactions GROUP BY source")}
    else:
        out.update(totals={"n": 0, "first": None, "last": None}, categoriser={"uncategorised": 0, "low_confidence": 0,
                   "reviewed": 0}, spend_by_category=[], daily_spend=[], top_merchants=[],
                   window={"spent": 0, "received": 0, "paid_back": 0}, overall={"spent": 0, "paid_back": 0, "first": None})
        sources = {}

    if has("upload_log"):
        for r in _rows(conn, "SELECT source, MAX(uploaded_at) AS last_upload, MAX(period_end) AS covered_to, "
                             "COUNT(*) AS uploads FROM upload_log GROUP BY source"):
            sources.setdefault(r["source"], {"source": r["source"], "rows": 0, "last_txn": None}).update(r)
    out["sources"] = sorted(sources.values(), key=lambda s: s["source"])

    shadow = {}
    if has("transactions_staging"):
        shadow = {r["bank_account_id"]: r for r in _rows(
            conn, "SELECT bank_account_id, COUNT(*) AS rows, MAX(timestamp) AS last_txn FROM transactions_staging "
                  "GROUP BY bank_account_id")}
    accounts = []
    if has("bank_accounts"):
        accounts = _rows(
            conn,
            "SELECT id, provider, institution, name, account_type, currency, sandbox, provider_status, mode, "
            "consent_renewal_due, data_received_at, synced_through, last_sync_at, last_error, source_label "
            "FROM bank_accounts ORDER BY sandbox, CASE mode WHEN 'live' THEN 0 WHEN 'shadow' THEN 1 ELSE 2 END, id")
        for a in accounts:
            s = shadow.get(a["id"], {})
            a["shadow_rows"] = s.get("rows", 0)
            a["shadow_last_txn"] = s.get("last_txn")
            label = a.pop("source_label")
            if a["mode"] == "live" and has("transactions"):     # a live account writes to the ledger, not to staging
                a["shadow_last_txn"] = conn.execute(
                    "SELECT MAX(timestamp) FROM transactions WHERE provider = ? AND source = ? AND currency = ?",
                    (a["provider"], label, a["currency"])).fetchone()[0] or a["shadow_last_txn"]
    out["accounts"] = accounts

    out["fx_latest"] = (
        conn.execute("SELECT MAX(date) FROM fx_rates").fetchone()[0] if has("fx_rates") else None
    )
    out["names"] = {
        "rules": conn.execute("SELECT COUNT(*) FROM transaction_aliases").fetchone()[0] if has("transaction_aliases") else 0,
        "named": conn.execute("SELECT COUNT(*) FROM transaction_annotations").fetchone()[0] if has("transaction_annotations") else 0,
    }
    queue = {"total": 0, "kinds": {}}
    if has("review_queue"):
        for r in conn.execute("SELECT kind, COUNT(*) AS n FROM review_queue WHERE domain = 'finance' AND status = 'open' "
                              "GROUP BY kind"):
            queue["kinds"][r["kind"]] = r["n"]
            queue["total"] += r["n"]
    out["queue"] = queue
    return out


def _live_notes(conn, alias: str = "") -> str:
    """SQL that leaves out deleted notes; a database from before notes could be deleted has no such column."""
    cols = {r[1] for r in conn.execute("PRAGMA table_info(spend_notes)")}
    return f" AND {alias}deleted_at IS NULL" if "deleted_at" in cols else ""


def list_transactions(conn, table_exists, args) -> dict:
    """The transaction list for the Transactions tab. ``args`` is the query string (a werkzeug MultiDict)."""
    annotated = table_exists(conn, "transaction_annotations")
    noted = table_exists(conn, "spend_notes")       # the Shortcut's "what did you buy" notes, paired with a transaction
    combined, _, combined_name = _combined(conn, table_exists)
    where, params = ["1 = 1"], []
    q = (args.get("q") or "").strip()
    if q:
        cols = ["t.merchant", "t.description", "t.payee"] + (["a.display_name"] if annotated else []) + (["sn.description"] if noted else []) + (["mg.name"] if combined else [])
        where.append("(" + " OR ".join(f"{c} LIKE ?" for c in cols) + ")")
        params += [f"%{q}%"] * len(cols)
    for col, key in (("t.source", "source"), ("t.currency", "currency")):
        if args.get(key):
            where.append(f"{col} = ?")
            params.append(args[key])
    cat = args.get("category")
    if cat == "__none__":
        where.append("t.category IS NULL")
    elif cat:
        where.append("t.category = ?")
        params.append(cat)
    if annotated and args.get("named") in ("yes", "no"):
        named = "a.id IS NOT NULL" + (" OR tm.group_id IS NOT NULL" if combined else "")
        where.append(f"({named})" if args["named"] == "yes" else f"NOT ({named})")
    if args.get("internal") != "1":
        where.append("t.is_internal = 0")
    try:
        limit = max(1, min(int(args.get("limit", 50)), LIST_MAX))
        offset = max(0, int(args.get("offset", 0)))
    except ValueError:
        limit, offset = 50, 0
    named_cols = (
        "a.display_name, a.origin, a.alias_id, a.known_place_id, a.sub_place_id, kp.label AS place, sp.name AS sub_place"
        if annotated else
        "NULL AS display_name, NULL AS origin, NULL AS alias_id, NULL AS known_place_id, NULL AS sub_place_id, "
        "NULL AS place, NULL AS sub_place"
    )
    joins = (
        "LEFT JOIN transaction_annotations a ON a.id = t.id AND a.source = t.source AND a.currency = t.currency "
        "LEFT JOIN known_places kp ON kp.id = a.known_place_id LEFT JOIN sub_places sp ON sp.id = a.sub_place_id"
        if annotated else ""
    )
    if noted:     # one note per transaction: the matcher never pairs two notes with the same id
        joins += " LEFT JOIN spend_notes sn ON sn.status = 'matched' AND sn.matched_tx_id = t.id" + _live_notes(conn, "sn.")
        named_cols += ", sn.id AS note_id, sn.description AS note, sn.noted_at AS note_at"
    else:
        named_cols += ", NULL AS note_id, NULL AS note, NULL AS note_at"
    joins += combined
    named_cols += f", {combined_name} AS combined"
    sql_from = f"FROM transactions t {joins} WHERE {' AND '.join(where)}"
    total = conn.execute(f"SELECT COUNT(*) {sql_from}", params).fetchone()[0]
    items = _rows(
        conn,
        f"SELECT t.id, t.source, t.currency, t.timestamp, t.amount, t.amount_gbp, t.merchant, t.description, t.payee, "
        f"t.category, t.sub_category, t.confidence, t.is_internal, t.state, {named_cols} {sql_from} "
        f"ORDER BY t.timestamp DESC, t.id LIMIT ? OFFSET ?", [*params, limit, offset])
    return {"items": items, "total": total, "limit": limit, "offset": offset}


def list_spend_notes(conn, table_exists, args) -> dict:
    """The latest spend notes, newest first, whether or not a transaction has been paired yet. Notes that were not a spend
    (a transfer notice) are left out."""
    if not table_exists(conn, "spend_notes"):
        return {"items": []}
    try:
        limit = max(1, min(int(args.get("limit", 10)), 50))
    except ValueError:
        limit = 10
    cols = {r[1] for r in conn.execute("PRAGMA table_info(spend_notes)")}
    table_col = "matched_table" if "matched_table" in cols else "NULL AS matched_table"
    direction_col = "direction" if "direction" in cols else "'spend' AS direction"
    items = _rows(
        conn,
        f"SELECT id, bank, noted_at, description, amount, currency, merchant, status, parse_status, matched_tx_id, "
        f"{table_col}, {direction_col} FROM spend_notes WHERE parse_status != 'not_a_spend'{_live_notes(conn)} ORDER BY noted_at DESC, id LIMIT ?", [limit])
    return {"items": items}


def list_aliases(conn, table_exists) -> list:
    """The name rules, newest first, with how many transactions each has named."""
    if not table_exists(conn, "transaction_aliases"):
        return []
    return _rows(
        conn,
        "SELECT a.*, kp.label AS place, sp.name AS sub_place, "
        "(SELECT COUNT(*) FROM transaction_annotations n WHERE n.alias_id = a.id) AS applied_count "
        "FROM transaction_aliases a LEFT JOIN known_places kp ON kp.id = a.known_place_id "
        "LEFT JOIN sub_places sp ON sp.id = a.sub_place_id ORDER BY a.created_at DESC, a.id DESC")


def list_unnamed(conn, table_exists) -> list:
    """Merchants seen at least twice with no name yet, the most frequent first, each with its latest transaction."""
    if not table_exists(conn, "transactions"):
        return []
    join = where = ""
    if table_exists(conn, "transaction_annotations"):
        join = ("LEFT JOIN transaction_annotations a ON a.id = t.id AND a.source = t.source "
                "AND a.currency = t.currency")
        where = "AND a.id IS NULL"
    combined = _combined(conn, table_exists)[0]
    if combined:                    # a combined merchant has its name already
        join, where = f"{join}{combined}", f"{where} AND tm.group_id IS NULL"
    name = _merchant_expr("t")
    return _rows(
        conn,
        f"SELECT name, n, gbp, id, source, currency, amount FROM ("
        f"SELECT {name} AS name, t.id, t.source, t.currency, t.amount, "
        f"COUNT(*) OVER (PARTITION BY {name}) AS n, "
        f"ROUND(-SUM(COALESCE(t.amount_gbp, 0)) OVER (PARTITION BY {name}), 2) AS gbp, "
        f"ROW_NUMBER() OVER (PARTITION BY {name} ORDER BY t.timestamp DESC) AS rn "
        f"FROM transactions t {join} WHERE t.is_internal = 0 AND t.amount < 0 AND {NOT_SPENT} {where}) "
        f"WHERE rn = 1 AND n >= 2 ORDER BY n DESC, gbp DESC LIMIT 30")


def list_groups(conn, table_exists) -> list:
    """The combined merchants, biggest first, with what has been spent at each."""
    if not table_exists(conn, "transaction_merchants"):
        return []
    return _rows(
        conn,
        "SELECT g.id, g.name, COUNT(t.id) AS n, "
        "COUNT(DISTINCT CASE WHEN t.id IS NOT NULL THEN tm.merchant_key END) AS versions, "
        "ROUND(COALESCE(-SUM(t.amount_gbp), 0), 2) AS gbp FROM merchant_groups g "
        "LEFT JOIN transaction_merchants tm ON tm.group_id = g.id "
        "LEFT JOIN transactions t ON t.id = tm.id AND t.source = tm.source AND t.currency = tm.currency "
        f"AND t.amount < 0 AND {NOT_SPENT} GROUP BY g.id ORDER BY gbp DESC, g.name")


def filter_values(conn, table_exists) -> dict:
    """What the transaction list can be filtered by: only values that stored transactions hold."""
    if not table_exists(conn, "transactions"):
        return {"sources": [], "currencies": [], "categories": []}
    one = lambda col: [r[0] for r in conn.execute(  # noqa: E731
        f"SELECT DISTINCT {col} FROM transactions WHERE is_internal = 0 AND COALESCE({col}, '') != '' ORDER BY 1")]
    return {"sources": one("source"), "currencies": one("currency"), "categories": one("category")}


def register(app, *, get_db, table_exists, login_required, relay):
    """Add the Finance hub routes to ``app``. ``relay(method, path, params=None, json_body=None)`` forwards to TravelNet."""

    def _db_json(fn):
        try:
            conn = get_db()
            try:
                return jsonify(fn(conn))
            finally:
                conn.close()
        except Exception as e:  # a failed read must not crash the page
            return jsonify({"error": plain(e)}), 500

    @app.route("/api/hub/finance")
    @login_required
    def hub_finance_summary():
        return _db_json(lambda c: build_summary(c, table_exists))

    @app.route("/api/finance/spend-notes")
    @login_required
    def finance_spend_notes():
        return _db_json(lambda c: list_spend_notes(c, table_exists, request.args))

    @app.route("/api/finance/transactions")
    @login_required
    def finance_transactions():
        return _db_json(lambda c: list_transactions(c, table_exists, request.args))

    @app.route("/api/finance/aliases", methods=["GET"])
    @login_required
    def finance_aliases_list():
        return _db_json(lambda c: {"rules": list_aliases(c, table_exists)})

    @app.route("/api/finance/unnamed-merchants")
    @login_required
    def finance_unnamed_merchants():
        return _db_json(lambda c: {"merchants": list_unnamed(c, table_exists)})

    @app.route("/api/finance/places")
    @login_required
    def finance_places():
        def run(c):
            if not table_exists(c, "known_places"):
                return {"places": []}
            places = _rows(c, "SELECT id, label FROM known_places WHERE deleted_at IS NULL ORDER BY label")
            subs = (_rows(c, "SELECT id, known_place_id, name FROM sub_places WHERE archived_at IS NULL ORDER BY name")
                    if table_exists(c, "sub_places") else [])
            for p in places:
                p["sub_places"] = [{"id": s["id"], "name": s["name"]} for s in subs if s["known_place_id"] == p["id"]]
            return {"places": places}
        return _db_json(run)

    # ---- relays to TravelNet ------------------------------------------------------------------------------------

    @app.route("/api/finance/similar")
    @login_required
    def finance_similar():
        return relay("GET", "/upload/transaction/aliases/similar", params={k: request.args.get(k) for k in TX_KEY})

    @app.route("/api/review-queue")
    @login_required
    def review_queue_list():
        keys = ("domain", "kind", "status", "limit", "offset", "order", "snoozed")
        return relay("GET", "/upload/review-queue", params={k: request.args[k] for k in keys if k in request.args})

    @app.route("/api/review-queue/recent")
    @login_required
    def review_queue_recent():
        """The newest answers on one hub's review screens, each with whether it can be undone."""
        return relay("GET", "/upload/review-queue/recent", params={k: request.args[k] for k in ("domain", "limit") if k in request.args})

    @app.route("/api/review-queue/category-answers/<int:answer_id>/undo", methods=["POST"])
    @login_required
    def review_queue_category_undo(answer_id):
        return relay("POST", f"/upload/review-queue/category-answers/{answer_id}/undo")

    @app.route("/api/review-queue/counts")
    @login_required
    def review_queue_counts():
        return relay("GET", "/upload/review-queue/counts")

    @app.route("/api/review-queue/<int:item_id>")
    @login_required
    def review_queue_detail(item_id):
        """One item with its explanation, offered actions and history."""
        return relay("GET", f"/upload/review-queue/{item_id}")

    @app.route("/api/review-queue/<int:item_id>/action", methods=["POST"])
    @login_required
    def review_queue_do(item_id):
        """Run one action a card offers (accept, edit, dismiss with a reason, snooze, ask later)."""
        body = request.get_json(silent=True) or {}
        params = body.get("params") if isinstance(body.get("params"), dict) else {}
        payload = {"action": str(body.get("action") or "")[:40],
                   "params": {k: params[k] for k in REVIEW_PARAM_KEYS if k in params},
                   "note": str(body["note"])[:300] if body.get("note") else None}
        if isinstance(body.get("expected"), str):
            payload["expected"] = body["expected"][:80]     # hash of the card on screen
        return relay("POST", f"/upload/review-queue/{item_id}/action", json_body=payload)

    @app.route("/api/review-queue/actions/<int:action_id>/undo", methods=["POST"])
    @login_required
    def review_queue_undo(action_id):
        """Reverse the newest live action on an item (the Undo toast and the history use it)."""
        return relay("POST", f"/upload/review-queue/actions/{action_id}/undo")

    @app.route("/api/review-queue/groups")
    @login_required
    def review_queue_groups():
        """Open items grouped by pattern (finance)."""
        return relay("GET", "/upload/review-queue/groups", params={"domain": request.args.get("domain", "finance")})

    @app.route("/api/review-queue/rules")
    @login_required
    def review_queue_rules():
        """Every review rule, in plain words, with its hits and state."""
        return relay("GET", "/upload/review-queue/rules")

    def _rule_payload():
        body = request.get_json(silent=True) or {}
        params = body.get("params") if isinstance(body.get("params"), dict) else {}
        cap = body.get("max_severity")
        return {"group_key": str(body.get("group_key") or "")[:200], "action": str(body.get("action") or "")[:40],
                "params": {k: params[k] for k in ("reason", "until") if k in params},
                "merchant": str(body["merchant"])[:80] if body.get("merchant") else None,
                "max_severity": cap if isinstance(cap, (int, float)) and not isinstance(cap, bool) else None,
                "name": str(body["name"])[:80] if body.get("name") else None, "apply_now": body.get("apply_now") is True}

    @app.route("/api/review-queue/rules/preview", methods=["POST"])
    @login_required
    def review_queue_rule_preview():
        """How many open items a rule would cover; changes nothing."""
        return relay("POST", "/upload/review-queue/rules/preview", json_body=_rule_payload())

    @app.route("/api/review-queue/rules", methods=["POST"])
    @login_required
    def review_queue_rule_create():
        """Make a rule. Only the "Always do this?" bar calls it, when Create rule is pressed."""
        return relay("POST", "/upload/review-queue/rules", json_body=_rule_payload())

    @app.route("/api/review-queue/rules/<int:rule_id>", methods=["POST"])
    @login_required
    def review_queue_rule_update(rule_id):
        """Switch a rule on or off, rename it, or change or remove its money cap."""
        body = request.get_json(silent=True) or {}
        payload = {}
        if isinstance(body.get("enabled"), bool):
            payload["enabled"] = body["enabled"]
        if body.get("name"):
            payload["name"] = str(body["name"])[:80]
        if isinstance(body.get("max_severity"), (int, float)) and not isinstance(body.get("max_severity"), bool):
            payload["max_severity"] = body["max_severity"]
        if body.get("clear_cap") is True:
            payload["clear_cap"] = True
        return relay("POST", f"/upload/review-queue/rules/{rule_id}", json_body=payload)

    @app.route("/api/review-queue/auto-handled")
    @login_required
    def review_queue_auto_handled():
        """What rules and the reconcile run closed without a person (rule ones can be undone)."""
        return relay("GET", "/upload/review-queue/auto-handled", params={k: request.args[k] for k in ("days", "limit") if k in request.args})

    def _bulk_payload():
        body = request.get_json(silent=True) or {}
        params = body.get("params") if isinstance(body.get("params"), dict) else {}
        ids = [i for i in (body.get("item_ids") if isinstance(body.get("item_ids"), list) else []) if isinstance(i, int) and not isinstance(i, bool)]
        return {"item_ids": ids[:100], "action": str(body.get("action") or "")[:40],
                "params": {k: params[k] for k in REVIEW_PARAM_KEYS if k in params},
                "note": str(body["note"])[:300] if body.get("note") else None}

    @app.route("/api/review-queue/bulk/preview", methods=["POST"])
    @login_required
    def review_queue_bulk_preview():
        """What one action would do to each selected item; changes nothing."""
        return relay("POST", "/upload/review-queue/bulk/preview", json_body=_bulk_payload())

    @app.route("/api/review-queue/bulk/apply", methods=["POST"])
    @login_required
    def review_queue_bulk_apply():
        """Apply one action to the ticked items under one batch id (the API refuses edit)."""
        return relay("POST", "/upload/review-queue/bulk/apply", json_body=_bulk_payload())

    @app.route("/api/review-queue/bulk/<batch_id>/undo", methods=["POST"])
    @login_required
    def review_queue_bulk_undo(batch_id):
        if not re.fullmatch(r"[0-9a-f]{6,32}", batch_id):
            return jsonify({"error": "Unknown batch"}), 404
        return relay("POST", f"/upload/review-queue/bulk/{batch_id}/undo")

    @app.route("/api/review-queue/<int:item_id>/<action>", methods=["POST"])
    @login_required
    def review_queue_act(item_id, action):
        if action not in REVIEW_ACTIONS:
            return jsonify({"error": "Unknown action"}), 404
        body = request.get_json(silent=True) or {}
        payload = {"resolution": body.get("resolution")} if action != "reopen" else None
        return relay("POST", f"/upload/review-queue/{item_id}/{action}", json_body=payload)

    def _pick(body, keys):
        return {k: body.get(k) for k in keys if k in body}

    @app.route("/api/finance/aliases/preview", methods=["POST"])
    @login_required
    def finance_alias_preview():
        body = request.get_json(silent=True) or {}
        return relay("POST", "/upload/transaction/aliases/preview", json_body=_pick(body, (*TX_KEY, "tol_pct", "tol_abs")))

    @app.route("/api/finance/aliases", methods=["POST"])
    @login_required
    def finance_alias_create():
        body = request.get_json(silent=True) or {}
        keys = (*TX_KEY, "friendly_name", "known_place_id", "sub_place_id", "apply", "tol_pct", "tol_abs")
        return relay("POST", "/upload/transaction/aliases", json_body=_pick(body, keys))

    @app.route("/api/finance/aliases/<int:rule_id>", methods=["DELETE"])
    @login_required
    def finance_alias_delete(rule_id):
        return relay("DELETE", f"/upload/transaction/aliases/{rule_id}")

    @app.route("/api/finance/merchant-versions")
    @login_required
    def finance_merchant_versions():
        return relay("GET", "/upload/transaction/merchants/versions")

    @app.route("/api/finance/merchant-groups", methods=["POST"])
    @login_required
    def finance_merchant_group_create():
        body = request.get_json(silent=True) or {}
        return relay("POST", "/upload/transaction/merchants/groups", json_body=_pick(body, ("name", "keys")))

    @app.route("/api/finance/merchant-groups/<int:group_id>", methods=["PUT"])
    @login_required
    def finance_merchant_group_update(group_id):
        body = request.get_json(silent=True) or {}
        return relay("PUT", f"/upload/transaction/merchants/groups/{group_id}", json_body=_pick(body, ("name", "keys")))

    @app.route("/api/finance/merchant-groups/<int:group_id>", methods=["DELETE"])
    @login_required
    def finance_merchant_group_delete(group_id):
        return relay("DELETE", f"/upload/transaction/merchants/groups/{group_id}")

    @app.route("/api/finance/category-sample", methods=["POST"])
    @login_required
    def finance_category_sample():
        """Top the category spot check up to 10 open items (relay)."""
        return relay("POST", "/upload/review-queue/scan/categories")

    @app.route("/api/finance/aliases/apply", methods=["POST"])
    @login_required
    def finance_alias_apply():
        return relay("POST", "/upload/transaction/aliases/apply")

    @app.route("/api/finance/spend-note", methods=["PUT"])
    @login_required
    def finance_spend_note_save():
        body = request.get_json(silent=True) or {}
        return relay("PUT", "/upload/transaction/spend-notes",
                     json_body=_pick(body, (*TX_KEY, "note_id", "description")))

    @app.route("/api/finance/spend-note/<note_id>", methods=["DELETE"])
    @login_required
    def finance_spend_note_delete(note_id):
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", note_id):
            return jsonify({"error": "No such note"}), 404
        return relay("DELETE", f"/upload/transaction/spend-notes/{note_id}")

    @app.route("/api/finance/annotation", methods=["PUT"])
    @login_required
    def finance_annotation_set():
        body = request.get_json(silent=True) or {}
        return relay("PUT", "/upload/transaction/aliases/annotation",
                     json_body=_pick(body, (*TX_KEY, "display_name", "known_place_id", "sub_place_id")))

    @app.route("/api/finance/annotation/clear", methods=["POST"])
    @login_required
    def finance_annotation_clear():
        body = request.get_json(silent=True) or {}
        return relay("POST", "/upload/transaction/aliases/annotation/clear", json_body=_pick(body, TX_KEY))
