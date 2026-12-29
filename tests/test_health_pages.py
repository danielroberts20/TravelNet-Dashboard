"""What the Health pages say (health_pages.py), on invented numbers."""
from datetime import datetime, timezone

import app as dashboard
import health_pages

NOW = datetime(2026, 1, 15, 12, 0, tzinfo=timezone.utc)
NIGHT = {"hours": 5.5, "stages": {"Core": 3.0, "Deep": 1.0, "REM": 1.5}, "started": "2026-01-15T00:00:00Z",
         "ended": "2026-01-15T06:00:00Z"}


def summary(**today):
    return {"timezone": "UTC", "latest": {"quantity": "2026-01-15T11:00:00Z"}, "today": today}


def day(n, **values):
    return {"day": f"2026-01-{n:02d}", **values}


def chart(days, key):
    answer = health_pages.trends({"days": days, "timezone": "UTC"}, NOW)
    return next(c for c in answer["charts"] if c["key"] == key)


def test_a_day_with_nothing_recorded_is_null_and_left_out_of_the_average():
    days = [day(12, steps=4000), day(13), day(14, steps=6000), day(15, steps=100)]
    steps = chart(days, "steps")
    assert [p["values"] for p in steps["points"]] == [[4000], None, [6000], [100]]
    assert steps["sentence"].startswith("5,000 steps a day on average, over 2 finished days")   # not today, not the gap
    assert steps["points"][1]["text"] == "Tue 13 Jan: no data"


def test_a_partly_recorded_night_is_a_flagged_gap():
    days = [day(13, sleep_h=7.0, deep_h=1.0, rem_h=2.0, core_h=4.0), day(14, sleep_issue="watch_died")]
    sleep = chart(days, "sleep")
    assert sleep["points"][1]["values"] is None and sleep["points"][1]["flagged"]
    assert sleep["sentence"] == ("7h of sleep a night on average, over 1 recorded night. "
                                 "1 partly recorded night is left out.")
    assert [s["key"] for s in sleep["series"]] == ["deep", "rem", "core"]


def test_sleep_with_no_named_stage_is_still_drawn():
    sleep = chart([day(14, sleep_h=6.0)], "sleep")
    assert [s["key"] for s in sleep["series"]][-1] == "other" and sleep["points"][0]["values"] == [0, 0, 0, 360]


def test_today_with_no_steps_yet_says_nothing_rather_than_zero():
    answer = health_pages.today(summary(steps=0, steps_avg_7d=0), [day(15)], NOW)
    assert answer["steps"] is None and answer["steps_average"] is None and answer["sleep"] is None


def test_a_night_is_compared_with_the_nights_before_it():
    days = [day(n, sleep_h=7.0) for n in range(5, 15)] + [day(15, sleep_h=5.5)]
    sleep = health_pages.today(summary(sleep=NIGHT), days, NOW)["sleep"]
    assert sleep["title"] == "Last night" and sleep["minutes"] == 330
    assert [s["name"] for s in sleep["stages"]] == ["Deep", "REM", "Core"]
    assert sleep["comparison"] == "1h 30m less than your usual 7h (average of your last 10 recorded nights)."


def test_a_flagged_night_keeps_its_note_and_is_not_compared():
    days = [day(n, sleep_h=7.0) for n in range(5, 15)]
    sleep = health_pages.today(summary(sleep={**NIGHT, "issue": "watch_died"}), days, NOW)["sleep"]
    assert sleep["note"].startswith("Watch died mid-sleep") and sleep["comparison"] is None


def test_an_old_night_is_not_called_last_night():
    old = {**NIGHT, "started": "2026-01-09T00:00:00Z", "ended": "2026-01-09T06:00:00Z"}
    assert health_pages.today(summary(sleep=old), [], NOW)["sleep"]["title"] == "Last recorded night"


def test_the_line_is_quiet_when_all_is_well_and_links_to_the_worst_problem():
    s = summary()
    assert health_pages.line(s, NOW) == {"status": "ok", "text": "Up to date. Newest reading 1h ago", "link": None}
    s["gaps"] = {"open": 1, "confirmed": 1, "critical_open": 1}
    assert health_pages.line(s, NOW) == {"status": "bad", "text": "2 data gaps open, 1 critical", "link": "/system/data?area=health&open=gaps"}
    assert health_pages.line({}, NOW)["text"] == "No health data yet"


def test_the_gap_actions_are_routes_that_exist():
    gap = health_pages.gaps([{"id": 7, "status": "open", "metrics": ["Step Count"], "window_start": "2026-01-14T00:00:00Z"}])
    routes = dashboard.app.url_map.bind("localhost")
    for path in (gap["gaps"][0]["mark_exported"], gap["gaps"][0]["dismiss"]):
        assert routes.match(path, method="POST")
    closed = health_pages.gaps([{"id": 8, "status": "resolved", "window_start": "2026-01-14T00:00:00Z"}])["gaps"][0]
    assert closed["mark_exported"] is None and closed["dismiss"] is None


def test_the_recovery_job_is_found_by_name():
    assert health_pages.recover([{"id": "abc", "name": "Recover Health Gaps"}]) == {"post": "/api/prefect/run/abc"}
    assert health_pages.recover(None) == {"post": None}
