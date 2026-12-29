"""Location model routes: the status table on the ML page and the cards in the Location page's Patterns tab.

Reads only: TravelNet's ml/ package writes the ml_ tables. ``register`` is called once from app.py.

    GET /api/ml/models                ml_model_status, one row per model that has run
    GET /api/location/ml/novelty      the movement novelty card
    GET /api/location/ml/phases       the trip phase timeline and the phase baselines
    GET /api/location/ml/routine      the routine model's latest day and how surprising recent days were
    GET /api/location/ml/place_types  what each place is, and hours at stops by that for each week and leg
    GET /api/location/ml/transport    answered journeys by type, and the transport model's score for each
    GET /api/location/ml/settling     each measure by day since a move, and how long it takes to be back to usual
    GET /api/location/ml/destinations each leg's profile (ml_destination_profiles)
    GET /api/location/ml/embeddings   each day's map place, group and most similar day; the groups; the two methods

A new card is one builder and route here, and one component src/components/location/ml/<Name>Card.jsx.
"""
import json
import math
from datetime import date, timedelta

from flask import jsonify  # type: ignore

from plain_errors import plain

STRIP_DAYS = 30
BUDGET_WEEKS = 8
STRENGTH_DAYS = 14
TOP_DAYS = 3
WARMUP_DAYS = 28        # as TravelNet's ml/location/novelty/model.py
SPLIT = ("new", "occasional", "routine")
STATUS_SQL = ("SELECT model, mode, can_train, can_show, reason, metric, model_score, simple_score, last_run_at, "
              "last_error FROM ml_model_status")


def _shift(day: str, days: int) -> str:
    return (date.fromisoformat(day) + timedelta(days=days)).isoformat()


def model_status(conn, table_exists) -> dict:
    if not table_exists(conn, "ml_model_status"):
        return {"models": []}
    return {"models": [dict(r) for r in conn.execute(STATUS_SQL + " ORDER BY model")]}


def _stretches(conn, warmup_until: str) -> list[dict]:
    """The most exploratory days of each unbroken stretch in one country, newest stretch first. Warm-up days are
    left out. The same rule as records() in TravelNet's ml/location/novelty/data.py."""
    rows = conn.execute("""
        SELECT f.date, f.country_code, p.value
        FROM ml_day_facts f
        LEFT JOIN ml_predictions p ON p.model = 'loc_novelty' AND p.source = 'model' AND p.key = 'new' AND p.ts_key = f.date
        ORDER BY f.date
    """).fetchall()
    stretches: list[dict] = []
    for day, country, value in rows:
        if not stretches or (country is not None and stretches[-1]["country_code"] not in (None, country)):
            stretches.append({"country_code": country, "start": day, "end": day, "days": []})
        stretch = stretches[-1]
        stretch["country_code"] = stretch["country_code"] or country
        stretch["end"] = day
        if value is not None and day > warmup_until:
            stretch["days"].append((day, value))
    for stretch in stretches:
        best = sorted(stretch["days"], key=lambda d: (-d[1], d[0]))[:TOP_DAYS]
        stretch["days"] = [{"date": day, "new": value} for day, value in best]
    return [s for s in reversed(stretches) if s["days"]]


def build_novelty(conn, table_exists) -> dict:
    out = {"status": None, "latest": None, "days": [], "total_cells": 0, "warmup_until": None, "stretches": []}
    if not all(table_exists(conn, t) for t in ("ml_model_status", "ml_predictions", "ml_cell_days", "ml_day_facts")):
        return out
    status = conn.execute(STATUS_SQL + " WHERE model = 'loc_novelty'").fetchone()
    out["status"] = dict(status) if status else None
    first = conn.execute("SELECT MIN(date) FROM ml_cell_days").fetchone()[0]
    if first is None:
        return out
    out["warmup_until"] = warmup_until = _shift(first, WARMUP_DAYS - 1)
    out["total_cells"] = conn.execute("SELECT COUNT(*) FROM (SELECT DISTINCT lat_i, lon_i FROM ml_cell_days)").fetchone()[0]

    last = conn.execute("SELECT MAX(ts_key) FROM ml_predictions WHERE model = 'loc_novelty' AND source = 'model'").fetchone()[0]
    if last is None:
        return out
    start = max(first, _shift(last, 1 - STRIP_DAYS))
    values = {(r[0], r[1], r[2]): r[3] for r in conn.execute(
        "SELECT ts_key, source, key, value FROM ml_predictions WHERE model = 'loc_novelty' AND ts_key >= ?", (start,))}
    out["latest"] = {"date": last, **{k: values.get((last, "model", k)) for k in SPLIT}}
    day = start
    while day <= last:      # every calendar day, so a day with no GPS shows as a gap
        out["days"].append({"date": day, "new": values.get((day, "model", "new")),
                            "simple": values.get((day, "simple", "new")), "warmup": day <= warmup_until})
        day = _shift(day, 1)
    out["stretches"] = _stretches(conn, warmup_until)
    if out["stretches"] and table_exists(conn, "places"):
        names = _names(conn, table_exists)
        for stretch in out["stretches"]:
            stretch["country"] = names.get(stretch["country_code"])
    return out


