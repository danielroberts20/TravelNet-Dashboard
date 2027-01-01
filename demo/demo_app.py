"""Demo server: the real Dashboard backend (app.py) running on invented data, read-only, behind a session gate.

    gunicorn demo.demo_app:app

What it does, in order of a request:
  1. app.py's own CSRF check (X-Requested-With + Origin) runs first, unchanged.
  2. gate() below: no session cookie -> 401; limits reached -> 429; per-IP rate limit -> 429;
     any write -> refused ("Demo: nothing was changed") and counted; any route not on an allow-list -> 404.
  3. Allowed reads reach the real route code, which reads the demo SQLite file (opened read-only) and talks to
     upstream.FakeRequests instead of the network.
Nothing here holds a real secret: the dashboard token and Flask key are random per process.
"""
import collections
import hmac
import os
import secrets
import sys
import tempfile
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(HERE))

# ---- limits (overridable by env) ---------------------------------------------------------------------------------
MAX_SECONDS = int(os.environ.get("DEMO_MAX_SECONDS", 20 * 60))
MAX_REQUESTS = int(os.environ.get("DEMO_MAX_REQUESTS", 600))
MAX_BLOCKED = int(os.environ.get("DEMO_MAX_BLOCKED", 5))
IP_PER_MINUTE = int(os.environ.get("DEMO_IP_PER_MINUTE", 120))
STARTS_PER_IP_HOUR = int(os.environ.get("DEMO_STARTS_PER_IP_HOUR", 6))
MAX_SESSIONS = int(os.environ.get("DEMO_MAX_SESSIONS", 300))
STREAMS_PER_SESSION = 2
STREAM_SECONDS = 60
COOKIE = "tn_demo"

# ---- environment for the real app (set BEFORE importing it) ------------------------------------------------------
DEMO_DB = Path(os.environ.get("DEMO_DB_PATH", HERE / "travel_demo.db"))
os.environ.update({
    "DASHBOARD_TOKEN": secrets.token_urlsafe(32),                       # never used for login; keeps app.py's fail-closed check happy
    "FLASK_SECRET_KEY": os.environ.get("DEMO_SESSION_SECRET") or secrets.token_urlsafe(32),
    "DB_PATH": str(DEMO_DB), "TRAVEL_YML_PATH": str(HERE / "travel.yml"), "SMART_DATA_PATH": str(HERE / "smart_data.json"),
    "PHOTOS_DIR": str(HERE / "photos"), "FLOW_RESULTS_PATH": str(HERE / "no_flow_results.json"),
    "FASTAPI_URL": "http://fastapi.invalid:8000", "TREVOR_URL": "http://trevor.invalid:8300",
    "PREFECT_API_URL": "http://prefect.invalid:4200/api", "PREFECT_UI_URL": "https://prefect.example.invalid",
    "WATCHDOG_IP": "192.0.2.10", "CSP_MODE": "enforce", "MAPTILER_API_KEY": "",
    "DASHBOARD_ORIGIN": os.environ.get("DEMO_ORIGIN", ""), "ACCESS_CHECK": "off",
})
for k in ("ADMIN_TOKEN", "FASTAPI_API_KEY", "TREVOR_API_KEY", "WATCHDOG_READ_TOKEN", "PREFECT_API_AUTH_STRING"):
    os.environ.pop(k, None)                                              # a demo server never holds real credentials

import build_demo_db  # noqa: E402
import upstream  # noqa: E402

if not DEMO_DB.exists() or os.environ.get("DEMO_REBUILD", "1") == "1":
    build_demo_db.build(DEMO_DB)
    problems = build_demo_db.check_no_leaks(DEMO_DB)
    if problems:
        raise RuntimeError("Demo DB failed the leak check: " + "; ".join(problems))

import app as dash  # noqa: E402  (the real Dashboard)
from flask import g, jsonify, make_response, request, Response  # noqa: E402
from itsdangerous import BadSignature, URLSafeTimedSerializer  # noqa: E402

app = dash.app


# ---- stand-ins for things the real app touches outside the DB ----------------------------------------------------
class _FakePsutil:
    @staticmethod
    def cpu_percent(interval=None):
        return 14.0

    @staticmethod
    def virtual_memory():
        return type("M", (), {"used": 1.2e9, "total": 4.0e9, "percent": 30.0})()

    @staticmethod
    def sensors_temperatures():
        return {"cpu_thermal": [type("T", (), {"label": "cpu", "current": 48.5})()]}


