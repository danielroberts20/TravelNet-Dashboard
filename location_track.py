"""The Location map's data: the line, the stays and the visits in a window, plus the distances on the status cards.

TravelNet stores each finished hour already summed up (``location_hours``) and the shape of each finished visit
(``location_stay_shapes``); see its database/location/hours/. This file joins them, and reads raw GPS points only for
what is not stored: the current hour, the part-hour a window starts in, and anything a late upload has just undone.
Without those tables (the demo, or an older TravelNet) everything comes from the raw points, with the same results.

The rules for distances, simplifying and stays are the same as in TravelNet's build.py: change both together.
"""

import json
import math
from datetime import datetime, timedelta, timezone

MAX_ACCURACY_M = 100.0    # fixes less precise than this are left out of distances
MAX_SPEED_MS = 300.0      # hops faster than a jet are bad fixes, left out of distances
MIN_HOP_M = 10.0          # sub-10 m hops are GPS wobble while standing still
_TINY_DEG = MIN_HOP_M / 111_320 / 2     # a step this small in both axes cannot reach MIN_HOP_M, so skip the trig
FOREVER = "9999-12-31T23:59:59Z"

# A place without its own radius uses TravelNet's global LOCATION_CHANGE_RADIUS_M (500 m by default).
DEFAULT_PLACE_RADIUS_M = 500
STAY_MIN_RADIUS_M = 25
STAY_SPREAD_QUANTILE = 0.8

# Map points: every Overland point plus the Shortcuts points that no Overland point duplicates (within +/-3 minutes).
# Each Overland point also carries its cleaned position (TravelNet's location_track_clean, refreshed every 10 minutes).
# Both stored tables are untouched; this only chooses what the map draws. Timestamps are stored as T...Z, so the window
# is built with strftime in the same format (datetime() returns "YYYY-MM-DD HH:MM:SS", which never compared correctly).
LOCATION_POINTS_SQL = """
            SELECT timestamp, latitude, longitude, source, activity, speed, battery, accuracy, clean_lat, clean_lon, spike
            FROM (
                SELECT 'overland' AS source, o.timestamp, o.latitude, o.longitude,
                       o.motion AS activity, o.speed,
                       o.battery_level AS battery, o.horizontal_accuracy AS accuracy,
                       c.latitude AS clean_lat, c.longitude AS clean_lon, c.spike
                FROM location_overland o
                LEFT JOIN location_track_clean c ON c.overland_id = o.id
                WHERE o.timestamp >= ? AND o.timestamp <= ?
                  AND NOT EXISTS (SELECT 1 FROM location_noise n WHERE n.overland_id = o.id)
                UNION ALL
                SELECT 'shortcuts', s.timestamp, s.latitude, s.longitude,
                       NULL, NULL, CAST(s.battery AS REAL) / 100.0, NULL,
                       NULL, NULL, NULL
                FROM location_shortcuts s
                WHERE s.timestamp >= ? AND s.timestamp <= ?
                  AND NOT EXISTS (
                    SELECT 1 FROM location_overland o2
                    WHERE o2.timestamp BETWEEN
                        strftime('%Y-%m-%dT%H:%M:%SZ', s.timestamp, '-3 minutes') AND
                        strftime('%Y-%m-%dT%H:%M:%SZ', s.timestamp, '+3 minutes')
                  )
            )
            ORDER BY timestamp ASC
"""


def _iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))


def haversine_m(lat1, lon1, lat2, lon2) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * 6_371_000 * math.asin(min(1.0, math.sqrt(h)))


def read_points(conn, start: str, end: str) -> list:
    return [dict(r) for r in conn.execute(LOCATION_POINTS_SQL, (start, end, start, end))]


# ── Joining stored hours and raw points ───────────────────────────────────────

