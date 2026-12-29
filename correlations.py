"""The strongest links between daily measures, in words, from TravelNet's latest correlation run.

Reads only, and only the stored results: compute-feature-correlations writes them nightly. The sentence is the one
src/mlCorrelations.js writes for a pair in the matrix (tests/test_correlations.py holds them to the same words).
"""
import json

MODEL = "feature_correlations"
TABLES = ("ml_runs", "ml_feature_correlations", "ml_daily_features")
TOP = 10
NOT_A_CAUSE = "A link is not a cause: it says two things moved together, never that one made the other happen."


def number(v):
    """Two decimals with a true minus sign, or a dash."""
    if v is None:
        return "—"
    text = f"{abs(v):.2f}"
    return f"−{text}" if v < 0 and float(text) else text


def mid_sentence(label):
    """Lower case for use mid-sentence, keeping short forms ("HRV", "VO2 max")."""
    if not label:
        return ""
    first = label.split(" ")[0]
    if len(first) > 1 and first == first.upper() and any("A" <= c <= "Z" for c in first):
        return label
    return label[0].lower() + label[1:]


def describe(cell, x_label, y_label, lag=0):
    """One day-to-day relationship in a sentence. Always a link, never a cause."""
    r = cell["spearman_rho"]
    x, y = mid_sentence(x_label), mid_sentence(y_label)
    way = "higher" if r >= 0 else "lower"
    when = " the next day" if lag == 1 else ""
    text = f"On days your {x} ran above your normal, your {y}{when} tended to run {way} than usual"
    low, high = cell["ci_low"], cell["ci_high"]
    interval = "" if low is None else f", 95% CI {number(low)} to {number(high)}"
    return f"{text} (ρ {number(r)}{interval}, {cell['n']} days)."


def latest_run(conn, table_exists):
    """{finished_at, days_used, min_pairs, features, failed} for the latest good run, or None without one."""
    if not all(table_exists(conn, t) for t in TABLES):
        return None
    row = conn.execute("SELECT id, finished_at, days_used, params_json, notes FROM ml_runs "
                       "WHERE model = ? AND status = 'success' ORDER BY started_at DESC, id DESC LIMIT 1",
                       (MODEL,)).fetchone()
    if not row:
        return None
    last = conn.execute("SELECT status FROM ml_runs WHERE model = ? ORDER BY started_at DESC, id DESC LIMIT 1",
                        (MODEL,)).fetchone()
    try:
        notes, params = json.loads(row["notes"] or "{}"), json.loads(row["params_json"] or "{}")
    except ValueError:
        notes, params = {}, {}
    return {"id": row["id"], "finished_at": row["finished_at"], "days_used": row["days_used"],
            "min_pairs": params.get("min_pairs", 30), "failed": last["status"] == "failed",
            "features": {f["key"]: f for f in notes.get("features", [])}}


def strongest(conn, run, lag=0, same_family=False, limit=TOP):
    """The strongest robust day-to-day links: [{x, y, title, sentence, rho, days, direction}]."""
    features = run["features"]
    out = []
    rows = conn.execute(
        "SELECT feature_x, feature_y, n, spearman_rho, ci_low, ci_high FROM ml_feature_correlations "
        "WHERE run_id = ? AND view = 'day_to_day' AND lag = ? AND robust = 1 AND structural = 0 "
        "AND spearman_rho IS NOT NULL ORDER BY ABS(spearman_rho) DESC, feature_x, feature_y", (run["id"], lag))
    for row in rows:
        x, y = features.get(row["feature_x"]), features.get(row["feature_y"])
        if not x or not y or (lag == 1 and row["feature_x"] == row["feature_y"]):
            continue
        if not same_family and x.get("family") == y.get("family"):
            continue
        xl, yl = x.get("label") or row["feature_x"], y.get("label") or row["feature_y"]
        out.append({
            "x": row["feature_x"], "y": row["feature_y"],
            "title": f"{xl} today → {yl} tomorrow" if lag == 1 else f"{xl} and {yl}",
            "sentence": describe(row, xl, yl, lag), "rho": round(row["spearman_rho"], 4), "days": row["n"],
            "direction": "together" if row["spearman_rho"] >= 0 else "opposite",
        })
        if len(out) == limit:
            break
    return out


def build(conn, table_exists) -> dict:
    """This model's entry in insights.py, in the shape every builder gives: its status row and its data."""
    run = latest_run(conn, table_exists)
    if run is None:
        return {"status": None, "link": None, "finished_at": None}
    top = strongest(conn, run, limit=1)
    return {
        "status": {
            "mode": "live", "metric": None, "model_score": None, "simple_score": None,
            "reason": f"A pair needs {run['min_pairs']} shared days; {run['days_used']} days are used so far.",
            "last_run_at": run["finished_at"], "last_error": "The latest run failed." if run["failed"] else None,
        },
        "link": top[0] if top else None, "finished_at": run["finished_at"],
    }
