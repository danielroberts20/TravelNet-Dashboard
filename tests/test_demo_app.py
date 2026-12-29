"""The demo server: session gate, read-only guarantee, no network, no real hosts in any answer."""
import os
import re
import socket
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="module")
def demo(tmp_path_factory):
    """Import demo.demo_app in isolation: it patches app.py in place, so other test modules must not see that."""
    saved_env = dict(os.environ)
    saved_mods = {k: v for k, v in sys.modules.items() if k in ("app", "upstream", "build_demo_db", "fixtures", "demo_app")}
    for k in saved_mods:
        del sys.modules[k]
    os.environ.update({"DEMO_DB_PATH": str(tmp_path_factory.mktemp("demo") / "d.db"), "DEMO_ALLOW_NO_CAPTCHA": "1",
                       "DEMO_INSECURE_COOKIE": "1", "DEMO_ORIGIN": "https://demo.example", "DEMO_REFRESH_SECONDS": "0"})
    sys.path.insert(0, str(ROOT / "demo"))
    import demo_app
    yield demo_app
    sys.path.remove(str(ROOT / "demo"))
    for k in ("app", "upstream", "build_demo_db", "fixtures", "demo_app"):
        sys.modules.pop(k, None)
    sys.modules.update(saved_mods)
    os.environ.clear()
    os.environ.update(saved_env)


HDR = {"X-Requested-With": "XMLHttpRequest", "Origin": "https://demo.example"}


@pytest.fixture
def client(demo):
    demo._sessions.clear()
    demo._ip_hits.clear()
    demo._ip_starts.clear()
    return demo.app.test_client()


def start(client):
    r = client.post("/demo/start", json={"turnstile": "x"}, headers=HDR)
    assert r.status_code == 200, r.get_data(as_text=True)
    return r


def sample_url(rule):
    subs = {"table": "known_places", "deployment_id": "x", "flow_run_id": "22222222-0000-4000-8000-000000000000",
            "day": time.strftime("%Y-%m-%d"), "slug": "x", "kind": "thumb"}
    url = re.sub(r"<(?:int:|path:)?(\w+)>", lambda m: subs.get(m.group(1), "1"), rule)
    return url


def allowed_get_rules(demo):
    return [(r.endpoint, sample_url(r.rule)) for r in demo.app.url_map.iter_rules()
            if r.endpoint in demo.ALLOWED_GET and "GET" in r.methods]


def test_no_session_is_refused_and_healthz_is_open(client):
    assert client.get("/api/overview").status_code == 401
    assert client.get("/api/overview").get_json()["demo"] == "no_session"
    r = client.get("/healthz")
    assert r.status_code == 200 and r.headers["Cache-Control"] == "no-store"
    assert client.get("/demo/session").get_json() == {"active": False}


def test_tampered_cookie_is_refused(client):
    start(client)
    client.set_cookie("tn_demo", "forged.value.here")
    assert client.get("/api/overview").status_code == 401


def test_captcha_fails_closed_without_secret(client, monkeypatch):
    monkeypatch.delenv("DEMO_ALLOW_NO_CAPTCHA")
    monkeypatch.delenv("TURNSTILE_SECRET", raising=False)
    assert client.post("/demo/start", json={}, headers=HDR).status_code == 403


def test_every_allowed_read_works_without_touching_the_network(client, demo, monkeypatch):
    monkeypatch.setattr(demo, "IP_PER_MINUTE", 1000)        # one walk of every read is more than a visitor makes in a minute
    def no_socket(*a, **k):
        raise AssertionError("the demo tried to open a network connection")
    monkeypatch.setattr(socket.socket, "connect", no_socket)
    start(client)
    bad = []
    # Routes that need a query string get one that exists in the demo's invented correlation run.
    query = {"ml_correlation_pair": "?x=avg_hrv_ms&y=sleep_hours&view=day_to_day&lag=0",
             "ml_correlation_history": "?x=avg_hrv_ms&y=sleep_hours&view=day_to_day",
             "location_coverage": "?west=-151&south=13&east=-149&north=16&zoom=9"}
    for endpoint, url in allowed_get_rules(demo):
        url += query.get(endpoint, "")
        r = client.get(url, headers=HDR, buffered=False) if endpoint == "logs_stream" else client.get(url, headers=HDR)
        ok = r.status_code == 200 or (endpoint in ("codex_file", "photo_file") and r.status_code in (200, 404)) \
            or (endpoint == "db_download" and r.status_code == 403)       # downloading the (demo) DB is refused on purpose
        if not ok:
            bad.append((endpoint, url, r.status_code, r.get_data(as_text=True)[:120] if endpoint != "logs_stream" else ""))
        if endpoint == "logs_stream":
            next(iter(r.response)); r.close()
        if endpoint == "ml_correlation_pair":
            assert len(r.get_json()["points"]) > 50 and r.get_json()["cell"]["robust"] == 1
        if endpoint == "location_coverage":
            assert len(r.get_json()["squares"]) > 10
    assert not bad, bad