class _FakeShutil:
    @staticmethod
    def disk_usage(path):
        total, used = (2000e9, 410e9) if "backups" in str(path) else (256e9, 38e9)
        return type("U", (), {"total": total, "used": used, "free": total - used})()


class _NoSubprocess:
    PIPE = STDOUT = DEVNULL = -1

    @staticmethod
    def Popen(*a, **k):  # noqa: N802
        raise RuntimeError("Disabled in the demo")

    run = check_output = Popen


dash.requests = upstream.FakeRequests(str(DEMO_DB), dash.FASTAPI_URL, dash.PREFECT_API_URL, dash.TREVOR_URL, dash.WATCHDOG_IP)
dash.psutil, dash.shutil, dash.subprocess = _FakePsutil, _FakeShutil, _NoSubprocess
dash._get_resettable_tables = lambda: ["log_digest", "cron_results", "upload_log"]
dash.DOCS_DIR = tempfile.mkdtemp(prefix="demo-docs-")                 # empty: no internal docs are ever served
dash.WRITES = None                                                     # no write log
dash._signed_in = lambda: {"id": None} if g.get("demo_ok") else None   # login_required now means "has a live demo session"


# ---- sessions and limits ----------------------------------------------------------------------------------------
_signer = URLSafeTimedSerializer(app.secret_key, salt="tn-demo-session")
_lock = threading.Lock()
_sessions: dict[str, dict] = {}
_ip_hits: dict[str, collections.deque] = collections.defaultdict(collections.deque)
_ip_starts: dict[str, collections.deque] = collections.defaultdict(collections.deque)


def client_ip() -> str:
    # Render/Cloudflare put the caller first. Only meaningful behind that proxy; harmless locally.
    return (request.headers.get("CF-Connecting-IP") or request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
            or request.remote_addr or "?")


def _purge(now):
    for sid in [s for s, v in _sessions.items() if now - v["t0"] > MAX_SECONDS + 60]:
        del _sessions[sid]


def _hit(table, key, limit, window, now):
    q = table[key]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        return False
    q.append(now)
    return True


def _session_view(s, now):
    return {"active": True, "seconds_left": max(0, int(MAX_SECONDS - (now - s["t0"]))),
            "requests_left": max(0, MAX_REQUESTS - s["reqs"]), "blocked_left": max(0, MAX_BLOCKED - s["blocked"]),
            "limits": {"seconds": MAX_SECONDS, "requests": MAX_REQUESTS, "blocked": MAX_BLOCKED}}


def _ended(s, now):
    if now - s["t0"] > MAX_SECONDS:
        return "time"
    if s["reqs"] >= MAX_REQUESTS:
        return "requests"
    if s["blocked"] >= MAX_BLOCKED:
        return "blocked_writes"
    return None


def _current_session():
    raw = request.cookies.get(COOKIE)
    if not raw:
        return None
    try:
        sid = _signer.loads(raw, max_age=MAX_SECONDS + 60)
    except BadSignature:
        return None
    return _sessions.get(sid)


