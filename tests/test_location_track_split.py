"""The Location map draws the whole track, with a stay circle for each visit on top of it."""
import location_track

W0, W1 = "2026-12-01T00:00:00Z", "2026-12-01T23:59:00Z"
PLACE = (51.5000, -0.1000)


def pt(hhmm, lat, lon):
    return {"timestamp": f"2026-12-01T{hhmm}:00Z", "latitude": lat, "longitude": lon}


def visit(arr, dep, radius=None, pid=1):
    return {"id": pid, "known_place_id": pid, "label": "Hostel", "latitude": PLACE[0], "longitude": PLACE[1],
            "arrived_at": f"2026-12-01T{arr}:00Z", "departed_at": f"2026-12-01T{dep}:00Z" if dep else None,
            "radius_m": radius}


def stays(points, visits):
    return location_track.stays(visits, W0, W1, lambda a, b: [p for p in points if a <= p["timestamp"] <= b])


def test_stay_radius_is_capped_at_the_place_radius_and_ignores_points_outside_it():
    pts = [pt("09:00", 51.5, -0.1), pt("09:10", 51.5003, -0.1), pt("09:20", 51.52, -0.1)]   # last one ~2 km off
    (stay,) = stays(pts, [visit("09:00", "09:30", radius=100)])
    assert stay["radius_m"] <= 100 and stay["point_count"] == 3
    assert abs(stay["latitude"] - 51.50015) < 0.0001


def test_back_to_back_visits_and_an_open_visit():
    pts = [pt("09:00", 51.5, -0.1), pt("10:00", 51.5, -0.1), pt("11:00", 51.6, -0.1), pt("12:00", 51.6, -0.1)]
    v2 = {**visit("11:00", None, pid=2), "latitude": 51.6}
    got = stays(pts, [visit("09:00", "10:30"), v2])
    assert len(got) == 2 and got[1]["departed_at"] is None
    assert [s["point_count"] for s in got] == [2, 2]


def test_a_visit_without_points_still_shows_at_the_place():
    pts = [pt("08:00", 51.4, -0.1), pt("08:10", 51.41, -0.1)]
    (stay,) = stays(pts, [visit("12:00", "13:00")])
    assert (stay["latitude"], stay["longitude"]) == PLACE and stay["point_count"] == 0


def test_no_visits_is_no_stays():
    assert stays([pt("08:00", 51.4, -0.1)], []) == []


def test_the_line_keeps_the_points_inside_a_visit():
    pts = [pt("09:00", 51.5, -0.1), pt("09:10", 51.502, -0.1), pt("09:20", 51.502, -0.103), pt("09:30", 51.5, -0.103)]
    assert location_track.simplify_points(pts) == pts


def test_a_very_long_zigzag_is_simplified_without_recursing():
    pts = [{"timestamp": i * 60, "latitude": 51.5 + (i % 2) * 0.001, "longitude": -0.1 + i * 0.001} for i in range(3000)]
    assert len(location_track.simplify_points(pts)) == 3000
