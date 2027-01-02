"""Insights: every model's finding in one shape, in one list.

A model registers once, here, with the section it belongs to, the numbers behind its picture and its plain sentence.
The route for that section then sends it and the web app lays it out with no new layout work. Any page can have a
section; nothing here is tied to Location.

To add a model:
    1. Write its builder, ``(conn, table_exists) -> dict``, with its ``ml_model_status`` row under "status".
    2. Add an ``Insight`` to ``INSIGHTS`` below.
    3. Optional: draw it in src/insights/pictures.js, under the same key. Without one, the card is the sentence
       and "How sure is this?".

Insights, Findings shows every model here whatever its section, newest first by ``when``, linking to the section's
page; one with no sentence yet is only named. A section that is not a Location page is drawn by that page.

Each entry of a section is
    {key, title, sentence, data, how: {mode, score, data_needed, last_run_at, last_error}, review: {text, link}}
``data`` is the builder's answer without "status" (null when it could not be read), ``mode`` is "shadow", "live", "off",
"rule" or null before the first run, and ``review`` is null when there is nothing to answer.
"""
import logging
import math
from dataclasses import dataclass
from datetime import date
from typing import Callable

import correlations
import location_ml

log = logging.getLogger(__name__)

# How each score reads: its name, and whether a lower number is better.
METRICS = {
    "log_loss": ("log loss", True), "mae": ("average error", True), "rebuild_error": ("rebuild error", True),
    "move_error_ratio": ("move error ratio", True), "phase_agreement": ("share of days read right", False),
    "mode_f1": ("F1 score", False), "family_match": ("family match", False), "place_match": ("place match", False),
}
SHARES = {"phase_agreement", "family_match", "place_match"}   # metrics that read as percentages
NOT_RUN = "This model has not run yet."
UNREADABLE = "This could not be read just now."


@dataclass(frozen=True)
class Insight:
    key: str
    section: str
    title: str
    build: Callable                      # (conn, table_exists) -> dict
    sentence: Callable                   # (data, now) -> str, or None while there is nothing to say
    review: Callable = lambda data: None  # (data) -> text of the link to Review, or None
    review_link: str = "/review?area=location"
    unscored: str = "Not scored yet."
    rule: str = ""                       # set for a rule, which has no model status row
    when: Callable = lambda data: None   # (data) -> the date the sentence is about, for newest first


# ── words ────────────────────────────────────────────────────────────────────

def day(iso, now):
    """"Mon 28 Dec", with the year when it is not this one. The web app's dayLabel, for sentences."""
    d = date.fromisoformat(iso[:10])
    return f"{d:%a} {d.day} {d:%b}" + ("" if d.year == now.year else f" {d.year}")


def _round(x):
    return math.floor(x + 0.5)


def pct(x):
    return "—" if x is None else f"{_round(x * 100)}%"


def _count(n, word):
    return f"{n} {word}{'' if n == 1 else 's'}"


def score_text(status, unscored):
    model, simple = (status or {}).get("model_score"), (status or {}).get("simple_score")
    if model is None and simple is None:
        return unscored
    name, lower = METRICS.get(status.get("metric"), (str(status.get("metric")).replace("_", " "), None))
    share = status.get("metric") in SHARES
    number = lambda v: "—" if v is None else pct(v) if share else f"{round(v, 3):g}"
    better = "" if lower is None else f", {'lower' if lower else 'higher'} is better"
    return f"{number(model)} against {number(simple)} for the simple method ({name}{better})"


# ── one sentence each ────────────────────────────────────────────────────────

def novelty_sentence(d, now):
    latest = d.get("latest")
    if not latest:
        return None
    return (f"{day(latest['date'], now)}: {pct(latest['new'])} new ground, {pct(latest['occasional'])} occasional "
            f"and {pct(latest['routine'])} routine.")


def routine_sentence(d, now):
    ranked = [x for x in d.get("days") or [] if x.get("rank") is not None]
    if ranked:
        last = ranked[-1]
        said = f" You said: {last['answer']}." if last.get("answer") else ""
        return f"{day(last['date'], now)} was more surprising than {pct(last['rank'])} of days like it.{said}"
    if d.get("strength") is not None:
        return f"Lately the model gave what you did a {pct(d['strength'])} chance, on average."
    return "No finished day can be ranked for surprise yet." if d.get("date") else None


PHASES = {"settled": "Settled", "moving": "Moving", "transit": "Transit"}


