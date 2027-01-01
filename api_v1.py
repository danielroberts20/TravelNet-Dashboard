"""/api/v1: the answers every client can rely on, starting with the status cards.

The rules for anything under /api/v1:

1. An answer only grows. Fields may be added; an existing one is never renamed, removed, given another type or another
   meaning. A change that breaks this goes in /api/v2.
2. Every declared field is always there. The ones that can be empty are null, never missing.
3. True and false are true and false, never 1 and 0. Numbers are numbers, and never NaN.
4. A moment is UTC ISO 8601 ending in Z ("2026-12-06T05:00:00Z"). A plain date stays a date ("2026-12-06").
5. Status words are "ok", "warn", "bad" and "unknown". A client treats a word it does not know as "unknown".
6. The same sign-in and access check as the rest of the Dashboard. A failure is {"error": "..."} with a 4xx or 5xx.
7. Every route has a saved example, with invented data, in tests/contract/v1/. tests/test_api_v1.py compares the
   route's answer to it; an app's tests can read the same files.

Card routes (each answers {generated_at, unavailable, ...}; ``unavailable`` names the sources that could not be read):

- GET /api/v1/overview/cards    {attention: [{key, severity, text, link}], domains: [{key, title, link, status, lines}]}
- GET /api/v1/finance/cards     {cards: [{key, label, status, headline, detail, link}]}
- GET /api/v1/location/cards    the same shape
- GET /api/v1/health/cards      the same shape

Journal pages (built in journal_pages.py; writing still goes to /api/journal/... and /api/photos/...):

- GET /api/v1/journal/days?mode=gaps|all  {mode, modes, rule, count_label, empty_text, max_entry_days, days: [{date,
                              title, month, place, facts, badges: [{label, tone}], weak_text, photo_ids, photos_total,
                              photos_more, locked, completed, facts_text}]}
- GET /api/v1/journal/days/<date>  {date, title, timezone, locked, completed, badges, facts: [{label, value}],
                              photos_title, photos, photos_pending_text, map: {track, places}, visits, flights,
                              spending_title, spending, entries, facts_text}
- GET /api/v1/journal/entries?q&provenance&source&offset  {total, range_label, newer_offset, older_offset, provenances,
                              sources: [{key, label}], empty_text, entries: [{id, span_label, local_date, covers_start,
                              covers_end, badges, note, text, preview, rating, energy, tags, locked, hidden}]}

Today page (built in today_page.py):

- GET /api/v1/today          {date, timezone, attention: [{key, severity, text, link}], attention_line: {status, text}|null,
                              areas: [{key, title, link, status, check, lines, figures: [{key, label, value, note, since}]}]}
- GET /api/v1/today/brief    {brief: {day, made_at, made_ago, paused, headline, highlight,
                              items: [{text, icon, tone}]}|null, brief_note,
                              failures: [{id, title, summary, reasons: [text], at, ago}]}

Health pages (built in health_pages.py; each also answers {timezone, line: {status, text, link}, review_count,
gap_count}; a null value means nothing was recorded):

- GET /api/v1/health/today          {date, sleep: {title, night, started_at, ended_at, minutes, stages: [{name, minutes}],
                                     note, comparison}|null, steps, steps_average, heart_rate: {avg, lo, hi}|null,
                                     resting_heart_rate: {bpm, day}|null,
                                     workouts: {week_count, week_minutes, last: {name, started_at, minutes}|null}}
- GET /api/v1/health/trends?days=   {days, ranges, from, to, charts: [{key, title, kind: bars|lines, sentence,
                                     series: [{key, label, tone}], points: [{day, values: [number|null]|null, text,
                                     flagged?}], max_label, min_label}]}   (days: 14, 30 or 60)
- GET /api/v1/health/body           {types: [{name, count, minutes, km}], workouts: [{id, name, started_at, indoor,
                                     minutes, km, avg_hr, max_hr}], mood: {average_14d, sentence,
                                     entries: [{id, at, kind, feeling, valence, score, tone, labels}]}}
- GET /api/v1/health/gaps           {help, filters: [{key, label, count}], gaps: [{id, group, metrics, started_at,
                                     ended_at, status, status_label, tone, critical, notes, export_from, export_to,
                                     mark_exported: path|null, dismiss: path|null}]}
- GET /api/v1/health/recover        {post: path|null}
- GET /api/v1/health/sources        {sources: [{name, streams, rows, last_at, ago, status}],
                                     metrics: [{name, unit, rows, last_at, ago, status}]}

Watchdog page (built in watchdog_page.py). It reads only, and holds no address, path or key of the Watchdog:

- GET /api/v1/system/watchdog?hours=   (6, 24, 72 or 336)
      {line, verdict: {state: live|stopped|unreachable|silent, status, title, text}, missing: text|null,
       saved_at: moment|null (set when this is the last saved answer), checked_at, heartbeat_at, maintenance_until,
       hours, ranges: [{hours, label}], cell_text,
       checks: [{key, label, status, status_label, detail, cells: [status], uptime: text|null}],
       incidents: {open: incident|null, summary, filters: [{key, label, count}], items: [incident]},
       recovery: [{key, label, status, text}],
       host: {read, problems: [text], figures: [{key, label, value, share, status}],
              trend: {text, load: [percent|null], memory: [percent|null]}|null}|null,
       data: [{key, label, value, limit, share, status}], certificates: [{name, status, text, expires}],
       own: [{key, label, value, status}]|null,
       history: [{text, result, who, count, at, first_at, status}]|null, settings: [{key, label, value}]|null}
      incident = {key, signals, title, started_at, ended_at, length, facts: [text], actions: [{at, text}]}
- GET /api/v1/system/watchdog/log?lines=   {lines: [{at: moment|null, level: info|warning|error, text}]|null}

System pages (built in system_pages.py). The buttons post to the older routes (/api/restart, /api/compute/...,
/api/prefect/run/<id>, POST /api/openai/budget):

- GET /api/v1/system/status?fresh=1  {verdict: {status, title, text}, attention: [{key, severity, text, link|null}],
      facts: [{key, label, value, note, status|null}], watchdog: line, backups: line,
      usage: [{service, calls, limit, month, value, share, text, status}],
      credit: {status, message, remaining, spent, since, starting, share, text, as_of, note, history: [{at, text}]}|null}
- GET /api/v1/system/pi        {bars: [{key, label, value, share, status}], temperatures: [same], drives_note,
                                drives: [{key, name, health, status, facts: [text]}]}
- GET /api/v1/system/compute   {status: on|off|unknown, status_text, tone, woken_at, guard, deadline: {text, at, note,
      status}|null, lease: {text, at, note}|null, has_lease, max_lease_hours, can_wake, can_shutdown, guard_off, hint,
      error, transitions: {wake|shutdown|shutdown_requested: {target, expected_s, limit_s, label, usual, late}}}
- GET /api/v1/system/jobs      {line, groups: [{key, label, jobs: [{id, name, description, paused, status,
      status_label, group, schedule, timezone, next_at, next_in, last_run: {at, ago, duration, kind, label}|null,
      run_id, can_run}]}]}
- GET /api/v1/system/jobs/runs/<id>  {run: {status, status_label, done, kind_label, started_at, duration, result,
      ui_url}|null}
- GET /api/v1/system/digest    {line, empty_text, rows: [{id, at, level, status|null, logger, message}]}

System, Data health (built in data_health.py). The gap buttons post to the older /api/health/gaps routes:

- GET /api/v1/data-health          {rows: [{key, area, name, status, status_label, arrived_at, arrived, problem, note,
                                    todo: {text, link|null}|null, detail}], worst first;
                                    areas: [{key, label, verdict: {status, text}}], waiting: [{key, area, text, link}]}
- GET /api/v1/data-health/location {gaps_title, gaps_summary, gaps: [{at, length, reason, tone}], days_title,
                                    days: [{day, values, text}], noise_title, noise_summary, noise: [{label, value}],
                                    backlog, unnamed: [{id, near, detail}]}

Location pages:

- GET /api/v1/location/now      {line, tiles: [{key, label, value, note, since}], review_count}
- GET /api/v1/location/places   {line, summary, types: [{place_id, label, sure, confirmed}], insights, review_count}
- GET /api/v1/location/trips    {line, countries, flights, flight_summary, timezones, insights, review_count}
- GET /api/v1/location/patterns {line, insights, review_count}

Finance pages (built in finance_pages.py). Each also answers {line, review_count}. Money is sent as text ready to
show; a ``day`` is a plain date; ``status`` words are those of rule 5.

- GET /api/v1/finance/spending      {days, spent: {label, value, note, after: text|null},
                                     overall: {since, spent, paid_back, after}|null, tiles: [{key, label, value, note, since}],
                                     daily: [{day, gbp, text}], peak: {day, text}|null,
                                     categories: [{label, count, value, share}], merchants: [{name, count, value, versions}],
                                     story: {week_to, made_ago, summary, reasons: [text], uncertainty}|null}
- GET /api/v1/finance/transactions?q=&source=&currency=&category=&named=&offset=&limit=
      {filters: [{key, label, options: [{value, label}]}], total, range_text, newer_offset, older_offset,
       items: [{key, day, title, original, amount, sterling, incoming, category, sub_category, place, sub_place,
                by_rule, note, named, edit: {...the fields the name and note routes take}}],
       notes: [{id, text, merchant, bank, noted_at, amount, status, status_label, why, hint}]}
- GET /api/v1/finance/merchants     {rules: [{id, merchant, name, usual, place, sub_place, applied, applied_text,
                                     confirm}], unnamed: [{name, count, total, amount, currency, tx}],
                                     groups: [{id, name, total, sub}]}
- GET /api/v1/finance/sources       {accounts: [{id, title, kind, sandbox, mode, status, status_label, error, synced,
                                     newest_day, shadow_rows, consent, consent_status}],
                                     sources: [{source, rows, rows_text, newest_day, uploaded, covered_to,
                                     backup: {status, label}|null}]}

Insights page:

- GET /api/v1/insights/findings    {line, findings: [{key, title, sentence, date, mode, mode_label, page: {text, link},
                                    model_link}], quiet: {text, models: [{key, title, link}]}}
- GET /api/v1/insights/connections {line, note, lag, same_family, finished_at, run_text, links: [{x, y, title, sentence,
                                    rho, days, direction}], empty_text}; ?lag=0|1&same_family=0|1
- GET /api/v1/insights/models      {line, models: [{key, name, area, mode, mode_label, score, data_needed, last_run_at,
                                    last_error, page, facts: [{label, value}]}]}

Review inbox (built in review_inbox.py; ``area`` is all, finance, location or health):

- GET /api/v1/review?area=&kind=&view=open|snoozed&item=
      {line, area, kind, view, areas: [{key, label, count}], kinds: [{key, label, count}], views: [{key, label, count}],
       items: [card], focus: card|null, focus_note, tools: [{key, area, label, post, help}], category: {text, link}|null,
       bulk_actions: [{id, label, fields}], groups_available, updating, empty: {title, text}}
      card = {id, area, area_label, kind, kind_label, headline, reason, cause, priority, stake, created_at, snoozed,
              compare: {columns, rows: [{label, a, b, differs}], note}|null, table: {columns, rows, truncated}|null,
              more: [{label, text}], facts: [{label, value, at}], draft: {text, note}|null, map|null,
              links: [{text, link}], rename|null, suggestion: {action, reason, confidence, confidence_label}|null,
              actions: [action], bulk}
      action = {id, label, consequence, suggested, chip, highlight, confirm, direct, post, body, fields: [field], done}
      field = {key, label, type: choice|choices|text|longtext|number|datetime|decimal, options: [{value, label}]|null,
               options_by, option_sets, value, required, max_length, min, max, min_choices, pattern, placeholder,
               in: params|note, current}

  To answer: POST ``action.post`` with ``action.body``, after putting each field's value at ``body.params[key]``, or at
  ``body.note`` when ``in`` is "note". Empty optional values are left out, and so is a value equal to a non-null
  ``current`` (only the changed fields of an edit are sent; with none changed there is nothing to post). ``direct`` actions can be posted as they are.
  The answer is TravelNet's: {action_id?, rule_offer?} or {error}. Bulk: POST /api/review-queue/bulk/preview then
  /bulk/apply with {item_ids, action, params, note?}. ``tools`` are POSTs with no body.

- GET /api/v1/review/groups      {line, groups: [...], note, empty}
- GET /api/v1/review/recent?area=&limit=   {items: [{key, kind, area, title, what, at, note, can_undo, undo_post, ...}], more, empty}
- GET /api/v1/review/rules       {rules: [{id, name, description, enabled, hits, cap, toggle, cap_action, ...}], empty}
- GET /api/v1/review/auto?days=  {days, items: [{key, headline, text, at, stake, undone, undo_post}], empty}
- GET /api/v1/review/items/<id>/history    {rows: [{id, at, text, undo_post}]}

``insights`` is one entry per model registered for that page, in order; insights.py says what each holds. ``data`` in an
entry is that model's picture: it follows the same rules, and is null when it could not be read (the entry's key is then
also in ``unavailable``).

``line`` is {status, text, link}; ``link`` is null when there is nothing wrong. A tile's ``note`` and ``since`` (a moment)
can be null.

``lines`` are cards of that same shape. ``detail`` and ``link`` can be null. ``link`` is a web app path or "#anchor".
Words such as "5m ago" are worked out at ``generated_at``.
"""