def _names(conn, table_exists) -> dict:
    """Country names by code, from the geocoded places."""
    if not table_exists(conn, "places"):
        return {}
    return dict(conn.execute("SELECT country_code, MAX(country) FROM places WHERE country_code IS NOT NULL "
                             "GROUP BY country_code").fetchall())


def build_phases(conn, table_exists) -> dict:
    """The trip phase rule's runs of days, newest first, and how many days each phase baseline rests on."""
    out = {"runs": [], "baselines": []}
    if not table_exists(conn, "ml_segments") or "detail_json" not in (
            r[1] for r in conn.execute("PRAGMA table_info(ml_segments)")):
        return out
    countries = _names(conn, table_exists)
    places = dict(conn.execute("SELECT id, label FROM known_places").fetchall()) if table_exists(conn, "known_places") else {}
    for label, place_id, code, confirmed_at, detail_json in conn.execute(
            "SELECT label, base_place_id, country_code, confirmed_at, detail_json FROM ml_segments "
            "WHERE source = 'rule' ORDER BY start_ts DESC"):
        d = json.loads(detail_json or "{}")
        out["runs"].append({"phase": label, "first": d.get("first"), "last": d.get("last"), "days": d.get("days"),
                            "open": bool(d.get("open")), "away_nights": d.get("away_nights"), "name": d.get("name"),
                            "confirmed": confirmed_at is not None, "country_code": code,
                            "country": countries.get(code), "place": places.get(place_id)})
    if table_exists(conn, "ml_baselines"):
        for key, days in conn.execute("SELECT scope_key, MAX(n) FROM ml_baselines WHERE scope = 'phase' "
                                      "GROUP BY scope_key ORDER BY scope_key"):
            code, _, phase = key.partition("|")
            out["baselines"].append({"country_code": code, "country": countries.get(code), "phase": phase, "days": days})
    return out


def _state_runs(rows) -> list[dict]:
    """Consecutive (date, state) rows of one state as {state, first, last, days}."""
    runs: list[dict] = []
    for day, state in rows:
        if runs and runs[-1]["state"] == state:
            runs[-1]["last"], runs[-1]["days"] = day, runs[-1]["days"] + 1
        else:
            runs.append({"state": state, "first": day, "last": day, "days": 1})
    return runs


def build_learned_phases(conn, table_exists) -> dict:
    """The learned trip phase model: its types of day, both readings, and the latest training beside the rule."""
    out = {"status": None, "states": [], "full": [], "past": [], "scores": None}
    if not all(table_exists(conn, t) for t in ("ml_model_status", "ml_runs", "ml_trip_states", "ml_trip_days")):
        return out
    status = conn.execute(STATUS_SQL + " WHERE model = 'loc_phases'").fetchone()
    out["status"] = dict(status) if status else None
    for state, proposed, name, default, said, stored, n_days in conn.execute(
            "SELECT state_id, proposed, name, default_phase, said_phase, averages_json, n_days FROM ml_trip_states "
            "WHERE active = 1 ORDER BY n_days DESC, state_id"):
        out["states"].append({"state": state, "name": name or proposed, "named": bool(name), "phase": said or default,
                              "days": n_days, "averages": json.loads(stored)})
    out["full"] = _state_runs(conn.execute("SELECT date, full_state FROM ml_trip_days ORDER BY date"))
    out["past"] = _state_runs(conn.execute("SELECT date, past_state FROM ml_trip_days ORDER BY date"))
    run = conn.execute("SELECT started_at, scores_json FROM ml_runs WHERE model = 'loc_phases' AND status = 'success' "
                       "AND scores_json IS NOT NULL ORDER BY id DESC LIMIT 1").fetchone()
    if run:
        scores = json.loads(run[1])
        clean = lambda s: {k: None if v != v else v for k, v in s.items()}        # NaN is not JSON
        out["scores"] = {"trained_on": run[0][:10], "model": clean(scores["model"]), "rule": clean(scores["simple"])}
    return out