def phases_sentence(d, now):
    runs = d.get("runs") or []
    if not runs:
        return None
    run = runs[0]
    where = run.get("country") or run.get("country_code") or "an unknown country"
    title = run.get("name") or f"{PHASES.get(run['phase'], run['phase'])} in {where}"
    if run.get("open"):
        return f"{title} since {day(run['first'], now)}, {_count(run['days'], 'day')} so far."
    return f"Latest stretch: {title}, {day(run['first'], now)} to {day(run['last'], now)}."


def learned_sentence(d, now):
    states, past = d.get("states") or [], d.get("past") or []
    if not states or not past:
        return None
    names = {s["state"]: s["name"] for s in states}
    name = names.get(past[-1]["state"]) or "Unnamed"
    return f"{day(past[-1]['last'], now)} read as “{name}”, one of {_count(len(states), 'type')} of day the model found."


FAMILIES = {
    "sleep": "sleep", "food": "food and drink", "shopping": "shopping", "transport": "transport",
    "outdoors": "outdoors and exercise", "culture": "culture", "work": "work", "social": "seeing people",
    "other": "something else", "unknown": "unknown places",
}


def place_types_sentence(d, now):
    weeks = d.get("weeks") or []
    if not d.get("places") or not weeks:
        return None
    week = weeks[-1]
    known = {k: v for k, v in week["hours"].items() if k not in ("sleep", "unknown") and v}
    if not known:
        return f"In the week of {day(week['start'], now)}, the time at stops was sleep or at unknown places."
    top = max(sorted(known), key=known.get)
    return (f"In the week of {day(week['start'], now)}, apart from sleep and unknown places, the most time at stops "
            f"went on {FAMILIES.get(top, top)} ({known[top]:g} h).")


def place_types_review(d):
    places = d.get("places") or []
    if not places:
        return None
    confirmed = sum(p["source"] == "label" for p in places)
    return f"{confirmed} of {_count(len(places), 'place')} confirmed by you, the rest guessed. Answer more in Review"


def transport_sentence(d, now):
    answered = sum(a["n"] for a in d.get("answers") or [])
    scores = d.get("scores")
    if not answered and not scores:
        return None
    said = f"You have answered {_count(answered, 'journey')}." if answered else "No journeys answered yet."
    if not scores:
        return said
    return f"{said} {'The model now decides how you travelled.' if scores['serving'] else 'Speed rules still decide how you travelled.'}"


SETTLING = {"sleep_midpoint": "sleep midpoint", "sleep_hours": "sleep", "resting_hr": "resting heart rate",
            "hrv": "heart rate variability", "steps": "steps", "spend": "spend", "hours_away": "hours away from base"}


def settling_sentence(d, now):
    moves = d.get("moves") or []
    if not moves:
        return None
    latest = moves[0]
    ago = f", {_count(latest['day'], 'day')} ago" if latest.get("day") is not None else ""
    taus = []
    for m in d.get("measures") or []:
        for move in m["moves"]:
            if move["date"] == latest["date"] and move.get("tau_days") is not None:
                taus.append((move["tau_days"], m["measure"]))
    head = f"You arrived on {day(latest['date'], now)}{ago}."
    if not taus:
        return f"{head} No measure gives a settling time for this move yet."
    tau, measure = min(taus)
    back = max(1, _round(tau * math.log(10)))
    return f"{head} {SETTLING.get(measure, measure).capitalize()} was 90% back to usual in about {_count(back, 'day')}."


KINDS = {"base": " · base", "road": " · on the road"}


def leg_name(leg, names):
    code = str(leg.get("country_code") or "")
    return f"{names.get(code) or code.upper()}{KINDS.get(leg.get('kind'), '')}"


def destinations_sentence(d, now):
    legs = d.get("legs") or []
    if not legs:
        return None
    latest, names = legs[-1], d.get("countries") or {}
    by_key = {(x["country_code"], x["start"]): x for x in legs}
    for near in latest.get("closest") or []:
        other = by_key.get((near["country_code"], near["start"]))
        if other:
            return (f"Your latest leg, {leg_name(latest, names)}, is most like {leg_name(other, names)} from "
                    f"{day(other['start'], now)}.")
    return f"{_count(len(legs), 'leg')} so far. The latest is {leg_name(latest, names)}."


def embeddings_sentence(d, now):
    days = d.get("days") or []
    if not days:
        return None
    last = days[-1]
    share = None if last.get("sure") is None else pct(last["sure"])
    if last.get("group") is None:
        extra = f" (the closest was only {share} sure)" if share else ""
        return f"{day(last['date'], now)} has no clear group{extra}."
    extra = f" ({share} sure)" if share else " (placed from its nearest days)"
    name = next((g.get("name") for g in d.get("groups") or [] if g["group"] == last["group"]), None)
    called = f"“{name}”" if name else f"group {last['group'] + 1}"
    return f"{day(last['date'], now)} sits in {called}{extra}."


