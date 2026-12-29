"""The Insights page: Findings, Connections and Models, under /api/v1/insights (the rules are in api_v1.py).

Findings come from the list in insights.py. Models is every model there is: the ones in that list, the ones with a
status row, the categoriser, and the ones only planned. Reads only; nothing is computed here that a model computes.
"""
import json

import correlations
import insights

SECTION_PAGES = {"location/patterns": "Location · Patterns", "location/trips": "Location · Trips",
                  "location/places": "Location · Places", "insights/connections": "Insights · Connections"}

# The location models in build order, as the Models list names them.
LOCATION_MODELS = (
    ("loc_novelty", "Movement novelty"), ("loc_routine", "Routine and surprise"),
    ("loc_phase_rule", "Trip phases"), ("loc_place_clusters", "Place clustering"), ("loc_place_types", "Place types"),
    ("loc_transport", "Transport mode"), ("loc_phases", "Learned trip phases"),
    ("loc_settling", "Settling in and jet lag"), ("loc_destinations", "Destination profiles"),
    ("loc_embeddings", "Day embeddings and day types"),
)

# Models outside the location plan that have no result to read here:
# (key, name, area, mode, mode words, data needed, stage, expected).
OTHER_MODELS = (
    ("spend_anomalies", "Spend anomaly detection", "Finance", "live", "Live", "60 days of spend",
     "Australia baseline", "Now"),
    ("fitness_load", "ATL/CTL fitness load", "Health", "live", "Active, filling up", "Day 1 onwards",
     "Australia baseline", "Now"),
    ("sleep_quality", "Sleep quality regression", "Health", "planned", "Planned", "90 days",
     "Australia baseline", "Australia (month 3)"),
    ("budget_trajectory", "Budget trajectory (GP)", "Finance", "planned", "Planned", "60 days of spend",
     "First transition", "After Australia"),
    ("causal_wellbeing", "Causal wellbeing graph", "All areas", "planned", "Planned", "200 days or more",
     "Mid-trip", "Mid-trip"),
    ("social_patterns", "Social pattern detection", "All areas", "planned", "Planned", "200 days or more",
     "Mid-trip", "Mid-trip"),
    ("purchasing_power", "Purchasing power model", "Finance", "planned", "Planned", "The full trip",
     "Post-trip", "Post-trip"),
)

MODE_LABEL = {"shadow": "Shadow", "live": "Live", "off": "Off", "rule": "Rule", "planned": "Planned"}
NOT_BUILT, NOT_RUN = "Not built", "Not run yet"


def _count(n, word, many=None):
    return f"{n} {word if n == 1 else many or word + 's'}"


def _page(section):
    return {"text": SECTION_PAGES.get(section, section), "link": "/" + section}


def _model_link(key):
    return f"/insights/models?model={key}"


def _everything(conn, table_exists, now):
    return [(spec, *insights.read(spec, conn, table_exists, now)) for spec in insights.INSIGHTS]


def _line(status, text, link=None):
    return {"status": status, "text": text, "link": link}


def _failed_line(rows):
    """The line about models whose last run failed, or None."""
    failed = sum(1 for x in rows if x["last_error"])
    if not failed:
        return None
    return _line("bad", f"{_count(failed, 'model')} failed on the last run", "/insights/models")


# ── Findings ─────────────────────────────────────────────────────────────────

def findings(conn, table_exists, now):
    """(body, keys that could not be read). Newest first; a model with nothing to say is named in ``quiet``."""
    said, quiet, failed = [], [], []
    everything = _everything(conn, table_exists, now)
    for spec, entry, when in everything:
        if entry["sentence"] == insights.UNREADABLE:
            failed.append(spec.key)
        if when is None:
            quiet.append({"key": spec.key, "title": entry["title"], "link": _model_link(spec.key)})
            continue
        mode = entry["how"]["mode"]
        said.append({
            "key": spec.key, "title": entry["title"], "sentence": entry["sentence"], "date": when or None,
            "mode": mode, "mode_label": MODE_LABEL.get(mode, NOT_RUN),
            "page": {"text": SECTION_PAGES.get(spec.section, spec.section),
                     "link": f"/{spec.section}#{spec.key}" if spec.section.startswith("location/")
                             else "/" + spec.section},
            "model_link": _model_link(spec.key),
        })
    said.sort(key=lambda x: x["date"] or "", reverse=True)   # stable: the registered order breaks a tie
    names = ", ".join(q["title"] for q in quiet)
    line = _failed_line([e["how"] for _, e, _ in everything]) or (
        _line("ok", f"{_count(len(said), 'model')} with something to say") if said
        else _line("unknown", "No model has anything to say yet"))
    return {"line": line, "findings": said,
            "quiet": {"text": f"Nothing to say yet: {names}.", "models": quiet} if quiet else None}, failed


# ── Connections ──────────────────────────────────────────────────────────────

def connections(conn, table_exists, lag, same_family):
    run = correlations.latest_run(conn, table_exists)
    body = {"note": correlations.NOT_A_CAUSE, "lag": lag, "same_family": same_family, "finished_at": None,
            "run_text": None, "links": [],
            "empty_text": "No correlation run yet. TravelNet's compute-feature-correlations flow runs daily; it can "
                          "also be started from System, Automation."}
    if run is None:
        return {"line": _line("unknown", "No correlation run yet"), **body}
    body["finished_at"] = run["finished_at"]
    body["run_text"] = f"{_count(run['days_used'], 'day')} and {_count(len(run['features']), 'measure')} in the latest run."
    body["links"] = correlations.strongest(conn, run, lag=lag, same_family=same_family)
    body["empty_text"] = (f"No link is strong enough yet. A pair needs {run['min_pairs']} shared days, and has to hold "
                          "in each country and in both halves of the trip.")
    line = (_line("bad", "The latest correlation run failed", "/insights/models?model=feature_correlations")
            if run["failed"] else
            _line("ok", f"{_count(len(body['links']), 'strong link')} {'into the next day' if lag else 'on the same day'}"))
    return {"line": line, **body}