def build_routine(conn, table_exists) -> dict:
    """The latest day's chance of being away hour by hour, recent days' surprise, and the routine strength: the mean
    chance given to what happened over the last STRENGTH_DAYS scored days."""
    out = {"status": None, "date": None, "hours": [], "basis": None, "strength": None, "days": []}
    if not all(table_exists(conn, t) for t in ("ml_model_status", "ml_predictions")):
        return out
    status = conn.execute(STATUS_SQL + " WHERE model = 'loc_routine'").fetchone()
    out["status"] = dict(status) if status else None
    last = conn.execute("SELECT MAX(ts_key) FROM ml_predictions WHERE model = 'loc_routine' AND key = ''").fetchone()[0]
    if last is None:
        return out
    out["date"] = last = last[:10]
    start = _shift(last, 1 - STRIP_DAYS)
    hours: dict[str, dict] = {}
    for ts_key, source, value, actual, surprise in conn.execute(
            "SELECT ts_key, source, value, actual, surprise FROM ml_predictions "
            "WHERE model = 'loc_routine' AND key = '' AND ts_key >= ?", (start,)):
        hours.setdefault(ts_key, {})[source] = (value, actual, surprise)

    # The model serves unless there is none yet or it has fallen back, which leaves no serving run on the status row.
    serving = conn.execute("SELECT serving_run_id FROM ml_model_status WHERE model = 'loc_routine'").fetchone()
    trusted = serving is not None and serving[0] is not None
    today = sorted((k, v) for k, v in hours.items() if k.startswith(last))
    uses_model = False
    for ts_key, sources in today:
        model = sources.get("model") if trusted else None
        simple = sources.get("simple")
        served = model or simple
        uses_model |= bool(model and simple and abs(model[0] - simple[0]) > 1e-9)
        out["hours"].append({"hour": int(ts_key[11:13]), "chance": served[0],
                             "simple": simple[0] if simple else None, "away": served[1]})
    out["basis"] = "model" if uses_model else "simple"

    scored: dict[str, list[float]] = {}
    for ts_key, sources in hours.items():
        served = sources.get("model") or sources.get("simple")
        if served[2] is not None:
            scored.setdefault(ts_key[:10], []).append(math.exp(-served[2]))
    recent = [v for day in sorted(scored)[-STRENGTH_DAYS:] for v in scored[day]]
    out["strength"] = sum(recent) / len(recent) if recent else None

    answers = {}
    if table_exists(conn, "ml_labels"):
        answers = dict(conn.execute("SELECT ref_key, value FROM ml_labels "
                                    "WHERE kind = 'ml_surprise_day' AND superseded_by IS NULL").fetchall())
    out["days"] = [{"date": day, "surprise": mean, "rank": rank,
                    "answer": (answers.get(day) or "").replace("_", " ") or None}
                   for day, mean, rank in conn.execute(
                       "SELECT ts_key, actual, surprise FROM ml_predictions "
                       "WHERE model = 'loc_routine' AND key = 'day' AND ts_key >= ? ORDER BY ts_key", (start,))]
    return out


def _hours(totals: dict) -> dict:
    return {family: round(minutes / 60, 1) for family, minutes in totals.items()}


def current_place_types(conn) -> list[dict]:
    """The type of each place that is still shown: what it is, how sure, and whether it came from your answer."""
    return [dict(r) for r in conn.execute(
        "SELECT t.known_place_id AS id, k.label AS name, t.family, t.confidence, t.source FROM ml_place_types t "
        "JOIN known_places k ON k.id = t.known_place_id "
        "WHERE t.valid_to IS NULL AND k.merged_into IS NULL AND k.deleted_at IS NULL "
        "ORDER BY t.family, k.label COLLATE NOCASE")]