def pieces(stored, start: str, end: str, split: str | None = None):
    """Cover [start, end] in time order: ("stored", hour) for each whole stored hour, ("raw", from, to) between them.

    A raw piece never crosses ``split``, which must be the start of an hour.
    """
    def raw(a, b):
        if split and a < split <= b:
            return [("raw", a, _iso(_parse(split) - timedelta(seconds=1))), ("raw", split, b)]
        return [("raw", a, b)]

    out, cursor = [], start
    for hour in sorted(stored):
        first, last = f"{hour}:00:00Z", f"{hour}:59:59Z"
        if first < start or last > end:
            continue
        if cursor < first:
            out += raw(cursor, _iso(_parse(first) - timedelta(seconds=1)))
        out.append(("stored", hour))
        cursor = _iso(_parse(last) + timedelta(seconds=1))
    if cursor <= end:
        out += raw(cursor, end)
    return out


def _stored_hours(conn, table_exists, columns: str, start: str, end: str) -> dict:
    if not table_exists(conn, "location_hours"):
        return {}
    return {r["hour"]: r for r in conn.execute(f"SELECT hour, {columns} FROM location_hours WHERE hour >= ? AND hour <= ?",
                                               (start[:13], end[:13]))}


# ── Distances (the recorded track, not the cleaned one) ───────────────────────

def _hop_m(a, b) -> float:
    """Metres from one (timestamp, lat, lon) fix to the next, 0 for wobble and impossible hops."""
    if abs(b[1] - a[1]) <= _TINY_DEG and abs(b[2] - a[2]) <= _TINY_DEG:
        return 0.0
    metres = haversine_m(a[1], a[2], b[1], b[2])
    if metres < MIN_HOP_M:
        return 0.0
    seconds = (_parse(b[0]) - _parse(a[0])).total_seconds()
    return metres if seconds > 0 and metres / seconds <= MAX_SPEED_MS else 0.0


def path_m(points) -> float:
    """Path length in metres over (timestamp, lat, lon) points in time order."""
    return sum(_hop_m(a, b) for a, b in zip(points, points[1:]))


def distances_km(conn, table_exists, start: str, today: str) -> tuple[float, float]:
    """(since ``start``, since ``today``), where ``today`` is a midnight."""
    noise = ("AND NOT EXISTS (SELECT 1 FROM location_noise n WHERE n.overland_id = o.id)"
             if table_exists(conn, "location_noise") else "")
    stored = _stored_hours(conn, table_exists, "path_m, first_ts, first_lat, first_lon, last_ts, last_lat, last_lon", start, FOREVER)
    total = since = 0.0
    prev = None
    for piece in pieces(stored, start, FOREVER, split=today):
        if piece[0] == "stored":
            r = stored[piece[1]]
            if r["first_ts"] is None:
                continue
            metres, first, last = r["path_m"], tuple(r)[2:5], tuple(r)[5:8]
        else:
            points = [tuple(r) for r in conn.execute(
                f"SELECT o.timestamp, o.latitude, o.longitude FROM location_overland o WHERE o.timestamp >= ? "
                f"AND o.timestamp <= ? AND COALESCE(o.horizontal_accuracy, 0) <= ? {noise} ORDER BY o.timestamp",
                (*piece[1:], MAX_ACCURACY_M))]
            if not points:
                continue
            metres, first, last = path_m(points), points[0], points[-1]
        hop = _hop_m(prev, first) if prev else 0.0
        total += metres + hop
        if first[0] >= today:
            since += metres + (hop if prev and prev[0] >= today else 0.0)
        prev = last
    return round(total / 1000, 1), round(since / 1000, 1)


# ── The line ──────────────────────────────────────────────────────────────────

def clean_line(points: list) -> list:
    """The points the line is drawn through: the cleaned position, or the recorded one where a point is not cleaned yet
    (the last few minutes, and Shortcuts points). Spikes are left out."""
    return [p if p["clean_lat"] is None else {**p, "latitude": p["clean_lat"], "longitude": p["clean_lon"]}
            for p in points if not p["spike"]]