# ---- route allow-lists --------------------------------------------------------------------------------------------
# Reads that may reach the real handler (which only sees the demo DB and FakeRequests).
ALLOWED_GET = {
    "system_health_api", "overview_api", "db_meta_proxy", "db_tables_counts", "db_table_api", "db_table_download",
    "prune_tables_proxy", "ml_meta_proxy", "ml_tables", "ml_daily_summary_features", "ml_completeness_heatmap",
    "ml_correlations", "ml_correlation_pair", "ml_correlation_history", "ml_models",
    "crons_api", "prefect_deployments", "prefect_flow_run_status", "logs_config", "watchdog_logs", "watchdog_status",
    "logs_stream", "places_list", "sub_place_types", "place_sub_places", "places_visits", "place_stops", "place_visit_sub_places", "fastapi_health",
    "location_points", "location_journeys", "location_known_places", "location_coverage", "map_key", "config_get", "travel_yml_get", "status_proxy", "system_status_proxy", "trevor_brief_latest", "trevor_audit", "trevor_triage", "trevor_spend_story",
    "backups_proxy", "restore_list_proxy", "restore_stream_proxy", "restore_status_proxy", "restore_staged_proxy",
    "codex_tree", "codex_file", "trevor_health", "journal_days", "journal_day_brief", "journal_day",
    "journal_entries", "journal_export",
    "category_review_sample", "category_review_categories", "category_review_stats", "categoriser_report",
    "hub_finance_summary", "hub_location_summary", "hub_health_summary", "health_trends", "health_body", "health_sources", "health_gaps_list", "location_quality", "finance_transactions", "finance_spend_notes", "finance_aliases_list", "finance_unnamed_merchants", "finance_merchant_versions", "finance_places",
    "review_queue_list", "review_queue_detail", "review_queue_groups", "review_queue_rules", "review_queue_auto_handled", "review_queue_counts", "review_queue_recent", "finance_similar", "photo_file", "db_download", "openai_budget", "compute_state", "compute_logs", "timezones", "devices_list",
    "v1_overview_cards", "v1_finance_spending", "v1_finance_transactions", "v1_finance_merchants", "v1_finance_sources", "v1_today", "v1_today_brief", "v1_finance_cards", "v1_location_cards", "v1_health_cards", "v1_health_today", "v1_health_trends", "v1_health_body", "v1_health_sources", "v1_health_gaps", "v1_health_recover", "v1_location_now", "v1_location_places", "v1_location_trips", "v1_location_patterns", "v1_insights_findings", "v1_insights_connections", "v1_insights_models",
    "v1_system_watchdog", "v1_system_watchdog_log", "v1_data_health", "v1_data_health_location",
    "v1_system_status", "v1_system_pi", "v1_system_compute", "v1_system_jobs", "v1_system_job_run", "v1_system_digest",
    "v1_journal_days", "v1_journal_day", "v1_journal_entries",
    "v1_review", "v1_review_groups", "v1_review_recent", "v1_review_rules", "v1_review_auto", "v1_review_history",
}
# POSTs that do nothing but ask a canned question (the fake Trevor answers); they still count as requests.
ALLOWED_POST = {"trevor_chat", "journal_interview", "journal_draft", "help_ask"}
EXEMPT_PATHS = {"/healthz", "/demo/start", "/demo/session"}


def _deny(code, status, message, **extra):
    return jsonify({"error": message, "demo": code, **extra}), status


@app.before_request
def gate():
    if request.method == "OPTIONS" or request.path in EXEMPT_PATHS:
        return None
    now = time.time()
    ip = client_ip()
    with _lock:
        if not _hit(_ip_hits, ip, IP_PER_MINUTE, 60, now):
            return _deny("rate_limited", 429, "Too many requests, slow down")
        s = _current_session()
        if s is None:
            return _deny("no_session", 401, "Start the demo to continue")
        reason = _ended(s, now)
        if reason:
            return _deny("limit_reached", 429, "Demo session ended", reason=reason)
        s["reqs"] += 1
        write = request.method not in ("GET", "HEAD")
        if write and request.endpoint not in ALLOWED_POST:
            s["blocked"] += 1
            return _deny("read_only", 403, "Demo: nothing was changed (this demo is read-only)")
        if request.endpoint not in (ALLOWED_GET | ALLOWED_POST):
            return _deny("unavailable", 404, "Not available in the demo")
        g.demo_ok, g.demo_session = True, s
    return None


