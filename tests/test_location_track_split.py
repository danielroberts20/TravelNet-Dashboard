"""The Location map's track is split into moving segments and stays (places revamp, 2026-12).

The old code replaced every point of a visit with one invented point at the place's centre, so the line
spiked into the centre and out again. Now a visit's points become a stay (a circle where you actually
were) and the line runs into its real first point and out of its real last point.
"""
from datetime import datetime, timezone

import app as dashboard

W0 = datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc)
W1 = datetime(2026, 12, 1, 23, 59, tzinfo=timezone.utc)
PLACE = (51.5000, -0.1000)


def pt(hhmm, lat, lon):
    return {"timestamp": f"2026-12-01T{hhmm}:00Z", "latitude": lat, "longitude": lon}


def visit(arr, dep, radius=None, pid=1):
    return {"id": pid, "known_place_id": pid, "label": "Hostel", "latitude": PLACE[0], "longitude": PLACE[1],
            "arrived_at": f"2026-12-01T{arr}:00Z", "departed_at": f"2026-12-01T{dep}:00Z" if dep else None,
            "radius_m": radius}


def test_line_meets_the_stay_at_real_points_not_the_centre():
    pts = [pt("08:00", 51.49, -0.10), pt("08:30", 51.495, -0.10),
           pt("09:00", 51.5003, -0.1001), pt("10:00", 51.5004, -0.1002), pt("11:00", 51.5002, -0.0999),
           pt("11:30", 51.505, -0.10), pt("12:00", 51.51, -0.10)]
    segs, stays = dashboard._split_track(pts, [visit("09:00", "11:00")], W0, W1)
    assert [len(s) for s in segs] == [3, 3]
    assert segs[0][-1] == pts[2]          # into the stay's first real point
    assert segs[1][0] == pts[4]           # out of its last real point
    assert all(p["latitude"] != PLACE[0] or p["longitude"] != PLACE[1] for s in segs for p in s)
    (stay,) = stays
    assert stay["point_count"] == 3 and stay["label"] == "Hostel"
    assert 25 <= stay["radius_m"] <= 500
    assert abs(stay["latitude"] - 51.5003) < 0.0002


def test_stay_radius_is_capped_at_the_place_radius_and_ignores_points_outside_it():
    pts = [pt("09:00", 51.5, -0.1), pt("09:10", 51.5003, -0.1), pt("09:20", 51.52, -0.1)]   # last one ~2 km off
    _, (stay,) = dashboard._split_track(pts, [visit("09:00", "09:30", radius=100)], W0, W1)
    assert stay["radius_m"] <= 100 and stay["point_count"] == 3
    assert abs(stay["latitude"] - 51.50015) < 0.0001


def test_back_to_back_visits_and_an_open_visit():
    pts = [pt("09:00", 51.5, -0.1), pt("10:00", 51.5, -0.1), pt("11:00", 51.6, -0.1), pt("12:00", 51.6, -0.1)]
    v2 = {**visit("11:00", None, pid=2), "latitude": 51.6}
    segs, stays = dashboard._split_track(pts, [visit("09:00", "10:30"), v2], W0, W1)
    assert len(stays) == 2 and stays[1]["departed_at"] is None
    assert segs == []                       # nothing moving between them in the data


def test_a_visit_without_points_still_shows_at_the_place():
    pts = [pt("08:00", 51.4, -0.1), pt("08:10", 51.41, -0.1)]
    segs, (stay,) = dashboard._split_track(pts, [visit("12:00", "13:00")], W0, W1)
    assert len(segs) == 1 and (stay["latitude"], stay["longitude"]) == PLACE and stay["point_count"] == 0


def test_no_visits_is_one_segment():
    pts = [pt("08:00", 51.4, -0.1), pt("08:10", 51.41, -0.1), pt("08:20", 51.42, -0.1)]
    segs, stays = dashboard._split_track(pts, [], W0, W1)
    assert segs == [pts] and stays == []