def simplify_points(points: list) -> list:
    """Dedup nearby points then smooth with Douglas-Peucker.

    Pass 1 (15m/30s dedup): drops points that are both very close in space
    AND very close in time to the previous kept point — removes identical GPS
    pings without touching genuine movement.

    Pass 2 (Douglas-Peucker, ~12m tolerance): removes collinear/jitter points
    that lie within ~12m of the straight line between their neighbours, smoothing
    GPS drift during stationary periods. First and last points are always kept.
    """
    if len(points) <= 2:
        return points

    def dist_m(a, b):
        dlat = (b["latitude"] - a["latitude"]) * 111_000
        avg_lat = math.radians((a["latitude"] + b["latitude"]) / 2)
        dlon = (b["longitude"] - a["longitude"]) * 111_000 * math.cos(avg_lat)
        return math.sqrt(dlat ** 2 + dlon ** 2)

    def ts_epoch(ts):
        if isinstance(ts, (int, float)):
            return float(ts)
        try:
            from datetime import datetime as _dt
            return _dt.fromisoformat(ts.replace("Z", "+00:00")).timestamp()
        except Exception:
            return 0.0

    # Pass 1: 15m/30s dedup
    kept = [points[0]]
    for pt in points[1:-1]:
        prev = kept[-1]
        if dist_m(prev, pt) < 15 and abs(ts_epoch(pt["timestamp"]) - ts_epoch(prev["timestamp"])) < 30:
            continue
        kept.append(pt)
    kept.append(points[-1])

    if len(kept) <= 2:
        return kept

    # Pass 2: Douglas-Peucker — ~12m ≈ 0.00011° at mid-latitudes
    TOLERANCE = 0.00011

    def perp_dist(pt, a, b):
        x0, y0 = pt["longitude"],  pt["latitude"]
        x1, y1 = a["longitude"],   a["latitude"]
        x2, y2 = b["longitude"],   b["latitude"]
        dx, dy  = x2 - x1, y2 - y1
        if dx == 0 and dy == 0:
            return math.sqrt((x0 - x1) ** 2 + (y0 - y1) ** 2)
        return abs(dy * x0 - dx * y0 + x2 * y1 - y2 * x1) / math.sqrt(dx ** 2 + dy ** 2)

    keep = [False] * len(kept)
    keep[0] = keep[-1] = True
    todo = [(0, len(kept) - 1)]
    while todo:
        first, last = todo.pop()
        max_d, max_i = 0.0, 0
        for i in range(first + 1, last):
            d = perp_dist(kept[i], kept[first], kept[last])
            if d > max_d:
                max_d, max_i = d, i
        if max_d > TOLERANCE:
            keep[max_i] = True
            todo += [(first, max_i), (max_i, last)]
    return [p for p, k in zip(kept, keep) if k]


def read_line(conn, table_exists, start: str, end: str) -> tuple[list, int]:
    """(the simplified line, how many points it stands for)."""
    stored = _stored_hours(conn, table_exists, "points, track", start, end)
    line, count = [], 0
    for piece in pieces(stored, start, end):
        if piece[0] == "stored":
            hour, row = piece[1], stored[piece[1]]
            count += row["points"]
            line += [{"timestamp": f"{hour}:{s // 60:02}:{s % 60:02}Z", "latitude": lat, "longitude": lon}
                     for s, lat, lon in json.loads(row["track"])]
        else:
            points = read_points(conn, *piece[1:])
            count += len(points)
            line += [{k: p[k] for k in ("timestamp", "latitude", "longitude")} for p in simplify_points(clean_line(points))]
    return line, count


# ── Stays ─────────────────────────────────────────────────────────────────────

def _stay_shape(points: list, visit: dict) -> dict:
    """Where you actually were during a visit: the mean of its points (ignoring any outside the
    place's radius) and the radius holding 80% of them, at least 25 m and at most the place's radius.
    Falls back to the place's centre when the window holds no points for the visit."""
    place_r = visit.get("radius_m") or DEFAULT_PLACE_RADIUS_M
    inside = [p for p in points
              if haversine_m(visit["latitude"], visit["longitude"], p["latitude"], p["longitude"]) <= place_r]
    if not inside:
        return {"latitude": visit["latitude"], "longitude": visit["longitude"], "radius_m": STAY_MIN_RADIUS_M}
    lat = sum(p["latitude"] for p in inside) / len(inside)
    lon = sum(p["longitude"] for p in inside) / len(inside)
    d = sorted(haversine_m(lat, lon, p["latitude"], p["longitude"]) for p in inside)
    r = d[min(len(d) - 1, int(STAY_SPREAD_QUANTILE * (len(d) - 1)))]
    return {"latitude": lat, "longitude": lon, "radius_m": int(round(min(max(r, STAY_MIN_RADIUS_M), place_r)))}


