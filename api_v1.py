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

Location pages:

- GET /api/v1/location/now      {line, tiles: [{key, label, value, note, since}], review_count}
- GET /api/v1/location/places   {line, summary, types: [{place_id, label, sure, confirmed}], insights, review_count}
- GET /api/v1/location/trips    {line, countries, flights, flight_summary, timezones, insights, review_count}
- GET /api/v1/location/patterns {line, insights, review_count}

Insights page:

- GET /api/v1/insights/findings    {line, findings: [{key, title, sentence, date, mode, mode_label, page: {text, link},
                                    model_link}], quiet: {text, models: [{key, title, link}]}}
- GET /api/v1/insights/connections {line, note, lag, same_family, finished_at, run_text, links: [{x, y, title, sentence,
                                    rho, days, direction}], empty_text}; ?lag=0|1&same_family=0|1
- GET /api/v1/insights/models      {line, models: [{key, name, area, mode, mode_label, score, data_needed, last_run_at,
                                    last_error, page, facts: [{label, value}]}]}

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
from datetime import datetime, timezone

from flask import jsonify, request  # type: ignore

import finance_hub
import health_hub
import insights
import insights_page
import location_hub
import location_ml
import status_cards
from plain_errors import plain

# TravelNet asks the remote store about its backups on every call, and the cards are polled, so one answer is kept.
BACKUPS_KEPT_SECONDS = 60


def register(app, *, get_db, table_exists, login_required, travelnet, watchdog):
    """``travelnet(path, timeout)`` returns TravelNet's JSON answer and ``watchdog()`` the Watchdog's (None when there
    is no Watchdog). Both raise when the service cannot be reached."""
    kept = {}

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

    @app.route("/api/v1/health/cards")
    @login_required
    def v1_health_cards():
        return hub(health_hub.build_summary, lambda s, now, _: status_cards.health_cards(s, now))

    def recent_logs():
        conn = get_db()
        try:
            if not table_exists(conn, "log_digest"):
                return []
            return [dict(r) for r in conn.execute("SELECT * FROM log_digest ORDER BY rowid DESC LIMIT 20")]
        finally:
            conn.close()

    @app.route("/api/v1/overview/cards")
    @login_required
    def v1_overview_cards():
        now = now_utc()
        unavailable = []
        got = fetch({
            "status": lambda: travelnet("/metadata/status", 5),
            "reviews": lambda: travelnet("/upload/review-queue/counts", 20),
            "backups": backups,
            "watchdog": watchdog,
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
        return answer(
            now, unavailable,
            attention=status_cards.attention(counts=got["reviews"], watchdog=got["watchdog"], status=got["status"],
                                             backups=got["backups"], logs=got["logs"], now=now),
            domains=status_cards.domain_cards(got["finance"], got["location"], got["health"], got["backups"], now))