def build_place_types(conn, table_exists) -> dict:
    """Each place's type, and the time at stops by type for the latest weeks and for each leg."""
    out = {"status": None, "places": [], "weeks": [], "legs": [], "grouping": None}
    if not all(table_exists(conn, t) for t in ("ml_model_status", "ml_place_types", "ml_stay_points", "known_places")):
        return out
    status = conn.execute(STATUS_SQL + " WHERE model = 'loc_place_types'").fetchone()
    out["status"] = dict(status) if status else None

    merged = dict(conn.execute("SELECT id, merged_into FROM known_places").fetchall())

    def survivor(place):
        seen = set()
        while merged.get(place) is not None and place not in seen:
            seen.add(place)
            place = merged[place]
        return place

    out["places"] = current_place_types(conn)
    family = {p["id"]: p["family"] for p in out["places"]}

    periods = conn.execute("SELECT name, start_date, end_date FROM periods ORDER BY start_date").fetchall() \
        if table_exists(conn, "periods") else []
    weeks: dict[str, dict] = {}
    legs: dict[tuple, dict] = {}
    for day, minutes, place in conn.execute(
            "SELECT local_date, duration_mins, known_place_id FROM ml_stay_points ORDER BY local_date"):
        kind = family.get(survivor(place), "unknown")
        week = _shift(day, -date.fromisoformat(day).weekday())
        weeks.setdefault(week, {}).setdefault(kind, 0)
        weeks[week][kind] += minutes or 0
        leg = next(((start, name) for name, start, end in reversed(periods)
                    if start <= day and (end is None or day <= end)), None)
        if leg:
            legs.setdefault(leg, {}).setdefault(kind, 0)
            legs[leg][kind] += minutes or 0
    out["weeks"] = [{"start": week, "hours": _hours(totals)} for week, totals in sorted(weeks.items())[-BUDGET_WEEKS:]]
    out["legs"] = [{"name": name, "start": start, "hours": _hours(totals)}
                   for (start, name), totals in sorted(legs.items(), reverse=True)]

    if table_exists(conn, "ml_place_groupings"):
        row = conn.execute("SELECT week, n_groups, n_places, steadiness, agreement FROM ml_place_groupings "
                           "ORDER BY week DESC LIMIT 1").fetchone()
        out["grouping"] = dict(row) if row else None
    return out


def build_transport(conn, table_exists) -> dict:
    """The owner's journey answers by type, and the latest training's score per type beside the speed rules'."""
    out = {"status": None, "answers": [], "scores": None}
    if not all(table_exists(conn, t) for t in ("ml_model_status", "ml_labels", "ml_runs")):
        return out
    status = conn.execute(STATUS_SQL + " WHERE model = 'loc_transport'").fetchone()
    out["status"] = dict(status) if status else None
    out["answers"] = [{"mode": mode, "n": n} for mode, n in conn.execute(
        "SELECT value, COUNT(*) AS n FROM ml_labels WHERE kind = 'ml_journey_mode' AND superseded_by IS NULL "
        "AND value NOT IN ('mixed', 'not_a_journey') GROUP BY value ORDER BY n DESC, value")]
    run = conn.execute("SELECT started_at, scores_json, serving FROM ml_runs WHERE model = 'loc_transport' "
                       "AND status = 'success' AND scores_json IS NOT NULL ORDER BY id DESC LIMIT 1").fetchone()
    if run:
        started, stored, serving = run
        scores = json.loads(stored)
        model, simple = scores["model"], scores["simple"]
        types = [{"mode": key[2:], "n": value, "model": model.get(f"f1_{key[2:]}"), "simple": simple.get(f"f1_{key[2:]}")}
                 for key, value in model.items() if key.startswith("n_")]
        out["scores"] = {"trained_on": started[:10], "serving": bool(serving), "model": model.get("mode_f1"),
                         "simple": simple.get("mode_f1"), "types": sorted(types, key=lambda t: (-t["n"], t["mode"]))}
    return out


def build_settling(conn, table_exists) -> dict:
    """Each move, newest first, and each measure after it (ml_settling_curves)."""
    out = {"status": None, "moves": [], "measures": []}
    if not all(table_exists(conn, t) for t in ("ml_model_status", "ml_settling_curves", "ml_day_facts")):
        return out
    status = conn.execute(STATUS_SQL + " WHERE model = 'loc_settling'").fetchone()
    out["status"] = dict(status) if status else None
    latest = conn.execute("SELECT MAX(date) FROM ml_day_facts").fetchone()[0]
    moves, measures = {}, {}
    for r in conn.execute("SELECT move_date, measure, usual, jump, tau_days, tau_low, tau_high, shift_hours, points_json "
                          "FROM ml_settling_curves ORDER BY move_date DESC, measure"):
        day = (date.fromisoformat(latest) - date.fromisoformat(r["move_date"])).days if latest else None
        moves.setdefault(r["move_date"], {"date": r["move_date"], "shift_hours": r["shift_hours"], "day": day})
        measures.setdefault(r["measure"], []).append(
            {"date": r["move_date"], "usual": r["usual"], "jump": r["jump"], "tau_days": r["tau_days"],
             "tau_low": r["tau_low"], "tau_high": r["tau_high"], "points": json.loads(r["points_json"])})
    out["moves"] = list(moves.values())
    out["measures"] = [{"measure": name, "moves": found} for name, found in measures.items()]
    return out