# ── Models ───────────────────────────────────────────────────────────────────

def _row(key, name, area, mode, mode_label, score, data_needed, last_run_at=None, last_error=None, page=None, facts=()):
    return {"key": key, "name": name, "area": area, "mode": mode, "mode_label": mode_label, "score": score,
            "data_needed": data_needed, "last_run_at": last_run_at, "last_error": last_error, "page": page,
            "facts": [{"label": label, "value": value} for label, value in facts]}


def _location_rows(conn, table_exists, entries):
    """The planned location models, then any with a status row that the plan does not name."""
    status = {}
    if table_exists(conn, "ml_model_status"):
        rows = conn.execute("SELECT model, mode, reason, metric, model_score, simple_score, last_run_at, last_error "
                            "FROM ml_model_status ORDER BY model")
        status = {r["model"]: dict(r) for r in rows}
    names = dict(LOCATION_MODELS)
    listed = {spec.key for spec in insights.INSIGHTS}
    keys = list(names) + [k for k in status if k not in names and k not in listed]
    out = []
    for key in keys:
        spec, entry = entries.get(key, (None, None))
        page = _page(spec.section) if spec else None
        if spec and spec.rule:
            out.append(_row(key, names.get(key, key), "Location", "rule", MODE_LABEL["rule"], spec.unscored, spec.rule,
                            page=page))
            continue
        row = status.get(key)
        if not row:
            out.append(_row(key, names.get(key, key), "Location", "planned", NOT_BUILT, "—", "It has not run yet.",
                            page=page))
            continue
        out.append(_row(
            key, names.get(key, key), "Location", row["mode"], MODE_LABEL.get(row["mode"], row["mode"] or NOT_RUN),
            insights.score_text(row, spec.unscored if spec else "Not scored yet."), row["reason"] or "—",
            row["last_run_at"], row["last_error"], page))
    return out


def _correlation_row(entries):
    spec, entry = entries["feature_correlations"]
    how = entry["how"]
    ran = how["mode"] is not None
    return _row("feature_correlations", "Feature correlations", "All areas", "live" if ran else "planned",
                "Live" if ran else NOT_RUN, how["score"], how["data_needed"] if ran else "30 shared days per pair",
                how["last_run_at"], how["last_error"], _page(spec.section))


def _categoriser_row(conn, table_exists):
    report, ran_at, failed = None, None, False
    if table_exists(conn, "ml_runs"):
        row = conn.execute("SELECT notes, finished_at FROM ml_runs WHERE model = 'categoriser_eval' "
                           "AND status = 'success' ORDER BY id DESC LIMIT 1").fetchone()
        if row:
            try:
                report, ran_at = json.loads(row["notes"]), row["finished_at"]
            except (ValueError, TypeError):
                report = None
        last = conn.execute("SELECT status FROM ml_runs WHERE model = 'categoriser_eval' ORDER BY id DESC LIMIT 1").fetchone()
        failed = bool(last) and last["status"] == "failed"
    methods = {m.get("key"): m for m in (report or {}).get("methods", [])}
    score = "Not scored yet."
    live, memory = methods.get("live"), methods.get("memory_live")
    if live and live.get("accuracy_sub") is not None:
        score = f"{insights.pct(live['accuracy_sub'])} right on {report.get('holdout', {}).get('n', 0)} reviewed transactions"
        if memory and memory.get("accuracy_sub") is not None:
            score += f", against {insights.pct(memory['accuracy_sub'])} for merchant memory alone"
    return _row("categoriser", "Transaction categoriser", "Finance", "live", "Live", score,
                "Transactions you have reviewed.", ran_at, "The latest accuracy check failed." if failed else None,
                {"text": "Review · Category check", "link": "/review?area=finance&kind=category_check"})


def models(conn, table_exists, now):
    """(body, keys that could not be read)."""
    entries, failed = {}, []
    for spec, entry, _ in _everything(conn, table_exists, now):
        entries[spec.key] = (spec, entry)
        if entry["sentence"] == insights.UNREADABLE:
            failed.append(spec.key)
    rows = _location_rows(conn, table_exists, entries) + [_correlation_row(entries), _categoriser_row(conn, table_exists)]
    for key, name, area, mode, label, needed, stage, expected in OTHER_MODELS:
        rows.append(_row(key, name, area, mode, label, "Not scored here.", needed,
                         facts=(("Stage of the trip", stage), ("Expected", expected))))
    rows.sort(key=lambda x: x["mode"] == "planned")   # built ones first, otherwise the order above
    counts = {mode: sum(1 for x in rows if x["mode"] == mode) for mode in ("live", "shadow", "rule", "planned")}
    words = {"live": "live", "shadow": "in shadow", "rule": "rule", "planned": "not built yet"}
    summary = ", ".join(f"{n} {words[mode]}" for mode, n in counts.items() if n)
    line = _failed_line(rows) or _line("ok", f"{len(rows)} models: {summary}")
    return {"line": line, "models": rows}, failed