@app.after_request
def no_store(resp):
    if request.path in ("/healthz", "/demo/session"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


# ---- canned replacements for handlers that would otherwise touch the host -------------------------------------
def _sse(lines):
    return Response("".join(f"data: {ln}\n\n" for ln in lines), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


def demo_logs_stream():
    """A finite, invented log tail: 30 lines, then one new line every 2 seconds for at most STREAM_SECONDS."""
    s = g.demo_session
    with _lock:
        if s.get("streams", 0) >= STREAMS_PER_SESSION:
            return _deny("too_many_streams", 429, "Too many open streams")
        s["streams"] = s.get("streams", 0) + 1

    def generate():
        try:
            start = time.time()
            for i in range(30):
                yield f"data: 2030-01-01 00:{i:02d}:00 INFO demo: invented log line {i}\n\n"
            n = 30
            while time.time() - start < STREAM_SECONDS:
                time.sleep(2)
                n += 1
                yield f"data: {time.strftime('%Y-%m-%d %H:%M:%S')} INFO demo: invented log line {n}\n\n"
        finally:
            with _lock:
                s["streams"] -= 1

    return Response(generate(), mimetype="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


def demo_devices():
    """Three invented devices."""
    def at(days):
        return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + days * 86400))

    rows = [("Safari on Mac", -12, 0), ("Safari on iPhone", -30, -0.1), ("Chrome on Windows", -71, -9)]
    return jsonify({"session_days": 90, "access_check": "enforce", "devices": [
        {"id": i, "device": name, "signed_in": at(start), "last_used": at(used), "expires": at(start + 90),
         "current": i == 1, "access": "ok"} for i, (name, start, used) in enumerate(rows, 1)]})


app.view_functions["logs_stream"] = demo_logs_stream
app.view_functions["restore_stream_proxy"] = lambda: _sse(["error|The restore preview is not available in the demo"])
app.view_functions["db_download"] = lambda: _deny("read_only", 403, "Demo: downloading the database is disabled")
app.view_functions["devices_list"] = demo_devices
app.view_functions["restore_staged_proxy"] = lambda: jsonify({"staged": False})


# ---- session endpoints --------------------------------------------------------------------------------------------
def verify_turnstile(token: str, ip: str) -> bool:
    """Ask Cloudflare whether this Turnstile token is valid. Fails closed without a secret unless explicitly allowed."""
    secret = os.environ.get("TURNSTILE_SECRET", "")
    if not secret:
        return os.environ.get("DEMO_ALLOW_NO_CAPTCHA") == "1"
    if not token:
        return False
    import requests as real_requests  # the real library, only used here
    try:
        r = real_requests.post("https://challenges.cloudflare.com/turnstile/v0/siteverify",
                               data={"secret": secret, "response": token, "remoteip": ip}, timeout=5)
        return bool(r.json().get("success"))
    except Exception:
        return False


@app.route("/demo/start", methods=["POST"])
def demo_start():
    now, ip = time.time(), client_ip()
    token = (request.get_json(silent=True) or {}).get("turnstile", "")
    with _lock:
        if not _hit(_ip_hits, ip, IP_PER_MINUTE, 60, now):
            return _deny("rate_limited", 429, "Too many requests, slow down")
        if not _hit(_ip_starts, ip, STARTS_PER_IP_HOUR, 3600, now):
            return _deny("rate_limited", 429, "Too many demo sessions from this address; try again later")
        _purge(now)
        if len(_sessions) >= MAX_SESSIONS:
            return _deny("busy", 503, "The demo is busy, try again in a few minutes")
    if not verify_turnstile(token, ip):
        return _deny("captcha_failed", 403, "Verification failed")
    sid = secrets.token_urlsafe(16)
    with _lock:
        _sessions[sid] = {"t0": now, "reqs": 0, "blocked": 0, "streams": 0}
        view = _session_view(_sessions[sid], now)
    resp = make_response(jsonify(view))
    resp.set_cookie(COOKIE, _signer.dumps(sid), max_age=MAX_SECONDS, httponly=True, samesite="Lax",
                    secure=os.environ.get("DEMO_INSECURE_COOKIE") != "1")
    return resp


@app.route("/demo/session")
def demo_session():
    now = time.time()
    with _lock:
        s = _current_session()
        if s is None:
            return jsonify({"active": False})
        reason = _ended(s, now)
        view = _session_view(s, now)
    return jsonify({**view, "active": reason is None, "ended": reason})


# ---- keep the invented data fresh -------------------------------------------------------------------------------
# The trip ends yesterday and today's points stop an hour before the build, so an old build would show "last location
# 30 hours ago" and an empty 24h map. Rebuild it every DEMO_REFRESH_SECONDS (default hourly; 0 turns this off).
REFRESH_SECONDS = int(os.environ.get("DEMO_REFRESH_SECONDS", 3600))


def _refresh_loop():
    while True:
        time.sleep(REFRESH_SECONDS)
        try:
            problems = build_demo_db.rebuild_in_place(DEMO_DB)
            if problems:
                print("demo refresh skipped, leak check failed: " + "; ".join(problems), flush=True)
        except Exception as e:  # keep serving the old data rather than die
            print(f"demo refresh failed: {e}", flush=True)


if REFRESH_SECONDS > 0:
    threading.Thread(target=_refresh_loop, name="demo-refresh", daemon=True).start()