FORBIDDEN = ("ts.net", "travelnet.dev", "pushcut", "hc-ping", "healthchecks.io")


def test_no_real_hostnames_in_any_answer(client, demo):
    start(client)
    for endpoint, url in allowed_get_rules(demo):
        if endpoint in ("logs_stream", "db_tables_counts"):
            continue
        body = client.get(url, headers=HDR).get_data(as_text=True).lower()
        for bad in FORBIDDEN:
            assert bad not in body, (endpoint, bad)


def test_every_write_is_refused_and_counted(client, demo):
    start(client)
    writes = [(r.endpoint, sample_url(r.rule), m) for r in demo.app.url_map.iter_rules()
              for m in sorted(r.methods & {"POST", "PUT", "PATCH", "DELETE"}) if r.endpoint not in demo.ALLOWED_POST | {"demo_start"}]
    assert len(writes) > 20
    seen = 0
    for endpoint, url, method in writes:
        demo._sessions[next(iter(demo._sessions))]["blocked"] = 0     # keep the session alive while sweeping
        r = client.open(url, method=method, json={}, headers=HDR)
        assert r.status_code == 403 and r.get_json()["demo"] == "read_only", (endpoint, method, r.status_code)
        seen += 1
    assert seen == len(writes)


def test_fifth_blocked_write_ends_the_session(client):
    start(client)
    for _ in range(demo_limit(client)):
        client.post("/api/restart", json={}, headers=HDR)
    r = client.get("/api/overview", headers=HDR)
    assert r.status_code == 429 and r.get_json()["reason"] == "blocked_writes"
    assert client.get("/demo/session").get_json()["active"] is False


def demo_limit(client):
    return 5


def test_request_cap_and_time_cap(client, demo, monkeypatch):
    monkeypatch.setattr(demo, "MAX_REQUESTS", 3)
    start(client)
    codes = [client.get("/api/crons", headers=HDR).status_code for _ in range(5)]
    assert codes == [200, 200, 200, 429, 429]
    monkeypatch.setattr(demo, "MAX_REQUESTS", 600)
    client2 = demo.app.test_client()
    start(client2)
    sid = list(demo._sessions)[-1]
    demo._sessions[sid]["t0"] -= demo.MAX_SECONDS + 1
    r = client2.get("/api/crons", headers=HDR)
    assert r.status_code == 429 and r.get_json()["reason"] == "time"


def test_per_ip_rate_limit(client, demo, monkeypatch):
    monkeypatch.setattr(demo, "IP_PER_MINUTE", 4)
    start(client)
    codes = [client.get("/api/crons", headers=HDR).status_code for _ in range(6)]
    assert codes[-1] == 429 and client.get("/api/crons", headers=HDR).get_json()["demo"] == "rate_limited"


def test_every_route_is_classified(demo):
    """A route added to app.py later must be placed on purpose: this fails until it is."""
    static = {"manifest", "service_worker", "serve_assets", "healthz", "spa", "login", "logout", "demo_start", "demo_session", "service_links",
              "static"}
    for r in demo.app.url_map.iter_rules():
        if "GET" in r.methods and r.endpoint not in demo.ALLOWED_GET | demo.ALLOWED_POST | static:
            pytest.fail(f"GET route {r.rule} ({r.endpoint}) is not on the demo allow-list")
    names = {r.endpoint for r in demo.app.url_map.iter_rules()}
    assert (demo.ALLOWED_GET | demo.ALLOWED_POST) <= names


def test_trevor_answers_are_canned(client):
    start(client)
    r = client.post("/api/trevor/chat", json={"message": "How much did I spend?"}, headers=HDR)
    d = r.get_json()
    assert r.status_code == 200 and d["demo"] is True and "35 GBP" in d["response"]
    assert [m["role"] for m in d["history"]] == ["user", "assistant"] and d["steps"][0]["tool"] == "query_db"