def build_destinations(conn, table_exists) -> dict:
    """Each leg's profile, oldest first."""
    out = {"status": None, "legs": []}
    if not all(table_exists(conn, t) for t in ("ml_model_status", "ml_destination_profiles")):
        return out
    status = conn.execute(STATUS_SQL + " WHERE model = 'loc_destinations'").fetchone()
    out["status"] = dict(status) if status else None
    for r in conn.execute("SELECT country_code, leg_start_date, leg_end_date, features_json, cluster_label "
                          "FROM ml_destination_profiles ORDER BY leg_start_date, country_code"):
        out["legs"].append({**json.loads(r["features_json"]), "country_code": r["country_code"],
                            "start": r["leg_start_date"], "end": r["leg_end_date"], "group": r["cluster_label"]})
    return out


def build_embeddings(conn, table_exists) -> dict:
    """The day types model (ml_day_embeddings, ml_day_groups) and its latest training, both methods."""
    out = {"status": None, "days": [], "groups": [], "comparison": None}
    if not all(table_exists(conn, t) for t in ("ml_model_status", "ml_runs", "ml_day_embeddings", "ml_day_groups",
                                               "ml_day_facts")):
        return out
    status = conn.execute(STATUS_SQL + " WHERE model = 'loc_embeddings'").fetchone()
    out["status"] = dict(status) if status else None
    for r in conn.execute("SELECT e.date, e.umap_x, e.umap_y, e.cluster_label, f.country_code, e.similar_json, e.confidence "
                          "FROM ml_day_embeddings e LEFT JOIN ml_day_facts f ON f.date = e.date ORDER BY e.date"):
        date_, x, y, label, country, similar, sure = tuple(r)
        out["days"].append({"date": date_, "x": x, "y": y, "group": None if label is None else int(label),
                            "country": country, "similar": json.loads(similar) if similar else None, "sure": sure})
    for group, n_days, missing, stands_out in conn.execute(
            "SELECT group_id, n_days, missing_share, stands_out_json FROM ml_day_groups WHERE active = 1 "
            "ORDER BY group_id"):
        out["groups"].append({"group": group, "days": n_days, "missing_share": missing,
                              "stands_out": json.loads(stands_out)})
    run = conn.execute("SELECT started_at, params_json, scores_json FROM ml_runs WHERE model = 'loc_embeddings' "
                       "AND status = 'success' AND scores_json IS NOT NULL ORDER BY id DESC LIMIT 1").fetchone()
    if run:
        scores = json.loads(run[2])
        out["comparison"] = {"trained_on": run[0][:10], "method": json.loads(run[1] or "{}").get("method"),
                             "pca": scores["simple"], "autoencoder": scores["model"] or None}
    return out


def register(app, *, get_db, table_exists, login_required):
    """Add the model routes to ``app``."""

    def _db_json(fn):
        try:
            conn = get_db()
            try:
                return jsonify(fn(conn, table_exists))
            finally:
                conn.close()
        except Exception as e:  # a failed read must not crash the page
            app.logger.exception("Location model read failed")
            return jsonify({"error": plain(e)}), 500

    @app.route("/api/ml/models")
    @login_required
    def ml_models():
        return _db_json(model_status)

    @app.route("/api/location/ml/novelty")
    @login_required
    def location_ml_novelty():
        return _db_json(build_novelty)

    @app.route("/api/location/ml/phases")
    @login_required
    def location_ml_phases():
        return _db_json(build_phases)

    @app.route("/api/location/ml/learned_phases")
    @login_required
    def location_ml_learned_phases():
        return _db_json(build_learned_phases)

    @app.route("/api/location/ml/routine")
    @login_required
    def location_ml_routine():
        return _db_json(build_routine)

    @app.route("/api/location/ml/place_types")
    @login_required
    def location_ml_place_types():
        return _db_json(build_place_types)

    @app.route("/api/location/ml/transport")
    @login_required
    def location_ml_transport():
        return _db_json(build_transport)

    @app.route("/api/location/ml/settling")
    @login_required
    def location_ml_settling():
        return _db_json(build_settling)

    @app.route("/api/location/ml/destinations")
    @login_required
    def location_ml_destinations():
        return _db_json(build_destinations)

    @app.route("/api/location/ml/embeddings")
    @login_required
    def location_ml_embeddings():
        return _db_json(build_embeddings)