import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from urllib.parse import urlencode

from flask import jsonify, request  # type: ignore

import data_health
import finance_hub
import finance_pages
import health_hub
import health_pages
import insights
import insights_page
import journal_pages
import location_hub
import location_ml
import review_inbox
import status_cards
import system_pages
import today_page
import watchdog_page
from plain_errors import plain

# TravelNet asks the remote store about its backups on every call, and the cards are polled, so one answer is kept.
BACKUPS_KEPT_SECONDS = 60
# TravelNet works the OpenAI figure out from OpenAI's usage pages, too slow to ask for on every poll.
BUDGET_KEPT_SECONDS = 600


def register(app, *, get_db, table_exists, login_required, travelnet, watchdog, server_checks, trevor, deployments,
             watchdog_source, machine, compute_state, job_run):
    """``travelnet(path, timeout)`` returns TravelNet's JSON answer and ``watchdog()`` the Watchdog's (None when there
    is no Watchdog). ``trevor(path, params)`` returns Trevor's JSON answer. All three raise when the service cannot be
    reached. ``machine()`` gives (load and
    temperatures, disks, drive health), ``compute_state()`` what /api/compute/state answers and ``job_run(id)`` what
    /api/prefect/flow-run/<id> answers (raising when it cannot). ``server_checks()`` returns the disks, drive health and temperatures of the machine, and ``deployments()``
    the scheduled jobs. ``watchdog_source`` is a watchdog_page.Source."""
    kept = {}
    kept_budget = {}

    def budget():
        if kept_budget and time.monotonic() - kept_budget["at"] < BUDGET_KEPT_SECONDS:
            return kept_budget["answer"]
        answer = travelnet("/metadata/openai-budget", 8)
        kept_budget.update(at=time.monotonic(), answer=answer)
        return answer

    def backups():
        if kept and time.monotonic() - kept["at"] < BACKUPS_KEPT_SECONDS:
            return kept["answer"]
        answer = travelnet("/metadata/backups", 20)
        kept.update(at=time.monotonic(), answer=answer)
        return answer

    def now_utc():
        return datetime.now(timezone.utc).replace(microsecond=0)

    def answer(now, unavailable, **body):
        return jsonify({"generated_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "unavailable": sorted(unavailable), **body})

    def fetch(calls, unavailable):
        """Run the calls side by side. One that fails gives None and is named in ``unavailable``."""
        results = {}
        with ThreadPoolExecutor(max_workers=len(calls)) as pool:
            futures = {name: pool.submit(call) for name, call in calls.items()}
        for name, future in futures.items():
            try:
                results[name] = future.result()
            except Exception:
                app.logger.warning("Status cards: %s could not be read", name, exc_info=True)
                results[name] = None
                unavailable.append(name)
        return results

    def summary(build, now):
        conn = get_db()
        try:
            return build(conn, table_exists, now)
        finally:
            conn.close()

    def hub(build, cards):
        try:
            now = now_utc()
            unavailable = []
            return answer(now, unavailable, cards=cards(summary(build, now), now, unavailable))
        except Exception as e:  # a failed read must not crash the page
            return jsonify({"error": plain(e)}), 500

    @app.route("/api/v1/finance/cards")
    @login_required
    def v1_finance_cards():
        def cards(s, now, unavailable):
            return status_cards.finance_cards(s, fetch({"backups": backups}, unavailable)["backups"], now)
        return hub(finance_hub.build_summary, cards)

    @app.route("/api/v1/location/cards")
    @login_required
    def v1_location_cards():
        return hub(location_hub.build_summary, lambda s, now, _: status_cards.location_cards(s, now))

    def finance_page(build):
        """``build(conn, summary, backups, now, unavailable)`` gives the body of one Finance page."""
        try:
            now = now_utc()
            unavailable = []
            backup = fetch({"backups": backups}, unavailable)["backups"]
            conn = get_db()
            try:
                body = build(conn, finance_hub.build_summary(conn, table_exists), backup, now, unavailable)
            finally:
                conn.close()
            return answer(now, unavailable, **body)
        except Exception as e:  # a failed read must not crash the page
            return jsonify({"error": plain(e)}), 500

    @app.route("/api/v1/finance/spending")
    @login_required
    def v1_finance_spending():
        def build(_conn, s, backup, now, unavailable):
            told = fetch({"story": lambda: trevor(
                "/insights/explain/recent",
                {"feature": "finance", "subject_prefix": "weekly:", "limit": 1, "hours": 720})}, unavailable)["story"]
            return finance_pages.spending(s, told, backup, now)
        return finance_page(build)

    @app.route("/api/v1/finance/transactions")
    @login_required
    def v1_finance_transactions():
        if len(request.args.get("q", "")) > 200:
            return jsonify({"error": "The search is too long"}), 400

        def build(conn, s, backup, now, _unavailable):
            has = table_exists(conn, "transactions")
            data = (finance_hub.list_transactions(conn, table_exists, request.args) if has
                    else {"items": [], "total": 0, "limit": 50, "offset": 0})
            notes = finance_hub.list_spend_notes(conn, table_exists, {"limit": 10})["items"]
            return finance_pages.transactions(s, data, finance_hub.filter_values(conn, table_exists), notes, backup, now)
        return finance_page(build)

    @app.route("/api/v1/finance/merchants")
    @login_required
    def v1_finance_merchants():
        return finance_page(lambda conn, s, backup, now, _: finance_pages.merchants(
            s, finance_hub.list_aliases(conn, table_exists), finance_hub.list_unnamed(conn, table_exists),
            finance_hub.list_groups(conn, table_exists), backup, now))

    @app.route("/api/v1/finance/sources")
    @login_required
    def v1_finance_sources():
        return finance_page(lambda _conn, s, backup, now, _: finance_pages.sources(s, backup, now))

    @app.route("/api/v1/data-health")
    @login_required
    def v1_data_health():
        try:
            now = now_utc()
            unavailable = []
            got = fetch({"status": lambda: travelnet("/metadata/status", 5), "backups": backups, "watchdog": watchdog},
                        unavailable)
            for name, build in (("location", location_hub.build_summary), ("health", health_hub.build_summary),
                                ("finance", finance_hub.build_summary)):
                try:
                    got[name] = (summary(build, now) if name != "finance" else finance_summary())
                except Exception:
                    app.logger.warning("Data health: %s could not be read", name, exc_info=True)
                    got[name] = None
                    unavailable.append(name)
            return answer(now, unavailable, **data_health.page(now=now, unavailable=unavailable, **got))
        except Exception as e:  # a failed read must not crash the page
            return jsonify({"error": plain(e)}), 500

    def finance_summary():
        conn = get_db()
        try:
            return finance_hub.build_summary(conn, table_exists)
        finally:
            conn.close()

    @app.route("/api/v1/data-health/location")
    @login_required
    def v1_data_health_location():
        try:
            now = now_utc()
            return answer(now, [], **data_health.location_detail(summary(location_hub.build_quality, now)))
        except Exception as e:
            return jsonify({"error": plain(e)}), 500

    def location_page(build):
        try:
            now = now_utc()
            unavailable = []
            return answer(now, unavailable, **build(summary(location_hub.build_summary, now), now, unavailable))
        except Exception as e:  # a failed read must not crash the page
            return jsonify({"error": plain(e)}), 500

    @app.route("/api/v1/location/now")
    @login_required
    def v1_location_now():
        return location_page(lambda s, now, _: status_cards.location_now(s, now))

    def place_types(conn, exists, _now):
        known = exists(conn, "ml_place_types") and exists(conn, "known_places")
        return location_ml.current_place_types(conn) if known else []

    @app.route("/api/v1/location/places")
    @login_required
    def v1_location_places():
        def build(s, now, unavailable):
            try:
                types = summary(place_types, now)
            except Exception:  # the page still works without the model's types
                app.logger.warning("Location places: place types could not be read", exc_info=True)
                types = []
                unavailable.append("place_types")
            body = status_cards.location_places(s, types, now)
            body["insights"] = model_insights("location/places", now, unavailable)
            return body
        return location_page(build)

    def model_insights(section, now, unavailable):
        conn = get_db()
        try:
            found, failed = insights.section(section, conn, table_exists, now)
        finally:
            conn.close()
        unavailable.extend(failed)
        return found

    @app.route("/api/v1/location/trips")
    @login_required
    def v1_location_trips():
        def build(s, now, unavailable):
            trips = summary(location_hub.build_trips, now)
            return {**status_cards.location_trips(s, trips, now),
                    "insights": model_insights("location/trips", now, unavailable)}
        return location_page(build)

    @app.route("/api/v1/location/patterns")
    @login_required
    def v1_location_patterns():
        def build(s, now, unavailable):
            return {**status_cards.location_patterns(s, now),
                    "insights": model_insights("location/patterns", now, unavailable)}
        return location_page(build)

    def insights_route(build):
        try:
            now = now_utc()
            unavailable = []
            conn = get_db()
            try:
                got = build(conn, now)
            finally:
                conn.close()
            body, failed = got if isinstance(got, tuple) else (got, [])
            unavailable.extend(failed)
            return answer(now, unavailable, **body)
        except Exception as e:  # a failed read must not crash the page
            return jsonify({"error": plain(e)}), 500

    @app.route("/api/v1/insights/findings")
    @login_required
    def v1_insights_findings():
        return insights_route(lambda conn, now: insights_page.findings(conn, table_exists, now))

    @app.route("/api/v1/insights/connections")
    @login_required
    def v1_insights_connections():
        lag, same = request.args.get("lag", "0"), request.args.get("same_family", "0")
        if lag not in ("0", "1") or same not in ("0", "1"):
            return jsonify({"error": "lag and same_family must be 0 or 1"}), 400
        return insights_route(lambda conn, now: insights_page.connections(conn, table_exists, int(lag), same == "1"))

    @app.route("/api/v1/insights/models")
    @login_required
    def v1_insights_models():
        return insights_route(lambda conn, now: insights_page.models(conn, table_exists, now))

    def review_route(build):
        """``build(unavailable)`` gives the body. A read of TravelNet that fails is named in ``unavailable``."""
        try:
            now = now_utc()
            unavailable = []
            body = build(unavailable)
            return answer(now, unavailable, **body)
        except Exception as e:  # a failed read must not crash the page
            return jsonify({"error": plain(e)}), 500

    def area_arg():
        area = request.args.get("area", "all")
        return area if area == "all" or area in review_inbox.AREA_NAMES else None

    def bad(message):
        return jsonify({"error": message}), 400

    @app.route("/api/v1/review")
    @login_required
    def v1_review():
        area, view = area_arg(), request.args.get("view", "open")
        kind, item = request.args.get("kind", ""), request.args.get("item", "")
        if area is None or view not in ("open", "snoozed"):
            return bad("Unknown area or view")
        if len(kind) > 64 or (item and not (item.isascii() and item.isdigit() and len(item) < 12)):
            return bad("Unknown kind or item")
        domains = [area] if area != "all" else list(review_inbox.AREA_NAMES)
        snoozed = "only" if view == "snoozed" else "hide"

        def build(unavailable):
            calls = {d: lambda d=d: travelnet(
                f"/upload/review-queue?domain={d}&status=open&limit=200&order=severity&snoozed={snoozed}", 20)
                for d in domains}
            calls["counts"] = lambda: travelnet("/upload/review-queue/counts", 20)
            if area == "finance" and view == "open":
                calls["stats"] = lambda: travelnet("/upload/transaction/review/stats", 20)
            got = fetch(calls, unavailable)
            items = [i for d in domains for i in (got[d] or {}).get("items") or []]
            focus, missing = None, False
            if item:
                try:
                    focus = travelnet(f"/upload/review-queue/{int(item)}", 20)["item"]
                except Exception:
                    missing = True
            categories = {}
            if review_inbox.needs_categories(items + ([focus] if focus else [])):
                found = fetch({"categories": lambda: travelnet("/upload/transaction/review/categories", 20)}, unavailable)
                categories = (found["categories"] or {}).get("categories") or {}
            body = review_inbox.inbox(
                items, got["counts"], area=area, kind=kind, view=view, categories=categories, stats=got.get("stats"),
                focus=focus, focus_missing=missing, updating=any((got[d] or {}).get("updating") for d in domains))
            if any(got[d] is None for d in domains):
                body["line"] = {"status": "bad", "text": "Could not read every queue from TravelNet", "link": None}
            return body
        return review_route(build)

    def one_read(name, path, shape):
        def build(unavailable):
            got = fetch({name: lambda: travelnet(path, 20)}, unavailable)[name]
            return shape(got or {})
        return review_route(build)

    @app.route("/api/v1/review/groups")
    @login_required
    def v1_review_groups():
        return one_read("groups", "/upload/review-queue/groups?domain=finance", review_inbox.groups)

    @app.route("/api/v1/review/recent")
    @login_required
    def v1_review_recent():
        area, limit = area_arg(), request.args.get("limit", "20")
        if area is None or not (limit.isascii() and limit.isdigit() and 1 <= int(limit) <= 5000):
            return bad("Unknown area or limit")
        domains = [area] if area != "all" else list(review_inbox.AREA_NAMES)
        limit = int(limit)

        def build(unavailable):
            got = fetch({d: lambda d=d: travelnet(f"/upload/review-queue/recent?domain={d}&limit={limit}", 20)
                         for d in domains}, unavailable)
            return review_inbox.recent(got, limit)
        return review_route(build)

    @app.route("/api/v1/review/rules")
    @login_required
    def v1_review_rules():
        return one_read("rules", "/upload/review-queue/rules", review_inbox.rules)

    @app.route("/api/v1/review/auto")
    @login_required
    def v1_review_auto():
        days = request.args.get("days", "7")
        if not (days.isascii() and days.isdigit() and 1 <= int(days) <= 365):
            return bad("days must be 1 to 365")
        days = int(days)
        return one_read("auto", f"/upload/review-queue/auto-handled?days={days}",
                        lambda got: review_inbox.auto_handled(got, days))

    @app.route("/api/v1/review/items/<int:item_id>/history")
    @login_required
    def v1_review_history(item_id):
        return one_read("history", f"/upload/review-queue/{item_id}", review_inbox.history)

    def journal_read(path, timeout, build):
        """One read from TravelNet's journal, worded by ``build``. Nothing about it is kept or logged."""
        now = now_utc()
        try:
            body = build(travelnet(f"/upload/journal{path}", timeout))
        except Exception as e:  # a failed read must not crash the page
            return jsonify({"error": plain(e)}), 503
        return answer(now, [], **body)

    @app.route("/api/v1/journal/days")
    @login_required
    def v1_journal_days():
        mode = "all" if request.args.get("mode") == "all" else "gaps"
        return journal_read(f"/days?mode={mode}", 20, lambda got: journal_pages.days(got, mode))

    @app.route("/api/v1/journal/days/<day>")
    @login_required
    def v1_journal_day(day):
        try:
            day = date.fromisoformat(day).isoformat()
        except ValueError:
            return jsonify({"error": "The day must be a date"}), 400
        return journal_read(f"/days/{day}", 30, journal_pages.day)

    @app.route("/api/v1/journal/entries")
    @login_required
    def v1_journal_entries():
        offset = max(0, request.args.get("offset", 0, type=int))
        asked = {"limit": journal_pages.PAGE_SIZE, "offset": offset}
        asked.update({k: request.args[k] for k in ("q", "provenance", "source") if request.args.get(k)})
        return journal_read(f"/entries?{urlencode(asked)}", 20, lambda got: journal_pages.entries(got, offset))

    @app.route("/api/v1/health/cards")
    @login_required
    def v1_health_cards():
        return hub(health_hub.build_summary, lambda s, now, _: status_cards.health_cards(s, now))

    def health_page(build):
        """``build(conn, summary, now)`` gives the body of one Health page; the heading parts are added to it."""
        try:
            now = now_utc()
            unavailable = []
            conn = get_db()
            try:
                summary_ = health_hub.build_summary(conn, table_exists, now)
                body = {**health_pages.head(summary_, now), **build(conn, summary_, now, unavailable)}
            finally:
                conn.close()
            return answer(now, unavailable, **body)
        except Exception as e:  # a failed read must not crash the page
            return jsonify({"error": plain(e)}), 500

    @app.route("/api/v1/health/today")
    @login_required
    def v1_health_today():
        def build(conn, s, now, _):
            days = health_hub.build_trends(conn, table_exists, 30, now)["days"]
            return health_pages.today(s, days, now)
        return health_page(build)

    @app.route("/api/v1/health/trends")
    @login_required
    def v1_health_trends():
        try:
            days = int(request.args.get("days", health_pages.RANGES[0]))
        except ValueError:
            days = health_pages.RANGES[0]
        if days not in health_pages.RANGES:
            days = health_pages.RANGES[0]
        return health_page(lambda conn, s, now, _: health_pages.trends(
            health_hub.build_trends(conn, table_exists, days, now), now))

    @app.route("/api/v1/health/body")
    @login_required
    def v1_health_body():
        return health_page(lambda conn, s, now, _: health_pages.body(health_hub.build_body(conn, table_exists, now)))

    @app.route("/api/v1/health/sources")
    @login_required
    def v1_health_sources():
        return health_page(lambda conn, s, now, _: health_pages.sources(health_hub.build_sources(conn, table_exists), now))

    @app.route("/api/v1/health/gaps")
    @login_required
    def v1_health_gaps():
        def build(_conn, _s, _now, unavailable):
            rows = fetch({"gaps": lambda: travelnet("/metadata/health-gaps", 20)}, unavailable)["gaps"]
            return health_pages.gaps(rows or [])
        return health_page(build)

    # Apart from the gaps, so that a slow answer about the scheduled jobs does not hold up the list.
    @app.route("/api/v1/health/recover")
    @login_required
    def v1_health_recover():
        now = now_utc()
        unavailable = []
        jobs = fetch({"jobs": deployments}, unavailable)["jobs"]
        return answer(now, unavailable, **health_pages.recover(jobs))

    def api_usage():
        conn = get_db()
        try:
            if not table_exists(conn, "api_usage"):
                return []
            rows = (conn.execute("SELECT * FROM api_usage WHERE service = ? ORDER BY month DESC LIMIT 1", (s,)).fetchone()
                    for s in today_page.API_QUOTAS)
            return [dict(r) for r in rows if r]
        finally:
            conn.close()

    @app.route("/api/v1/system/status")
    @login_required
    def v1_system_status():
        now = now_utc()
        unavailable = []
        if request.args.get("fresh"):      # just after a balance was entered
            kept_budget.clear()
        got = fetch({"status": lambda: travelnet("/metadata/status", 5), "backups": backups, "watchdog": watchdog,
                     "server": server_checks, "budget": budget}, unavailable)
        rows, logs = [], None
        try:
            logs, rows = recent_logs(), api_usage()
        except Exception:
            app.logger.warning("System status: the database could not be read", exc_info=True)
            unavailable.append("database")
        seen = None
        if got["watchdog"] is not None or "watchdog" in unavailable:
            seen = watchdog_page.attention(got["watchdog"], got["status"], now)
        items = status_cards.attention(watchdog=seen, status=got["status"], backups=got["backups"], logs=logs, now=now)
        calls = {r["service"]: int(r.get("count") or 0) for r in rows if r.get("month") == now.strftime("%Y-%m")}
        items += today_page.server_attention(server=got["server"], budget=got["budget"], usage=calls)
        items = sorted(items, key=lambda i: i["severity"] != status_cards.BAD)
        # This page is where the server's own items point, so they carry no link; each is shown further down.
        items = [{**i, "link": None if i["link"] == "/system/status" else i["link"]} for i in items]
        money = {"error": "TravelNet unavailable"} if "budget" in unavailable else got["budget"]
        return answer(now, unavailable, verdict=system_pages.verdict(items, unavailable), attention=items,
                      facts=system_pages.facts(got["status"], now),
                      watchdog=system_pages.watchdog_line(seen, got["watchdog"] is not None),
                      backups=system_pages.backups_line(items, got["backups"] is not None),
                      usage=system_pages.usage(rows), credit=system_pages.credit(money))

    @app.route("/api/v1/system/pi")
    @login_required
    def v1_system_pi():
        return answer(now_utc(), [], **system_pages.pi(*machine()))

    @app.route("/api/v1/system/compute")
    @login_required
    def v1_system_compute():
        now = now_utc()
        return answer(now, [], **system_pages.compute(compute_state(), now))

    @app.route("/api/v1/system/jobs")
    @login_required
    def v1_system_jobs():
        now = now_utc()
        unavailable = []
        got = fetch({"jobs": deployments}, unavailable)["jobs"]
        return answer(now, unavailable, **system_pages.jobs(got, now))

    @app.route("/api/v1/system/jobs/runs/<run_id>")
    @login_required
    def v1_system_job_run(run_id):
        unavailable = []
        try:
            got = job_run(run_id)
        except Exception:
            app.logger.warning("Automation: a run could not be read", exc_info=True)
            got, unavailable = None, ["run"]
        return answer(now_utc(), unavailable, run=None if got is None else system_pages.job_run(got))

    @app.route("/api/v1/system/digest")
    @login_required
    def v1_system_digest():
        unavailable = []
        status = fetch({"status": lambda: travelnet("/metadata/status", 5)}, unavailable)["status"]
        try:
            conn = get_db()
            try:
                rows = [dict(r) for r in conn.execute("SELECT * FROM log_digest ORDER BY rowid DESC LIMIT 500")] \
                    if table_exists(conn, "log_digest") else []
            finally:
                conn.close()
        except Exception as e:
            return jsonify({"error": plain(e)}), 500
        pending = None if status is None else status.get("pending_digest_records") or 0
        return answer(now_utc(), unavailable, **system_pages.digest(rows, pending))

    @app.route("/api/v1/system/watchdog")
    @login_required
    def v1_system_watchdog():
        now = now_utc()
        hours = request.args.get("hours", 24, type=int)
        if hours not in watchdog_page.RANGES:
            return jsonify({"error": "hours must be 6, 24, 72 or 336"}), 400
        # Read from the database, not from TravelNet's API, so this page also works while that is down.
        heartbeat, known = None, True
        try:
            conn = get_db()
            try:
                heartbeat = conn.execute("SELECT MAX(received_at) FROM watchdog_heartbeat").fetchone()[0]
            finally:
                conn.close()
        except Exception:
            app.logger.warning("Watchdog page: the last heartbeat could not be read", exc_info=True)
            known = False
        try:
            got = watchdog_source.read(now)
            return answer(now, got["missing"] + ([] if known else ["heartbeat"]),
                          **watchdog_page.build(got, heartbeat, hours, now, known))
        except Exception as e:  # a failed read must not crash the page
            app.logger.warning("Watchdog page: not built", exc_info=True)
            return jsonify({"error": plain(e)}), 500

    @app.route("/api/v1/system/watchdog/log")
    @login_required
    def v1_system_watchdog_log():
        lines = max(10, min(request.args.get("lines", 300, type=int), 1000))
        unavailable = []
        got = fetch({"watchdog": lambda: watchdog_source.get(f"/logs/watchdog?lines={lines}")}, unavailable)["watchdog"]
        return answer(now_utc(), unavailable, lines=None if got is None else watchdog_page.log_lines(got))

    def recent_logs():
        conn = get_db()
        try:
            if not table_exists(conn, "log_digest"):
                return []
            return [dict(r) for r in conn.execute("SELECT * FROM log_digest ORDER BY rowid DESC LIMIT 20")]
        finally:
            conn.close()

    def overview(now, unavailable, extra=None):
        """Everything the status cards are built from. ``extra`` are more calls to run beside the usual ones."""
        got = fetch({
            "status": lambda: travelnet("/metadata/status", 5),
            "reviews": lambda: travelnet("/upload/review-queue/counts", 20),
            "backups": backups,
            "watchdog": watchdog,
            **(extra or {}),
        }, unavailable)
        # Database reads stay on this thread.
        for name, read in (("finance", lambda: summary(finance_hub.build_summary, now)),
                           ("location", lambda: summary(location_hub.build_summary, now)),
                           ("health", lambda: summary(health_hub.build_summary, now)),
                           ("logs", recent_logs)):
            try:
                got[name] = read()
            except Exception:
                app.logger.warning("Status cards: %s could not be read", name, exc_info=True)
                got[name] = None
                unavailable.append(name)
        seen = None
        if got["watchdog"] is not None or "watchdog" in unavailable:
            seen = watchdog_page.attention(got["watchdog"], got["status"], now)
        items = status_cards.attention(counts=got["reviews"], watchdog=seen, status=got["status"],
                                       backups=got["backups"], logs=got["logs"], now=now)
        domains = status_cards.domain_cards(got["finance"], got["location"], got["health"], got["backups"], now)
        return got, items, domains

    @app.route("/api/v1/overview/cards")
    @login_required
    def v1_overview_cards():
        now = now_utc()
        unavailable = []
        _, items, domains = overview(now, unavailable)
        return answer(now, unavailable, attention=items, domains=domains)

    @app.route("/api/v1/today")
    @login_required
    def v1_today():
        now = now_utc()
        unavailable = []
        got, items, domains = overview(now, unavailable, {"server": server_checks, "budget": budget})
        conn = get_db()
        try:
            tz = health_hub.current_tz(conn, table_exists)
            figures, usage = {}, None
            for name, read in (
                    ("location", lambda: today_page.location_figures(got["location"], now)),
                    ("finance", lambda: today_page.finance_figures(conn, table_exists, tz, now)),
                    ("health", lambda: today_page.health_figures(got["health"], tz, now))):
                if got[name] is None:
                    continue
                try:
                    figures[name] = read()
                except Exception:
                    app.logger.warning("Today: the %s figures could not be read", name, exc_info=True)
                    unavailable.append(name)
            try:
                usage = today_page.api_calls(conn, table_exists, now)
            except Exception:
                app.logger.warning("Today: API usage could not be read", exc_info=True)
        finally:
            conn.close()
        trouble = today_page.server_attention(server=got["server"], budget=got["budget"], usage=usage)
        items = sorted(items + trouble, key=lambda i: i["severity"] != status_cards.BAD)
        # Late uploads are shown on Data health. The overview cards keep their address, which the old pages read.
        items = [{**i, "link": "/system/data"} if i["key"] == "uploads" else i for i in items]
        return answer(now, unavailable, date=today_page.day(tz, now), timezone=str(tz), attention=items,
                      attention_line=today_page.attention_line(items, unavailable),
                      areas=today_page.areas(domains, figures))

    @app.route("/api/v1/today/brief")
    @login_required
    def v1_today_brief():
        now = now_utc()
        unavailable = []
        got = fetch({
            "brief": lambda: trevor("/insights/brief/latest", None),
            "failures": lambda: trevor("/insights/explain/recent", {"feature": "triage", "limit": 5, "hours": 48}),
        }, unavailable)
        brief, note = today_page.brief(got["brief"], now)
        return answer(now, unavailable, brief=brief, brief_note=note,
                      failures=today_page.failures(got["failures"], now))