def test_trevor_demo_shows_every_part_of_the_page(client):
    """The starters on the Trevor page each get a canned answer: a chart, a table, photos, journal and doc sources."""
    start(client)
    ask = lambda q: client.post("/api/trevor/chat", json={"message": q}, headers=HDR).get_json()
    chart = ask("Chart my spending per week over the last two months")
    assert chart["figures"][0]["type"] == "bar" and len(chart["figures"][0]["points"]) == 8
    assert "| Place |" in ask("Which places have I spent the most time in?")["response"]
    assert ask("Show me photos from beaches or lakes")["sources"] == [{"kind": "photo", "photo_id": 1, "date": "2026-01-01"}]
    feel = ask("How have I been feeling lately?")
    assert {s["kind"] for s in feel["sources"]} == {"journal", "doc"}
    # Citations, speculation and suggested questions, each cited entry among the sources with its text.
    cited = set(re.findall(r"<CITE:([\w-]+)>", feel["response"]))
    journal = {s["id"]: s for s in feel["sources"] if s["kind"] == "journal"}
    assert cited and cited <= set(journal) and all(journal[i]["text"] for i in cited)
    assert "<SPEC>" in feel["response"] and feel["response"].count("<NEXT>") == 2
    other = ask("tell me a joke")
    assert other["steps"] == [] and "suggestions" in other["response"]


def test_no_real_credentials_are_loaded(demo):
    for k in ("ADMIN_TOKEN", "FASTAPI_API_KEY", "TREVOR_API_KEY", "WATCHDOG_READ_TOKEN", "PREFECT_API_AUTH_STRING"):
        assert k not in os.environ
    assert demo.dash.ADMIN_TOKEN == "" and demo.dash.FASTAPI_API_KEY == ""


def test_journal_interview_follows_its_script_and_then_drafts(client):
    start(client)
    day = client.get("/api/journal/days?mode=gaps").get_json()["days"][0]["date"]
    brief = client.get(f"/api/journal/days/{day}/brief").get_json()
    assert brief["places"] and brief["sections"] and isinstance(brief["flags"], list)   # the modal reads these
    hist, last = [], None
    for answer in ["a walk by the water", "a fish lunch", "calm", "more"]:
        r = client.post("/api/journal/interview", json={"date": day, "brief": brief["text"], "history": hist}, headers=HDR)
        assert r.status_code == 200
        last = r.get_json()
        assert isinstance(last["response"], str) and isinstance(last["checked"], list)
        hist += [{"role": "assistant", "content": last["response"]}, {"role": "user", "content": answer}]
    assert last["response"].startswith("That's enough to draft from")
    d = client.post("/api/journal/draft", json={"date": day, "facts": "x", "conversation": hist}, headers=HDR).get_json()
    assert "a walk by the water" in d["draft"] and d["gaps"] == []


def test_the_gap_day_has_no_entry_and_the_retro_day_is_marked(client):
    start(client)
    gaps = client.get("/api/journal/days?mode=gaps").get_json()["days"]
    assert len(gaps) == 1 and gaps[0]["entries"] == []
    every = client.get("/api/journal/days?mode=all").get_json()["days"]
    assert any(e["provenance"] == "retro" for d in every for e in d["entries"])


def test_openai_credit_card_shows_invented_figures_and_the_demo_has_no_admin_key(client, demo):
    start(client)
    d = client.get("/api/openai/budget", headers=HDR).get_json()
    assert d["configured"] is True and d["low"] is False and d["remaining"] == round(d["starting"] - d["spent"], 4)
    assert not any("OPENAI" in k for k in os.environ), "the demo process must not hold any OpenAI key"


def test_a_journal_day_shows_the_invented_demo_photo(client):
    """The day view, the card strip and the gallery all get one invented photo, and its file is served."""
    start(client)
    every = client.get("/api/journal/days?mode=all").get_json()["days"]
    with_photo = [d for d in every if d["photos"]]
    assert len(with_photo) == 1 and with_photo[0]["photos_total"] == 1 and with_photo[0]["entries"]
    day = with_photo[0]["date"]
    detail = client.get(f"/api/journal/days/{day}").get_json()
    assert [(p["id"], p["has_file"], p["hidden"]) for p in detail["photos"]] == [(1, 1, 0)]
    brief = client.get(f"/api/journal/days/{day}/brief").get_json()
    assert [p["id"] for p in brief["photos"]] == [1]
    for kind in ("thumb", "full"):
        r = client.get(f"/api/photos/1/{kind}")
        assert r.status_code == 200 and b"Invented demo photo" in r.data


def test_watchdog_status_stub_has_the_checks_the_overview_card_reads():
    import upstream
    s = upstream._watchdog_status()
    assert s["timestamp"] and len(s["checks"]) >= 8
    assert all(c["ok"] is True for c in s["checks"].values())
    assert s["api_ok"] is True and "ssh_lan" in s["checks"]


def test_spend_notes_card_shows_only_the_invented_notes(client):
    start(client)
    items = client.get("/api/finance/spend-notes", headers=HDR).get_json()["items"]
    assert {i["id"] for i in items} == {"demo-note-1", "demo-note-2", "demo-note-3"}
    assert {i["status"] for i in items} == {"matched", "pending", "ambiguous"}
    first = client.get("/api/finance/transactions", headers=HDR).get_json()["items"]
    assert any(i.get("note") == "flat white, first of the day" for i in first)