def stays(visits: list, start: str, end: str, read, stored: dict | None = None) -> list:
    """One stay per visit in the window: a soft circle of where you actually were.

    The track is drawn through every stay, so these circles sit on top of it and hide nothing. ``visits`` are in order
    of arrival. ``read(start, end)`` returns raw points, for a visit the window cuts short or that has no stored shape
    for exactly these times and this place. Where visits overlap, a point belongs to the earlier one.
    """
    out, ended = [], ""
    for v in visits:
        after = ended if ended >= v["arrived_at"] else ""
        ended = max(ended, v["departed_at"] or "9")
        a, d = max(v["arrived_at"], start), min(v["departed_at"] or end, end)
        if d < a:
            continue
        key = "|".join(str(x) for x in (v["arrived_at"], v["departed_at"], after, v["latitude"], v["longitude"], v["radius_m"]))
        s = (stored or {}).get(v["id"])
        if s and s["visit_key"] == key and (a, d) == (v["arrived_at"], v["departed_at"]):
            shape = {k: s[k] for k in ("point_count", "latitude", "longitude", "radius_m")}
        else:
            points = [p for p in read(a, d) if p["timestamp"] > after]
            shape = {"point_count": len(points), **_stay_shape(points, v)}   # without points: the place's centre
        out.append({"known_place_id": v["known_place_id"], "label": v["label"],
                    "arrived_at": v["arrived_at"], "departed_at": v["departed_at"],
                    "place_latitude": v["latitude"], "place_longitude": v["longitude"], **shape})
    return out


def _read_visits(conn, table_exists, start: str, end: str) -> list:
    if not (table_exists(conn, "place_visits") and table_exists(conn, "known_places")):
        return []
    has_radius = any(r[1] == "radius_m" for r in conn.execute("PRAGMA table_info(known_places)"))
    return [dict(r) for r in conn.execute(f"""
        SELECT pv.id, pv.known_place_id, kp.label, kp.latitude, kp.longitude, pv.arrived_at, pv.departed_at,
               {'kp.radius_m' if has_radius else 'NULL AS radius_m'}
        FROM place_visits_cleaned pv
        JOIN known_places kp ON kp.id = pv.known_place_id
        WHERE pv.arrived_at <= ? AND (pv.departed_at >= ? OR pv.departed_at IS NULL)
        ORDER BY pv.arrived_at, pv.id
    """, (end, start))]


def build_track(conn, table_exists, window_start: datetime, window_end: datetime) -> dict:
    """The line, stays and visits the Location map draws for a window."""
    start, end = _iso(window_start), _iso(window_end)
    line, count = read_line(conn, table_exists, start, end)
    visits = _read_visits(conn, table_exists, start, end)
    stored = {}
    if visits and table_exists(conn, "location_stay_shapes"):
        stored = {r["visit_id"]: r for r in conn.execute(
            f"SELECT * FROM location_stay_shapes WHERE visit_id IN ({', '.join('?' * len(visits))})", [v["id"] for v in visits])}
    return {
        "segments": [line] if line else [],
        "stays": stays(visits, start, end, lambda a, b: read_points(conn, a, b), stored),
        "visits": [{
            **{k: v[k] for k in ("known_place_id", "label", "latitude", "longitude", "arrived_at", "departed_at")},
            "duration_mins": int(((_parse(v["departed_at"]) if v["departed_at"] else window_end)
                                  - _parse(v["arrived_at"])).total_seconds() / 60),
        } for v in visits],
        "single_point": len(line) < 2,
        "count": count,
        "simplified_count": len(line),
    }