def destinations_data(conn, table_exists):
    data = location_ml.build_destinations(conn, table_exists)
    data["countries"] = location_ml.country_names(conn, table_exists)
    return data


def correlations_sentence(d, now):
    return d["link"]["sentence"] if d.get("link") else None


def _last(key, field):
    """The date ``field`` of the last entry of ``data[key]``."""
    return lambda d: d[key][-1][field] if d.get(key) else None


def _first(key, field):
    return lambda d: d[key][0][field] if d.get(key) else None


def routine_when(d):
    ranked = [x["date"] for x in d.get("days") or [] if x.get("rank") is not None]
    return ranked[-1] if ranked else d.get("date")


# ── the list ─────────────────────────────────────────────────────────────────

INSIGHTS = (
    Insight("loc_novelty", "location/patterns", "Movement novelty", location_ml.build_novelty, novelty_sentence,
            unscored="Not scored: it is a count, with nothing to predict.",
            when=lambda d: (d.get("latest") or {}).get("date")),
    Insight("loc_routine", "location/patterns", "Routine and surprise", location_ml.build_routine, routine_sentence,
            when=routine_when),
    Insight("loc_phase_rule", "location/trips", "Trip phases", location_ml.build_phases, phases_sentence,
            review=lambda d: "Confirm or name a settled stretch in Review" if d.get("runs") else None,
            unscored="Not scored: it is a rule, not a model.",
            rule="Settled means the same base 9 of the last 14 nights.",
            when=_first("runs", "last")),
    Insight("loc_phases", "location/trips", "Types of day, learned", location_ml.build_learned_phases, learned_sentence,
            review=lambda d: "Name the types in Review" if d.get("states") else None,
            when=_last("past", "last")),
    Insight("loc_transport", "location/trips", "How you travel", location_ml.build_transport, transport_sentence,
            review=lambda d: "Answer more journeys in Review" if d.get("answers") or d.get("scores") else None),
    Insight("loc_settling", "location/trips", "Settling in and jet lag", location_ml.build_settling, settling_sentence,
            when=_first("moves", "date")),
    Insight("loc_destinations", "location/trips", "Destination profiles", destinations_data, destinations_sentence,
            when=_last("legs", "start")),
    Insight("loc_embeddings", "location/trips", "Day types", location_ml.build_embeddings, embeddings_sentence,
            when=_last("days", "date")),
    Insight("loc_place_types", "location/places", "Where the time goes", location_ml.build_place_types,
            place_types_sentence, review=place_types_review, when=_last("weeks", "start")),
    Insight("feature_correlations", "insights/connections", "Links between measures", correlations.build,
            correlations_sentence, unscored="Not scored: it measures links, with nothing to predict.",
            when=lambda d: d.get("finished_at")),
)


def read(spec, conn, table_exists, now):
    """(one registered model ready to send, the date it speaks about, or None while it has nothing to say).
    A read that fails costs that card only."""
    how = {"mode": "rule" if spec.rule else None, "score": spec.unscored, "data_needed": spec.rule or NOT_RUN,
           "last_run_at": None, "last_error": None}
    out = {"key": spec.key, "title": spec.title, "sentence": UNREADABLE, "data": None, "how": how, "review": None}
    said = None
    try:
        data = spec.build(conn, table_exists)
        status = data.pop("status", None)
        if status:
            how.update(mode=status["mode"], score=score_text(status, spec.unscored),
                       data_needed=status["reason"] or NOT_RUN, last_run_at=status["last_run_at"],
                       last_error=status["last_error"])
        sentence = spec.sentence(data, now)
        text = spec.review(data)
        if sentence:
            said = (spec.when(data) or how["last_run_at"] or "")[:10]
        out.update(data=data, sentence=sentence or (status or {}).get("reason") or
                   ("Nothing marked yet." if spec.rule else NOT_RUN),
                   review={"text": text, "link": spec.review_link} if text else None)
    except Exception:  # the rest of the page still works
        log.warning("Insight %s could not be read", spec.key, exc_info=True)
    return out, said


def one(spec, conn, table_exists, now):
    """One registered model, ready to send."""
    return read(spec, conn, table_exists, now)[0]


def section(name, conn, table_exists, now):
    """(the section's entries in the order registered, the keys that could not be read)."""
    found = [one(spec, conn, table_exists, now) for spec in INSIGHTS if spec.section == name]
    return found, [x["key"] for x in found if x["data"] is None]
