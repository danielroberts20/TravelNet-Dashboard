import base64
import hashlib
import hmac
import json
import mimetypes
import os
import sqlite3
import subprocess
import threading
import time
import shutil
import psutil #type: ignore
from zoneinfo import ZoneInfo
from datetime import datetime, timedelta, timezone
from functools import wraps

import requests
from urllib.parse import quote, urlparse
from werkzeug.security import safe_join
from flask import ( #type: ignore
    Flask, render_template, request, redirect, make_response,
    url_for, session, flash, jsonify, Response, stream_with_context,
    send_from_directory, abort, g
)
from flask_cors import CORS #type: ignore

import logging
import re
import yaml

import access_check
import device_sessions
import explain_why
import api_v1
import finance_hub
import health_hub
import location_hub
import location_ml
import location_track
import watchdog_page
import write_log
from device_sessions import StoreUnavailable
from plain_errors import plain, upstream_message

class SilenceGetRequests(logging.Filter):
    def filter(self, record):
        msg = record.getMessage()
        return not ('" 200' in msg)

logging.getLogger("gunicorn.access").addFilter(SilenceGetRequests())

app = Flask(__name__)
app.secret_key = os.environ.get("FLASK_SECRET_KEY", "change-me-in-production")

# When DASHBOARD_ORIGIN is set (e.g. CF Pages URL), enable cross-origin requests.
# Unset in Docker Compose = same-origin only, no change in behaviour.
_dashboard_origin = os.environ.get("DASHBOARD_ORIGIN", "")
if _dashboard_origin:
    CORS(app, origins=[_dashboard_origin], supports_credentials=True)

ANSI_ESCAPE = re.compile(r'\x1b\[[0-9;]*m')



# ── Config ────────────────────────────────────────────────────────────────────
def _https_link(name: str) -> str:
    """An address the browser may open, from the environment; "" (no link shown) if it is unset or not https."""
    value = os.environ.get(name, "").strip().rstrip("/")
    return value if value.startswith("https://") else ""


DASHBOARD_TOKEN    = os.environ.get("DASHBOARD_TOKEN", "")
# Fail closed: an empty token would make an empty cookie count as "logged in", and the default Flask secret is public.
if not DASHBOARD_TOKEN:
    raise RuntimeError("DASHBOARD_TOKEN is not set; refusing to start (an empty token would let anyone in)")
if app.secret_key == "change-me-in-production":
    raise RuntimeError("FLASK_SECRET_KEY is not set (still the public default); refusing to start")
COOKIE_NAME        = "tn_session"
OLD_COOKIE_NAME    = "tn_auth"
# One session per device (length: SESSION_DAYS, default 90), and the check of Cloudflare's own login in front of us.
SESSIONS           = device_sessions.from_env()
WRITES             = write_log.from_env()          # None switches it off (the demo has no writes to record)
ACCESS             = access_check.AccessCheck(os.environ.get("ACCESS_CHECK", "report"),
                                              os.environ.get("ACCESS_TEAM_DOMAIN", ""), os.environ.get("ACCESS_AUD", ""))
DB_PATH            = os.environ.get("DB_PATH", "/data/travel.db")
FASTAPI_URL        = os.environ.get("FASTAPI_URL", "http://fastapi:8000")
FASTAPI_API_KEY    = os.environ.get("FASTAPI_API_KEY", "")
# Separate admin token for the destructive table-reset route on TravelNet (not the upload token). Unset = resets disabled.
ADMIN_TOKEN        = os.environ.get("ADMIN_TOKEN", "")
DOCKER_CONTAINER   = os.environ.get("DOCKER_CONTAINER_NAME", "travelnet-api")
TREVOR_CONTAINER   = os.environ.get("TREVOR_CONTAINER_NAME", "trevor")
TREVOR_URL         = os.environ.get("TREVOR_URL", "http://trevor:8300")
WATCHDOG_IP        = os.environ.get("WATCHDOG_IP", "")
# Read-only key for the Watchdog (its WATCHDOG_READ_TOKEN): it opens the log routes and can never press a button there.
# Without it the log panel shows "unavailable".
WATCHDOG_READ_TOKEN = os.environ.get("WATCHDOG_READ_TOKEN", "")
TREVOR_API_KEY     = os.environ.get("TREVOR_API_KEY", "")
PREFECT_API_URL    = os.environ.get("PREFECT_API_URL", "http://prefect-server:4200/api")
# Browser-facing Prefect UI base. Separate from PREFECT_API_URL, which is the
# container-internal address (http://prefect-server:4200/api) and not reachable
# from a browser.
PREFECT_UI_URL     = _https_link("PREFECT_UI_URL")
WATCHDOG_UI_URL    = _https_link("WATCHDOG_UI_URL")
# HTTP Basic credentials for the Prefect server, as "user:password" (same variable the
# Prefect SDK reads). None while the server is still open, so this is safe to roll out first.
_prefect_auth = os.environ.get("PREFECT_API_AUTH_STRING", "")
PREFECT_AUTH = tuple(_prefect_auth.split(":", 1)) if ":" in _prefect_auth else None
FLOW_RESULTS_PATH  = os.environ.get("FLOW_RESULTS_PATH", "/data/flow_results.json")
SMART_DATA_PATH    = os.environ.get("SMART_DATA_PATH",  "/data/smart_data.json")
TRAVEL_YML_PATH    = os.environ.get("TRAVEL_YML_PATH",  "/travel.yml")
MAPTILER_API_KEY   = os.environ.get("MAPTILER_API_KEY", "")


def fastapi_headers():
    h = {"Content-Type": "application/json"}
    if FASTAPI_API_KEY:
        h["Authorization"] = f"Bearer {FASTAPI_API_KEY}"
    return h


# Tables that can be reset from the dashboard (safelist).
# Fetched lazily on first use so there is no startup race condition with the
# ingest container. Cached permanently once a non-empty list is returned.
_resettable_tables_cache: list | None = None
_resettable_retry_after: float = 0.0   # don't re-hit a down FastAPI on every table in a loop
_RESETTABLE_RETRY_SECS = 30

def _get_resettable_tables() -> list:
    global _resettable_tables_cache, _resettable_retry_after
    if _resettable_tables_cache is not None:
        return _resettable_tables_cache
    if time.monotonic() < _resettable_retry_after:
        return []
    try:
        resp = requests.get(
            f"{FASTAPI_URL}/database/resettable-tables",
            headers=fastapi_headers(),
            timeout=10,
        )
        tables = resp.json().get("tables", [])
        if tables:
            _resettable_tables_cache = tables
            return _resettable_tables_cache
    except Exception as e:
        print(f"[resettable-tables] fetch failed: {e}")
    _resettable_retry_after = time.monotonic() + _RESETTABLE_RETRY_SECS
    return []

@app.route("/manifest.json")
def manifest():
    data = {
        "name": "TravelNet",
        "short_name": "TravelNet",
        "start_url": "/",
        "display": "standalone",
        "background_color": "#0d0f14",
        "theme_color": "#0d0f14",
        "icons": [
            {
                "src": "/static/icon-v2.png",
                "sizes": "180x180",
                "type": "image/png"
            }
        ]
    }
    resp = make_response(json.dumps(data))
    resp.headers["Content-Type"] = "application/manifest+json"
    return resp

# Served from the root (not /static/sw.js) so its default scope is '/' —
# needed to intercept navigations to any page, not just /static/*.
@app.route("/sw.js")
def service_worker():
    resp = send_from_directory("static", "sw.js")
    resp.headers["Content-Type"] = "application/javascript"
    resp.headers["Service-Worker-Allowed"] = "/"
    resp.headers["Cache-Control"] = "no-cache"
    return resp

# ── Auth ──────────────────────────────────────────────────────────────────────
def _token_ok(candidate) -> bool:
    """Constant-time comparison with the dashboard token (an empty/missing candidate never matches)."""
    return bool(candidate) and hmac.compare_digest(candidate.encode(), DASHBOARD_TOKEN.encode())


# ── Cross-site request protection ─────────────────────────────────────────────
# A page on another site can make the browser send a form POST to the Dashboard, cookie attached. So every write must
# (1) come from our own origin if the browser says where it came from, and (2) carry a custom header, which a
# cross-site form cannot set and a cross-site fetch cannot send without a CORS preflight (not allowed here).
_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


@app.before_request
def refuse_cross_site_writes():
    if request.method in _SAFE_METHODS:
        return None
    origin = request.headers.get("Origin")
    if origin and origin != _dashboard_origin and urlparse(origin).netloc != request.host:
        return jsonify({"error": "Cross-site request refused"}), 403
    if request.path != "/login" and request.headers.get("X-Requested-With") != "XMLHttpRequest":
        return jsonify({"error": "Missing X-Requested-With header"}), 403
    return None


# Content-Security-Policy: the browser runs only our own scripts and loads map data only from the hosts the
# app already uses. CSP_MODE: "enforce" | "report-only" (default: violations are only logged in the browser console,
# so a missing allow-list entry cannot break the map) | "off". frame-ancestors is always enforced.
CSP_MODE = os.environ.get("CSP_MODE", "report-only").strip().lower()
_MAP_HOSTS = "https://tiles.openfreemap.org https://api.maptiler.com https://tile.openstreetmap.org"
CSP_POLICY = "; ".join([
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",                                   # React sets inline style attributes
    "font-src 'self' data:",
    f"img-src 'self' data: blob: {_MAP_HOSTS}",
    f"connect-src 'self' {_MAP_HOSTS}",
    "worker-src 'self' blob:",                                            # MapLibre runs its tile workers from a blob
    "child-src blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
])


def _inline_script_hashes(path: str) -> str:
    """CSP hashes for the scripts written inside a static page, read from the file so an edit cannot go stale."""
    with open(path, encoding="utf-8") as f:
        scripts = re.findall(r"<script>(.*?)</script>", f.read(), re.S)
    return " ".join(f"'sha256-{base64.b64encode(hashlib.sha256(s.encode()).digest()).decode()}'" for s in scripts)


# The offline page keeps its script inline, so that it runs with the server unreachable. Allow exactly that script there.
_OFFLINE_PAGE = "/static/fallback.html"
_OFFLINE_CSP_POLICY = CSP_POLICY.replace(
    "script-src 'self'", f"script-src 'self' {_inline_script_hashes(os.path.join(app.root_path, 'static/fallback.html'))}")


@app.after_request
def add_security_headers(resp):
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    policy = _OFFLINE_CSP_POLICY if request.path == _OFFLINE_PAGE else CSP_POLICY
    if CSP_MODE == "enforce":
        resp.headers.setdefault("Content-Security-Policy", f"{policy}; frame-ancestors 'none'")
    else:
        resp.headers.setdefault("Content-Security-Policy", "frame-ancestors 'none'")
        if CSP_MODE != "off":           # anything else (including a typo) falls back to report-only, the safe default
            resp.headers.setdefault("Content-Security-Policy-Report-Only", policy)
    return resp


def _signed_in() -> dict | None:
    """The device session behind this request, or None. (The demo server replaces this with its own sessions.)"""
    return SESSIONS.find(request.cookies.get(COOKIE_NAME), g.get("access_result"))


def _access_refused():
    """Check Cloudflare's pass on this request; an answer to send if it must be stopped, else None."""
    g.access_result = ACCESS.result(request.headers.get(access_check.HEADER))
    if ACCESS.refuses(g.access_result):
        return jsonify({"error": "This request did not come through the Cloudflare login"}), 403
    return None


STREAM_CHECK_SECONDS = 30


def _while_signed_in(chunks, session_id):
    """Pass a live stream on, and end it soon after its device is signed out."""
    checked = time.monotonic()
    try:
        for chunk in chunks:
            if time.monotonic() - checked >= STREAM_CHECK_SECONDS:
                checked = time.monotonic()
                if not SESSIONS.is_live(session_id):
                    return
            yield chunk
    finally:
        if hasattr(chunks, "close"):
            chunks.close()


def login_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        refused = _access_refused()
        if refused:
            return refused
        device = _signed_in()
        if not device:
            # API routes return 401 JSON; the SPA handles the redirect to /login
            if request.path.startswith("/api/") or request.path.startswith("/logs/stream"):
                return jsonify({"error": "Unauthorized"}), 401
            return redirect(url_for("login"))
        g.device_id = device.get("id")
        if WRITES and request.method not in _SAFE_METHODS:
            g.write_entry = WRITES.start(device, request.method, request.url_rule.rule,
                                         write_log.target(request.view_args, request.get_json(silent=True)))
        resp = f(*args, **kwargs)
        if g.device_id is not None and isinstance(resp, Response) and resp.mimetype == "text/event-stream":
            resp.response = _while_signed_in(resp.response, g.device_id)
        return resp
    return decorated


@app.after_request
def finish_private_reply(resp):
    """Complete the write log entry, and keep replies that need a login out of the browser's cache."""
    if g.get("write_entry"):
        WRITES.finish(g.write_entry, resp.status_code)
    if "device_id" in g:
        resp.headers.setdefault("Cache-Control", "no-store")      # photos and live streams set their own
    return resp


@app.errorhandler(StoreUnavailable)
def session_store_unavailable(e):
    app.logger.error("Session storage unavailable: %s", e)
    return jsonify({"error": "Login storage is unavailable on the server"}), 503


@app.route("/login", methods=["POST"])
def login():
    refused = _access_refused()
    if refused:
        return refused
    addr = request.headers.get("CF-Connecting-IP") or request.remote_addr or "unknown"
    wait = SESSIONS.start_attempt(addr)
    if wait:
        minutes = -(-wait // 60)
        resp = jsonify({"error": f"Too many wrong tokens. Try again in {minutes} minute{'' if minutes == 1 else 's'}."})
        return resp, 429, {"Retry-After": str(wait)}
    token = (request.get_json(silent=True) or {}).get("token") or request.form.get("token")
    if not isinstance(token, str) or not _token_ok(token):
        app.logger.warning("Dashboard login: wrong token")
        return jsonify({"error": "Invalid token"}), 401
    SESSIONS.forget_attempts(addr)
    resp = make_response(jsonify({"ok": True}))
    resp.set_cookie(
        COOKIE_NAME,
        SESSIONS.open(request.headers.get("User-Agent", ""), g.access_result),
        max_age=SESSIONS.days * device_sessions.DAY,
        httponly=True,
        samesite="Lax",
        secure=True,
    )
    return resp


@app.route("/logout", methods=["POST"])
def logout():
    device = _signed_in()
    if device and device.get("id") is not None:
        SESSIONS.close(device["id"])
    resp = make_response(jsonify({"ok": True}))
    resp.delete_cookie(COOKIE_NAME)
    return resp


@app.after_request
def drop_old_cookie(resp):
    if OLD_COOKIE_NAME in request.cookies:      # from before device sessions; it no longer opens anything
        resp.delete_cookie(OLD_COOKIE_NAME)
    return resp


@app.route("/api/devices")
@login_required
def devices_list():
    return jsonify({"devices": SESSIONS.list(g.device_id), "session_days": SESSIONS.days,
                    "access_check": ACCESS.mode if ACCESS.configured else "off"})


@app.route("/api/devices/<int:session_id>/sign-out", methods=["POST"])
@login_required
def device_sign_out(session_id):
    if not SESSIONS.close(session_id):
        return jsonify({"error": "That device is not signed in"}), 404
    return jsonify({"ok": True})


@app.route("/api/devices/sign-out-others", methods=["POST"])
@login_required
def devices_sign_out_others():
    return jsonify({"signed_out": SESSIONS.close_all(keep_id=g.device_id)})


@app.route("/api/links")
@login_required
def service_links():
    """Addresses of the other consoles, from the environment: they are private, so the bundle does not hold them."""
    return jsonify({"watchdog": WATCHDOG_UI_URL, "prefect": PREFECT_UI_URL})

# ── Helpers ───────────────────────────────────────────────────────────────────
VIEW_COUNT_CAP = 100_000

def get_db(max_seconds: float | None = 30):
    """Read-only connection. Queries running longer than max_seconds are aborted
    (sqlite3.OperationalError: interrupted) so one slow query can't pin a gevent
    worker, which blocks on SQLite, until gunicorn kills it. Pass None to disable."""
    conn = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    if max_seconds:
        deadline = time.monotonic() + max_seconds
        # Return non-zero => abort the running statement. Checked every 100k VM steps.
        conn.set_progress_handler(lambda: 1 if time.monotonic() > deadline else 0, 100_000)
    return conn

def table_exists(conn, name):
    row = conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name=?", (name,)
    ).fetchone()
    return row is not None


def _has_column(conn, table, column) -> bool:
    """True if the table has the column (lets a route work both before and after an ingest-API schema change)."""
    return any(r[1] == column for r in conn.execute(f"PRAGMA table_info({table})").fetchall())

# ── Static assets (Vite build outputs to /assets/) ────────────────────────────
@app.route("/assets/<path:filename>")
def serve_assets(filename):
    # Vite puts a content hash in every name, so a file never changes and the browser may keep it. The build also
    # writes a .gz beside each script and stylesheet (see vite.config.js): send that when the browser accepts it.
    directory = os.path.join(app.root_path, "static/dist/assets")
    gz = safe_join(directory, filename + ".gz")
    if request.accept_encodings["gzip"] and gz and os.path.isfile(gz):
        resp = send_from_directory(directory, filename + ".gz", download_name=filename,
                                   mimetype=mimetypes.guess_type(filename)[0])
        resp.headers["Content-Encoding"] = "gzip"
    else:
        resp = send_from_directory(directory, filename)
    resp.headers["Cache-Control"] = "private, max-age=31536000, immutable"
    resp.headers["Vary"] = "Accept-Encoding"
    return resp

# ── Liveness probe ────────────────────────────────────────────────────────────
# Used by the Docker healthcheck. Must stay unauthenticated and explicit:
# the SPA catch-all below answers 200 for any unknown path, so probing an
# arbitrary URL proves nothing.

@app.route("/healthz")
def healthz():
    return "ok", 200, {"Content-Type": "text/plain"}


# ── SPA catch-all ─────────────────────────────────────────────────────────────
# Serves the React build for any URL not matched by an explicit Flask route.
# This means Flask still handles /api/*, /assets/*, /login, /logout, etc.,
# and React Router handles client-side navigation for everything else.

@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def spa(path):
    return send_from_directory("static/dist", "index.html")


# ── Routes ────────────────────────────────────────────────────────────────────



def _read_system_health():
    """Cheap, non-blocking CPU/RAM/temperature snapshot (no DB access)."""
    cpu  = psutil.cpu_percent(interval=None)
    ram  = psutil.virtual_memory()
    temps = {}
    try:
        for name, entries in psutil.sensors_temperatures().items():
            for e in entries:
                temps[e.label or name] = round(e.current, 1)
    except Exception:
        pass

    return {
        "cpu_pct":      cpu,
        "ram_used_gb":  round(ram.used  / 1e9, 2),
        "ram_total_gb": round(ram.total / 1e9, 2),
        "ram_pct":      ram.percent,
        "temps":        temps,
    }


@app.route("/api/system-health")
@login_required
def system_health_api():
    """Lightweight CPU/RAM/temperature snapshot, safe to poll frequently."""
    return jsonify(_read_system_health())


@app.route("/api/overview")
@login_required
def overview_api():
    """JSON equivalent of the index() template context — used by the React Overview page."""
    ssd_usage = shutil.disk_usage("/data")
    hdd_usage = None
    try:
        hdd_usage = shutil.disk_usage("/data/backups")
    except Exception:
        pass

    health = _read_system_health()

    smart_data = None
    try:
        with open(SMART_DATA_PATH) as _f:
            smart_data = json.load(_f)
    except (FileNotFoundError, json.JSONDecodeError):
        pass

    ssd_disk = {
        "used_gb":  round(ssd_usage.used  / 1e9, 2),
        "total_gb": round(ssd_usage.total / 1e9, 2),
        "pct":      round(ssd_usage.used / ssd_usage.total * 100, 1),
    }
    hdd_disk = {
        "used_gb":  round(hdd_usage.used  / 1e9, 2),
        "total_gb": round(hdd_usage.total / 1e9, 2),
        "pct":      round(hdd_usage.used / hdd_usage.total * 100, 1),
    } if hdd_usage else None

    tables = []
    api_usage = {}
    recent_logs = []
    try:
        conn = get_db()
        rows = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
        ).fetchall()
        for r in rows:
            tname = r["name"]
            count = conn.execute(f"SELECT COUNT(*) FROM [{tname}]").fetchone()[0]
            tables.append({"name": tname, "count": count, "resettable": tname in _get_resettable_tables()})

        if table_exists(conn, "api_usage"):
            for service in ["exchangerate.host", "open-meteo"]:
                row = conn.execute(
                    "SELECT * FROM api_usage WHERE service = ? ORDER BY month DESC LIMIT 1",
                    (service,)
                ).fetchone()
                if row:
                    api_usage[service] = dict(row)

        if table_exists(conn, "log_digest"):
            rows = conn.execute(
                "SELECT * FROM log_digest ORDER BY rowid DESC LIMIT 20"
            ).fetchall()
            recent_logs = [dict(r) for r in rows]

        conn.close()
    except Exception as e:
        return jsonify({"error": plain(e)}), 500

    return jsonify({
        "health":      health,
        "ssd_disk":    ssd_disk,
        "hdd_disk":    hdd_disk,
        "smart_data":  smart_data,
        "tables":      tables,
        "api_usage":   api_usage,
        "recent_logs": recent_logs,
        "now":         datetime.now(timezone.utc).isoformat(),
    })


# ── DB section ────────────────────────────────────────────────────────────────


@app.route("/api/db/meta")
@login_required
def db_meta_proxy():
    tables = {"tables": []}
    try:
        conn = get_db()
        rows = conn.execute(
            "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'ml_%' ORDER BY type, name"
        ).fetchall()
        for r in rows:
            tname = r["name"]
            ttype = r["type"]
            cols = [c[1] for c in conn.execute(f"PRAGMA table_info([{tname}])").fetchall()]
            tables["tables"].append({
                "name":       tname,
                "type":       ttype,
                "cols":       cols,
                "resettable": tname in _get_resettable_tables(),
            })
        conn.close()
    except Exception as e:
        flash(plain(e), "error")
    return jsonify(tables)

@app.route("/api/db/count")
@login_required
def db_tables_counts():
    def generate():
        try:
            conn = get_db()
            rows = conn.execute(
                "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') ORDER BY type, name"
            ).fetchall()
            for r in rows:
                tname = r["name"]
                if r["type"] == "view":
                    # Counting a view runs its full query (location_unified scans ~500k rows).
                    yield f"data: {json.dumps({'name': tname, 'count': '—'})}\n\n"
                    continue
                count = conn.execute(f"SELECT COUNT(*) FROM [{tname}]").fetchone()[0]
                yield f"data: {json.dumps({'name': tname, 'count': count})}\n\n"
            conn.close()
        except Exception as e:
            yield f"data: {json.dumps({'error': plain(e)})}\n\n"
        yield f"data: {json.dumps({'done': True})}\n\n"

    return Response(generate(), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})




@app.route("/api/db/table/<table>")
@login_required
def db_table_api(table):
    """JSON equivalent of db_table() — used by the React DatabaseTable page."""
    try:
        conn = get_db()
        exists = conn.execute(
            "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name=?", (table,)
        ).fetchone()
        if not exists:
            return jsonify({"error": f"Table '{table}' not found"}), 404

        # Use cursor description as the source of truth for column order —
        # PRAGMA table_info omits virtual/generated columns (e.g. total_wh).
        # PRAGMA is used only to enrich with type/notnull/pk metadata.
        pragma_rows = conn.execute(f"PRAGMA table_info([{table}])").fetchall()
        pragma_by_name = {r["name"]: r for r in pragma_rows}

        cursor = conn.execute(f"SELECT * FROM [{table}] LIMIT 0")
        if cursor.description:
            columns = [
                {
                    "cid":     i,
                    "name":    d[0],
                    "type":    pragma_by_name[d[0]]["type"] if d[0] in pragma_by_name else "—",
                    "notnull": bool(pragma_by_name[d[0]]["notnull"]) if d[0] in pragma_by_name else False,
                    "default": pragma_by_name[d[0]]["dflt_value"] if d[0] in pragma_by_name else None,
                    "pk":      bool(pragma_by_name[d[0]]["pk"]) if d[0] in pragma_by_name else False,
                }
                for i, d in enumerate(cursor.description)
            ]
        else:
            columns = []

        is_view = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='view' AND name=?", (table,)
        ).fetchone() is not None
        if is_view:
            # A full COUNT(*) re-runs the view (location_unified scans ~500k rows) on
            # every page request, so count at most VIEW_COUNT_CAP rows.
            total = conn.execute(
                f"SELECT COUNT(*) FROM (SELECT 1 FROM [{table}] LIMIT {VIEW_COUNT_CAP})"
            ).fetchone()[0]
            total_capped = total >= VIEW_COUNT_CAP
        else:
            total = conn.execute(f"SELECT COUNT(*) FROM [{table}]").fetchone()[0]
            total_capped = False
        page      = max(1, int(request.args.get("page", 1)))
        page_size = int(request.args.get("page_size", 50))
        page_size = max(10, min(page_size, 500))
        order     = request.args.get("order", "rowid")
        direction = request.args.get("dir", "desc").lower()
        if direction not in ("asc", "desc"):
            direction = "desc"

        col_names = [c["name"] for c in columns]
        if order not in col_names and order != "rowid":
            order = "rowid"

        offset = (page - 1) * page_size
        rows = conn.execute(
            f"SELECT * FROM [{table}] ORDER BY [{order}] {direction.upper()} LIMIT ? OFFSET ?",
            (page_size, offset)
        ).fetchall()
        rows = [list(r) for r in rows]

        total_pages = max(1, -(-total // page_size))
        conn.close()
    except Exception as e:
        return jsonify({"error": plain(e)}), 500

    return jsonify({
        "table":       table,
        "columns":     columns,
        "rows":        rows,
        "total":       total,
        "total_capped": total_capped,
        "page":        page,
        "page_size":   page_size,
        "total_pages": total_pages,
        "order":       order,
        "direction":   direction,
        "resettable":  table in _get_resettable_tables(),
    })

@app.route("/api/db/reset/<table>", methods=["POST"])
@login_required
def db_reset_api(table):
    """Clear one resettable table via TravelNet. Needs the admin token and a typed confirmation (the table name)."""
    if table not in _get_resettable_tables():
        return jsonify({"error": f"Table '{table}' is not in the reset safelist"}), 400
    body = request.get_json(silent=True) or {}
    if body.get("confirm") != table:
        return jsonify({"error": "Type the table name to confirm"}), 400
    if not ADMIN_TOKEN:
        return jsonify({"error": "Resets are disabled: ADMIN_TOKEN is not set on the Dashboard"}), 503
    try:
        resp = requests.post(
            f"{FASTAPI_URL}/database/reset",
            headers={"Authorization": f"Bearer {ADMIN_TOKEN}"},
            params={"table": table, "confirm": table},
            timeout=120,   # a backup is taken first
        )
        if resp.ok:
            return jsonify({"ok": True, "message": f"Table '{table}' cleared (backup taken first)"})
        try:
            detail = resp.json().get("detail", "")
        except ValueError:
            detail = ""
        return jsonify({"error": f"Reset refused ({resp.status_code}): {detail}"}), 502
    except Exception:
        app.logger.exception("Table reset request failed")
        return jsonify({"error": "Could not reach the ingest API"}), 503


@app.route("/db/table/<table>/download")
@login_required
def db_table_download(table):
    import csv
    import io
    try:
        conn = get_db(max_seconds=None)   # streamed export may legitimately run long
        exists = conn.execute(
            "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name=?", (table,)
        ).fetchone()
        if not exists:
            flash(f"Table '{table}' not found.", "error")
            return redirect(url_for("db_view"))

        cursor = conn.execute(f"SELECT * FROM [{table}]")
        cols = [d[0] for d in cursor.description]

        def generate():
            # Stream in batches so a large table is never held in memory and the
            # connection is closed even if the client disconnects.
            try:
                buf = io.StringIO()
                writer = csv.writer(buf)
                writer.writerow(cols)
                while True:
                    batch = cursor.fetchmany(2000)
                    if not batch:
                        break
                    writer.writerows(batch)
                    yield buf.getvalue()
                    buf.seek(0)
                    buf.truncate(0)
                if buf.tell():
                    yield buf.getvalue()
            finally:
                conn.close()

        return Response(
            stream_with_context(generate()),
            mimetype="text/csv",
            headers={"Content-Disposition": f"attachment; filename={table}.csv"}
        )
    except Exception as e:
        flash(f"Download failed: {plain(e)}", "error")
        return redirect(url_for("db_table", table=table))

@app.route("/db/download")
@login_required
def db_download():
    try:
        resp = requests.get(
            f"{FASTAPI_URL}/database/download",
            headers=fastapi_headers(),
            stream=True,
            timeout=30,
        )
        if not resp.ok:
            flash(f"Download failed: {upstream_message(resp)}", "error")
            return redirect(url_for("db_view"))

        filename = resp.headers.get("content-disposition", "").split("filename=")[-1] or "travel.db"
        return Response(
            resp.iter_content(chunk_size=8192),
            content_type="application/octet-stream",
            headers={"Content-Disposition": f"attachment; filename={filename}"}
        )
    except Exception as e:
        flash(f"Download failed: {plain(e)}", "error")
        return redirect(url_for("db_view"))


# ── DB pruning ────────────────────────────────────────────────────────────────

@app.route("/api/db/prune/tables")
@login_required
def prune_tables_proxy():
    try:
        resp = requests.get(
            f"{FASTAPI_URL}/database/prune/tables",
            headers=fastapi_headers(),
            timeout=5,
        )
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503

@app.route("/api/db/prune/preview", methods=["POST"])
@login_required
def prune_preview_proxy():
    data = request.get_json(silent=True) or {}
    try:
        resp = requests.post(
            f"{FASTAPI_URL}/database/prune/preview",
            headers=fastapi_headers(),
            json=data,
            timeout=30,
        )
        result = resp.json()

        if resp.ok and "counts" in result:
            # Fetch cascade_only + pre_delete from FastAPI so we're never
            # out of sync with the server-side definition.
            try:
                tables_resp = requests.get(
                    f"{FASTAPI_URL}/database/prune/tables",
                    headers=fastapi_headers(),
                    timeout=5,
                )
                tables_meta = tables_resp.json() if tables_resp.ok else {}
            except Exception:
                tables_meta = {}

            no_direct_ts = (
                set(tables_meta.get("cascade_only", []))
                | set(tables_meta.get("pre_delete", []))
            )

            totals = {}
            conn = get_db()
            try:
                for table in result["counts"]:
                    if table not in no_direct_ts:
                        row = conn.execute(
                            f"SELECT COUNT(*) FROM [{table}]"
                        ).fetchone()
                        totals[table] = row[0] if row else 0
            except Exception:
                pass
            finally:
                conn.close()

            result["totals"] = totals

        return (json.dumps(result), resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/db/prune/execute", methods=["POST"])
@login_required
def prune_execute_proxy():
    data = request.get_json(silent=True) or {}
    if not ADMIN_TOKEN:
        return jsonify({"error": "Pruning is disabled: ADMIN_TOKEN is not set on the Dashboard"}), 503
    try:
        resp = requests.post(
            f"{FASTAPI_URL}/database/prune/execute",
            headers={"Authorization": f"Bearer {ADMIN_TOKEN}"},
            json=data,
            timeout=600,
        )
        if resp.status_code in (401, 403):
            # Not a Dashboard-session problem: do not pass the 401 through (the frontend would bounce to /login).
            return jsonify({"error": "TravelNet refused the admin token; check ADMIN_TOKEN on both sides"}), 502
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception:
        app.logger.exception("Prune request failed")
        return jsonify({"error": "Could not reach the ingest API"}), 503


# ── ML section ────────────────────────────────────────────────────────────────

# Health gap groups (TravelNet health_gaps/config.py) whose unresolved gaps stop a day counting as
# health-complete on the ML heatmap. Walking metrics and the sparse single metrics are left out.
ML_HEALTH_GAP_GROUPS = ("sleep", "watch_vitals", "activity_totals")


@app.route("/api/ml/meta")
@login_required
def ml_meta_proxy():
    tables = {"tables": []}
    try:
        conn = get_db()
        rows = conn.execute(
            "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name LIKE 'ml_%' ORDER BY type, name"
        ).fetchall()
        for r in rows:
            tname = r["name"]
            ttype = r["type"]
            cols = [c[1] for c in conn.execute(f"PRAGMA table_info([{tname}])").fetchall()]
            tables["tables"].append({
                "name":       tname,
                "type":       ttype,
                "cols":       cols,
                "resettable": tname in _get_resettable_tables(),
            })
        conn.close()
    except Exception as e:
        flash(plain(e), "error")
    return jsonify(tables)


@app.route("/api/ml/tables")
@login_required
def ml_tables():
    """Enhanced ml_ table listing with row count, date range, and last updated."""
    tables = {"tables": []}
    try:
        conn = get_db()
        rows = conn.execute(
            "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name LIKE 'ml_%' ORDER BY type, name"
        ).fetchall()
        for r in rows:
            tname = r["name"]
            ttype = r["type"]
            col_info = conn.execute(f"PRAGMA table_info([{tname}])").fetchall()
            cols = [c[1] for c in col_info]
            row_count = conn.execute(f"SELECT COUNT(*) FROM [{tname}]").fetchone()[0]

            # Find first column that looks like a timestamp
            ts_col = None
            for ci in col_info:
                cname = ci[1].lower()
                ctype = (ci[2] or "").upper()
                if ctype in ("TEXT", "DATETIME", "") and any(k in cname for k in ("ts", "date", "_at")):
                    ts_col = ci[1]
                    break

            date_range = None
            last_updated = None
            if ts_col and row_count > 0:
                dr = conn.execute(
                    f"SELECT MIN([{ts_col}]), MAX([{ts_col}]) FROM [{tname}]"
                ).fetchone()
                if dr and dr[0]:
                    date_range = {"min": dr[0], "max": dr[1]}
                    last_updated = dr[1]

            tables["tables"].append({
                "name":         tname,
                "type":         ttype,
                "cols":         cols,
                "resettable":   tname in _get_resettable_tables(),
                "row_count":    row_count,
                "date_range":   date_range,
                "last_updated": last_updated,
            })
        conn.close()
    except Exception as e:
        return jsonify({"error": plain(e)}), 500
    return jsonify(tables)


@app.route("/api/ml/daily-summary-features")
@login_required
def ml_daily_summary_features():
    """Coverage statistics for ML-relevant columns in daily_summary."""
    ML_COLUMNS = [
        "movement_entropy", "settling_day", "novelty_score",
        "atl", "ctl", "tsb", "workout_tss", "sleep_midpoint_hr",
        "mood_classification", "anomaly_score", "is_anomaly",
        "travel_phase", "day_embedding_id",
    ]
    DOMAIN_MAP = {
        "movement_entropy":   "location",
        "settling_day":       "location",
        "novelty_score":      "location",
        "atl":                "health",
        "ctl":                "health",
        "tsb":                "health",
        "workout_tss":        "health",
        "sleep_midpoint_hr":  "health",
        "mood_classification": "health",
        "anomaly_score":      "ml",
        "is_anomaly":         "ml",
        "travel_phase":       "ml",
        "day_embedding_id":   "ml",
    }
    TEXT_COLUMNS = {"mood_classification", "travel_phase"}

    try:
        conn = get_db()
        if not conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='daily_summary'"
        ).fetchone():
            conn.close()
            return jsonify({"features": []})

        actual_cols = {c[1] for c in conn.execute("PRAGMA table_info(daily_summary)").fetchall()}
        total_count = conn.execute("SELECT COUNT(*) FROM daily_summary").fetchone()[0]

        features = []
        for col in ML_COLUMNS:
            if col not in actual_cols:
                continue

            non_null = conn.execute(
                f"SELECT COUNT(*) FROM daily_summary WHERE [{col}] IS NOT NULL"
            ).fetchone()[0]
            coverage = round(non_null / total_count * 100, 1) if total_count > 0 else 0.0

            entry = {
                "column":         col,
                "domain":         DOMAIN_MAP.get(col, "ml"),
                "non_null_count": non_null,
                "total_count":    total_count,
                "coverage_pct":   coverage,
            }

            if col in TEXT_COLUMNS:
                top = conn.execute(
                    f"SELECT [{col}], COUNT(*) AS cnt FROM daily_summary "
                    f"WHERE [{col}] IS NOT NULL GROUP BY [{col}] ORDER BY cnt DESC LIMIT 3"
                ).fetchall()
                entry["top_values"] = [{"value": r[0], "count": r[1]} for r in top]
                entry["min"] = None
                entry["max"] = None
                entry["mean"] = None
            else:
                if non_null > 0:
                    stats = conn.execute(
                        f"SELECT MIN([{col}]), MAX([{col}]), AVG([{col}]) "
                        f"FROM daily_summary WHERE [{col}] IS NOT NULL"
                    ).fetchone()
                    entry["min"]  = round(stats[0], 3) if stats[0] is not None else None
                    entry["max"]  = round(stats[1], 3) if stats[1] is not None else None
                    entry["mean"] = round(stats[2], 3) if stats[2] is not None else None
                else:
                    entry["min"] = entry["max"] = entry["mean"] = None

            recent_rows = conn.execute(
                f"SELECT [{col}] FROM daily_summary ORDER BY date DESC LIMIT 7"
            ).fetchall()
            recent = [r[0] for r in recent_rows]
            recent.reverse()
            entry["recent"] = recent

            features.append(entry)

        conn.close()
        return jsonify({"features": features})
    except Exception as e:
        return jsonify({"error": plain(e)}), 500


@app.route("/api/ml/completeness-heatmap")
@login_required
def ml_completeness_heatmap():
    """Daily completeness flags for the ML coverage heatmap."""
    try:
        conn = get_db()
        if not conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='daily_summary'"
        ).fetchone():
            conn.close()
            return jsonify({"days": []})

        actual = {c[1] for c in conn.execute("PRAGMA table_info(daily_summary)").fetchall()}

        def col_case(col):
            return col in actual

        # Health: the day's health window has closed (TravelNet sets health_complete four days after the
        # date) and no unresolved health gap in a core group overlaps it. A missing night the gap check
        # chose not to chase, or a gap already requested and settled, does not block the day.
        health_closed_expr = "COALESCE(health_complete, 0)" if col_case("health_complete") else "0"
        has_gap_table = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='health_gap_events'"
        ).fetchone()
        if has_gap_table and col_case("utc_start") and col_case("utc_end"):
            open_gap_expr = f"""EXISTS (
                SELECT 1 FROM health_gap_events g
                WHERE g.status IN ('open', 'confirmed')
                  AND g.group_key IN ({", ".join(f"'{k}'" for k in ML_HEALTH_GAP_GROUPS)})
                  AND g.window_start < daily_summary.utc_end
                  AND (g.window_end IS NULL OR g.window_end > daily_summary.utc_start)
            )"""
        else:
            open_gap_expr = "0"
        location_expr = (
            "CASE WHEN distance_km IS NOT NULL OR movement_entropy IS NOT NULL THEN 1 ELSE 0 END"
            if col_case("distance_km") or col_case("movement_entropy") else "0"
        )
        if col_case("steps") and col_case("active_energy_kcal"):
            pi_expr = "CASE WHEN steps IS NOT NULL AND active_energy_kcal IS NOT NULL THEN 1 ELSE 0 END"
        elif col_case("steps"):
            pi_expr = "CASE WHEN steps IS NOT NULL THEN 1 ELSE 0 END"
        else:
            pi_expr = "0"
        spend_expr = (
            "CASE WHEN spend_gbp IS NOT NULL THEN 1 ELSE 0 END"
            if col_case("spend_gbp") else "0"
        )
        weather_expr = (
            "CASE WHEN temp_avg_c IS NOT NULL THEN 1 ELSE 0 END"
            if col_case("temp_avg_c") else "0"
        )

        rows = conn.execute(f"""
            SELECT
                date,
                {health_closed_expr} AS health_closed,
                {open_gap_expr}      AS health_open_gap,
                {location_expr} AS location_complete,
                {pi_expr}       AS pi_complete,
                {spend_expr}    AS spend_complete,
                {weather_expr}  AS weather_complete
            FROM daily_summary
            ORDER BY date ASC
        """).fetchall()

        days = []
        for r in rows:
            closed, open_gap = r[1] or 0, r[2] or 0
            lc, pc, sc, wc = r[3] or 0, r[4] or 0, r[5] or 0, r[6] or 0
            hc = 1 if closed and not open_gap else 0
            reason = None if hc else ("not_closed" if not closed else "unresolved_gap")
            days.append({
                "date":              r[0],
                "health_complete":   hc,
                "health_reason":     reason,
                "location_complete": lc,
                "pi_complete":       pc,
                "spend_complete":    sc,
                "weather_complete":  wc,
                "score":             hc + lc + pc + sc + wc,
            })

        conn.close()
        return jsonify({"days": days})
    except Exception as e:
        return jsonify({"error": plain(e)}), 500


# ── ML: feature correlations ──────────────────────────────────────────────────
# Written nightly by TravelNet's compute-feature-correlations flow into ml_runs,
# ml_daily_features and ml_feature_correlations. These routes only read the latest successful run.
ML_CORR_MODEL = "feature_correlations"
ML_CORR_VIEWS = ("day_to_day", "within_country", "raw")
ML_CORR_CELL_COLUMNS = ("feature_x", "feature_y", "n", "n_eff", "spearman_rho", "pearson_r", "ci_low", "ci_high",
                        "q_value", "split_half_ok", "structural", "robust")


def _ml_corr_tables_exist(conn):
    names = {r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('ml_runs','ml_feature_correlations','ml_daily_features')")}
    return len(names) == 3


def _ml_corr_latest_run(conn):
    row = conn.execute(
        "SELECT id, version, started_at, finished_at, days_used, features_used, params_json, notes FROM ml_runs "
        "WHERE model = ? AND status = 'success' ORDER BY started_at DESC, id DESC LIMIT 1", (ML_CORR_MODEL,)).fetchone()
    if not row:
        return None
    try:
        notes = json.loads(row["notes"] or "{}")
    except ValueError:
        notes = {}
    try:
        params = json.loads(row["params_json"] or "{}")
    except ValueError:
        params = {}
    return {"id": row["id"], "version": row["version"], "started_at": row["started_at"],
            "finished_at": row["finished_at"], "days_used": row["days_used"], "features_used": row["features_used"],
            "params": params, "notes": notes}


def _ml_corr_lag():
    try:
        lag = int(request.args.get("lag", 0))
    except ValueError:
        return None
    return lag if lag in (0, 1) else None


def _r4(v):
    return round(v, 4) if isinstance(v, float) else v


@app.route("/api/ml/correlations")
@login_required
def ml_correlations():
    """Latest correlation run for one lag: run details, the feature list and every cell in all three views."""
    lag = _ml_corr_lag()
    if lag is None:
        return jsonify({"error": "lag must be 0 or 1"}), 400
    try:
        conn = get_db()
        try:
            if not _ml_corr_tables_exist(conn):
                return jsonify({"run": None, "features": [], "views": {}, "status": "no_tables"})
            run = _ml_corr_latest_run(conn)
            if run is None:
                return jsonify({"run": None, "features": [], "views": {}, "status": "no_run"})
            notes = run.pop("notes")
            views = {v: [] for v in ML_CORR_VIEWS}
            for r in conn.execute(
                    f"SELECT view, {', '.join(ML_CORR_CELL_COLUMNS)} FROM ml_feature_correlations "
                    "WHERE run_id = ? AND lag = ? ORDER BY feature_x, feature_y", (run["id"], lag)):
                if r["view"] in views:
                    views[r["view"]].append([_r4(r[c]) for c in ML_CORR_CELL_COLUMNS])
            return jsonify({
                "status": "ok", "lag": lag, "run": run, "columns": list(ML_CORR_CELL_COLUMNS), "views": views,
                "features": notes.get("features", []), "families": notes.get("families", []),
                "excluded": {**notes.get("excluded_by_design", {}), **notes.get("excluded_this_run", {})},
                "transit_days_excluded": notes.get("transit_days_excluded"),
            })
        finally:
            conn.close()
    except Exception as e:
        return jsonify({"error": plain(e)}), 500


@app.route("/api/ml/correlations/pair")
@login_required
def ml_correlation_pair():
    """The days behind one cell: x on day d against y on day d+lag, as the chosen view sees them."""
    lag = _ml_corr_lag()
    view = request.args.get("view", "day_to_day")
    x, y = request.args.get("x", ""), request.args.get("y", "")
    if lag is None or view not in ML_CORR_VIEWS or not x or not y:
        return jsonify({"error": "x, y, lag (0 or 1) and view are required"}), 400
    try:
        conn = get_db()
        try:
            if not _ml_corr_tables_exist(conn):
                return jsonify({"points": [], "cell": None})
            run = _ml_corr_latest_run(conn)
            if run is None:
                return jsonify({"points": [], "cell": None})
            keys = {f.get("key") for f in run["notes"].get("features", [])}
            if x not in keys or y not in keys:
                return jsonify({"error": "unknown feature"}), 404
            if view == "day_to_day":
                vx, vy = "fx.value - fx.baseline", "fy.value - fy.baseline"
            else:
                vx, vy = "fx.value", "fy.value"
            rows = [r for r in conn.execute(f"""
                SELECT fx.date AS date, {vx} AS x, {vy} AS y, fx.country_code AS country
                FROM ml_daily_features fx
                JOIN ml_daily_features fy
                  ON fy.run_id = fx.run_id AND fy.feature = :y AND fy.date = date(fx.date, '+' || :lag || ' day')
                WHERE fx.run_id = :run AND fx.feature = :x
                ORDER BY fx.date
            """, {"run": run["id"], "x": x, "y": y, "lag": lag}) if r["x"] is not None and r["y"] is not None]
            cell = None
            for fx, fy in ((x, y), (y, x)) if lag == 0 else ((x, y),):
                c = conn.execute(
                    f"SELECT {', '.join(ML_CORR_CELL_COLUMNS)} FROM ml_feature_correlations "
                    "WHERE run_id = ? AND view = ? AND lag = ? AND feature_x = ? AND feature_y = ?",
                    (run["id"], view, lag, fx, fy)).fetchone()
                if c:
                    cell = {k: _r4(c[k]) for k in ML_CORR_CELL_COLUMNS}
                    break
            return jsonify({"view": view, "lag": lag, "run_id": run["id"], "cell": cell,
                            "points": [{"date": r["date"], "x": _r4(r["x"]), "y": _r4(r["y"]),
                                        "country": r["country"]} for r in rows]})
        finally:
            conn.close()
    except Exception as e:
        return jsonify({"error": plain(e)}), 500


@app.route("/api/ml/correlations/history")
@login_required
def ml_correlation_history():
    """One same-day pair's Spearman rho across the kept runs (newest last), to show how it formed."""
    view = request.args.get("view", "day_to_day")
    x, y = request.args.get("x", ""), request.args.get("y", "")
    if view not in ML_CORR_VIEWS or not x or not y:
        return jsonify({"error": "x, y and view are required"}), 400
    try:
        conn = get_db()
        try:
            if not _ml_corr_tables_exist(conn):
                return jsonify({"history": []})
            rows = conn.execute("""
                SELECT r.started_at, c.n, c.spearman_rho, c.ci_low, c.ci_high, c.q_value, c.robust
                FROM ml_feature_correlations c JOIN ml_runs r ON r.id = c.run_id
                WHERE r.model = ? AND r.status = 'success' AND c.view = ? AND c.lag = 0
                  AND ((c.feature_x = ? AND c.feature_y = ?) OR (c.feature_x = ? AND c.feature_y = ?))
                ORDER BY r.started_at, r.id
            """, (ML_CORR_MODEL, view, x, y, y, x)).fetchall()
            return jsonify({"history": [{"run_at": r["started_at"], "n": r["n"], "rho": _r4(r["spearman_rho"]),
                                         "ci_low": _r4(r["ci_low"]), "ci_high": _r4(r["ci_high"]),
                                         "q": _r4(r["q_value"]), "robust": r["robust"]} for r in rows]})
        finally:
            conn.close()
    except Exception as e:
        return jsonify({"error": plain(e)}), 500


# ── Schedule / Prefect ────────────────────────────────────────────────────────

try:
    from croniter import croniter as _croniter
    _HAS_CRONITER = True
except ImportError:
    _HAS_CRONITER = False

_ORDINALS = {
    1:'1st', 2:'2nd', 3:'3rd', 4:'4th', 5:'5th', 6:'6th', 7:'7th', 8:'8th',
    9:'9th', 10:'10th', 11:'11th', 12:'12th', 13:'13th', 14:'14th', 15:'15th',
    16:'16th', 17:'17th', 18:'18th', 19:'19th', 20:'20th', 21:'21st', 22:'22nd',
    23:'23rd', 24:'24th', 25:'25th', 26:'26th', 27:'27th', 28:'28th',
    29:'29th', 30:'30th', 31:'31st',
}
_DOW_NAMES = {0:'Sunday', 1:'Monday', 2:'Tuesday', 3:'Wednesday',
              4:'Thursday', 5:'Friday', 6:'Saturday'}


def _humanize_cron(expr: str) -> str:
    """Convert a 5-field cron expression to a human-readable string."""
    try:
        parts = expr.strip().split()
        if len(parts) != 5:
            return expr
        minute, hour, dom, month, dow = parts

        # Every N minutes: "*/5 * * * *"
        if minute.startswith('*/') and hour == '*' and dom == '*' and month == '*' and dow == '*':
            n = minute.split('/')[1]
            if n.isdigit():
                return f"Every {n} minutes"
            return expr

        # Every N hours: "0 */4 * * *"
        if '/' in hour and dom == '*' and month == '*' and dow == '*':
            n = hour.split('/')[1]
            if n.isdigit() and minute.isdigit():
                return f"Every {n} hours"
            return expr

        # Hourly: "0 * * * *" or "30 * * * *"
        if hour == '*' and dom == '*' and month == '*' and dow == '*' and minute.isdigit():
            m = int(minute)
            return "Every hour" if m == 0 else f"Every hour at :{m:02d}"

        if not (minute.isdigit() and hour.isdigit()):
            return expr
        time_str = f"{int(hour):02d}:{int(minute):02d}"

        # Every N days: "15 3 */2 * *"
        if dom.startswith('*/') and month == '*' and dow == '*':
            n = dom.split('/')[1]
            if n.isdigit():
                return f"Every {n} days at {time_str}"
            return expr

        # Daily: "0 2 * * *"
        if dom == '*' and month == '*' and dow == '*':
            return f"Daily at {time_str}"

        # Specific weekday: "0 1 * * 0"
        if dom == '*' and month == '*' and dow != '*' and dow.isdigit():
            name = _DOW_NAMES.get(int(dow), f'Weekday {dow}')
            return f"{name}s at {time_str}"

        # Day(s) of month: "0 3 2,16 * *" or "0 0 1 * *"
        if dom != '*' and month == '*' and dow == '*':
            days = [int(d) for d in dom.split(',') if d.isdigit()]
            if not days:
                return expr
            day_strs = [_ORDINALS.get(d, f'{d}th') for d in days]
            if len(day_strs) == 1:
                return f"{day_strs[0]} of month at {time_str}"
            if len(day_strs) == 2:
                return f"{day_strs[0]} & {day_strs[1]} at {time_str}"
            return ', '.join(day_strs[:-1]) + f' & {day_strs[-1]} at {time_str}'

        return expr
    except Exception:
        return expr


def _cron_is_daily(expr: str) -> bool:
    """True for crons that fire exactly once per day (e.g. '0 2 * * *')."""
    try:
        parts = expr.strip().split()
        _, hour, dom, month, dow = parts
        return hour.isdigit() and dom == '*' and month == '*' and dow == '*'
    except Exception:
        return False


def _cron_next_run(expr: str, tz_name: str) -> float | None:
    """Return the next scheduled run as a Unix timestamp, or None."""
    if not _HAS_CRONITER:
        return None
    try:
        tz  = ZoneInfo(tz_name)
        now = datetime.now(tz)
        it  = _croniter(expr, now)
        return it.get_next(datetime).timestamp()
    except Exception:
        return None


def _fmt_duration(secs: float) -> str:
    s = int(secs)
    h, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    if h:
        return f"{h}h {m}m {sec}s"
    if m:
        return f"{m}m {sec}s"
    return f"{sec}s"




def _format_prefect_run(run: dict, tz_name: str) -> dict:
    """Format a Prefect flow run for the dashboard. Times in the flow's scheduled timezone."""
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz = ZoneInfo("UTC")

    def fmt_dt(iso_str):
        if not iso_str:
            return None
        try:
            dt = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
            return dt.astimezone(tz).strftime("%Y-%m-%d %H:%M:%S")
        except Exception:
            return iso_str

    state      = run.get("state") or {}
    total_secs = run.get("total_run_time")
    start_iso  = run.get("start_time")
    return {
        "flow_run_id":    run.get("id"),
        "state_type":     state.get("type"),
        "state_name":     state.get("name"),
        "start_time":     fmt_dt(start_iso),
        "start_time_iso": start_iso,
        "duration_human": _fmt_duration(total_secs) if total_secs else None,
    }


@app.route("/api/crons")
@login_required
def crons_api():
    """Log digest and API usage — used by the React Schedule page."""
    jobs = []
    api_usage = {}
    try:
        conn = get_db()
        if table_exists(conn, "log_digest"):
            rows = conn.execute("SELECT * FROM log_digest ORDER BY rowid DESC LIMIT 500").fetchall()
            jobs = [dict(r) for r in rows]
        if table_exists(conn, "api_usage"):
            for service in ["exchangerate.host", "open-meteo"]:
                row = conn.execute(
                    "SELECT * FROM api_usage WHERE service = ? ORDER BY month DESC LIMIT 1",
                    (service,)
                ).fetchone()
                if row:
                    api_usage[service] = dict(row)
        conn.close()
    except Exception as e:
        return jsonify({"error": plain(e)}), 500
    return jsonify({"jobs": jobs, "api_usage": api_usage})


# Schedule page cache. Prefect's list calls take 1 to 4 s on the Pi (SQLite), so the combined
# result is kept for a short time. A manual trigger clears it so the new run shows at once.
_PREFECT_CACHE_TTL = 30
_PREFECT_STALE_MAX = 600
_prefect_cache: dict = {"at": 0.0, "data": None}


def _prefect_last_runs(dep_ids: list) -> tuple[dict, dict]:
    """Most recent auto-scheduled and manual run per deployment.

    One small query per deployment, run in parallel. A single global "newest 200 runs"
    window is wrong here: the three flows that run every 5 to 15 minutes fill it, so
    monthly and weekly deployments never appeared in it.
    auto_scheduled=True is a run created by the Prefect scheduler; False is a manual trigger.
    """
    from concurrent.futures import ThreadPoolExecutor

    def one(dep_id):
        resp = requests.post(
            f"{PREFECT_API_URL}/flow_runs/filter",
            auth=PREFECT_AUTH,
            json={
                "limit": 10,
                "sort": "START_TIME_DESC",
                "flow_runs": {
                    "deployment_id": {"any_": [dep_id]},
                    # Exclude pre-created cron runs (null start_time) so they
                    # don't shadow PENDING/RUNNING/COMPLETED runs as last_run.
                    "state": {"type": {"not_any_": ["SCHEDULED"]}},
                },
            },
            timeout=10,
        )
        resp.raise_for_status()
        return dep_id, resp.json()

    last_auto: dict = {}
    last_manual: dict = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        for dep_id, runs in pool.map(one, dep_ids):
            for run in runs:
                if run.get("auto_scheduled", False):
                    last_auto.setdefault(dep_id, run)
                else:
                    last_manual.setdefault(dep_id, run)
    return last_auto, last_manual


def _build_prefect_deployments() -> list:
    """Query Prefect for every deployment and its last runs (slow: the list alone takes about 1.3 s)."""
    deps_resp = requests.post(
        f"{PREFECT_API_URL}/deployments/filter",
        auth=PREFECT_AUTH,
        json={"limit": 200, "offset": 0},
        timeout=10,
    )
    deps_resp.raise_for_status()
    deployments = deps_resp.json()

    if not deployments:
        return []

    last_auto_by_dep, last_manual_by_dep = _prefect_last_runs([d["id"] for d in deployments])

    result = []
    for dep in sorted(deployments, key=lambda d: (d.get("name") or "").lower()):
        # Prefect 3.x uses a `schedules` list; fall back to legacy `schedule` dict
        schedules    = dep.get("schedules") or []
        active_sched = next((s for s in schedules if s.get("active")), None)
        sched_inner  = (active_sched or {}).get("schedule") or dep.get("schedule") or {}
        cron_expr    = sched_inner.get("cron")
        tz_name      = sched_inner.get("timezone", "UTC") if cron_expr else "UTC"

        schedule_data = {
            "cron":           cron_expr,
            "label":          _humanize_cron(cron_expr) if cron_expr else None,
            "timezone":       tz_name,
            "is_daily":       _cron_is_daily(cron_expr) if cron_expr else False,
            "next_run_epoch": _cron_next_run(cron_expr, tz_name) if cron_expr else None,
        } if cron_expr else None

        auto_run   = last_auto_by_dep.get(dep["id"])
        manual_run = last_manual_by_dep.get(dep["id"])

        result.append({
            "id":             dep["id"],
            "name":           dep.get("name") or "",
            "flow_name":      dep.get("flow_name") or "",
            "description":    dep.get("description") or "",
            "paused":         dep.get("paused", False) or dep.get("status") == "PAUSED",
            "schedule":       schedule_data,
            "last_auto_run":  _format_prefect_run(auto_run,   tz_name) if auto_run   else None,
            "last_manual_run":_format_prefect_run(manual_run, tz_name) if manual_run else None,
        })
    return result


_prefect_refreshing = threading.Lock()


def _spawn(target) -> None:
    threading.Thread(target=target, daemon=True).start()


def _refresh_prefect_cache() -> None:
    """Rebuild the cache in the background; one refresh at a time, failures leave the old data in place."""
    if not _prefect_refreshing.acquire(blocking=False):
        return
    try:
        _prefect_cache["data"], _prefect_cache["at"] = _build_prefect_deployments(), time.time()
    except Exception:
        pass
    finally:
        _prefect_refreshing.release()


def _prefect_deployment_list():
    """The deployments, from the cache when it is fresh enough; raises when Prefect cannot be asked."""
    data, age = _prefect_cache["data"], time.time() - _prefect_cache["at"]
    if data is not None and age < _PREFECT_CACHE_TTL:
        return data
    if data is not None and age < _PREFECT_STALE_MAX:
        _spawn(_refresh_prefect_cache)
        return data
    result = _build_prefect_deployments()
    _prefect_cache["data"], _prefect_cache["at"] = result, time.time()
    return result


@app.route("/api/prefect/deployments")
@login_required
def prefect_deployments():
    """Proxy Prefect deployment list with last-run status for the Schedule page.

    Served from a cache: fresh for 30 s, and for up to 10 minutes after that it is returned at once while a
    background refresh runs, so the page is not held up by Prefect's 1 to 3 s list call. Only a cold start
    (or data older than 10 minutes) waits for Prefect."""
    try:
        return jsonify(_prefect_deployment_list())
    except requests.HTTPError as e:
        return jsonify({"error": f"Prefect API error {e.response.status_code}"}), 502
    except requests.RequestException as e:
        return jsonify({"error": f"Prefect: {plain(e)}"}), 503
    except Exception as e:
        return jsonify({"error": plain(e)}), 500


@app.route("/api/prefect/run/<deployment_id>", methods=["POST"])
@login_required
def prefect_trigger_run(deployment_id):
    """Trigger an ad-hoc Prefect deployment run."""
    try:
        resp = requests.post(
            f"{PREFECT_API_URL}/deployments/{deployment_id}/create_flow_run",
            auth=PREFECT_AUTH,
            json={},
            timeout=10,
        )
        resp.raise_for_status()
        data = resp.json()
        _prefect_cache["data"] = None   # the Schedule page must show the new run on its next load
        return jsonify({"ok": True, "flow_run_id": data.get("id"), "name": data.get("name")})
    except requests.HTTPError as e:
        return jsonify({"error": f"Prefect returned {e.response.status_code}"}), 502
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


def _read_flow_result(flow_run_id: str):
    """Return the result dict for a flow run from flow_results.json, or None."""
    try:
        with open(FLOW_RESULTS_PATH) as f:
            data = json.load(f)
        for entry in data.values():
            if entry.get("flow_run_id") == flow_run_id:
                return entry.get("result")
    except (FileNotFoundError, json.JSONDecodeError, Exception):
        pass
    return None


@app.route("/api/prefect/flow-run/<flow_run_id>")
@login_required
def prefect_flow_run_status(flow_run_id):
    """Fetch a single Prefect flow run — used for polling and the result modal."""
    try:
        return jsonify(_job_run(flow_run_id))
    except requests.HTTPError as e:
        return jsonify({"error": f"Prefect error {e.response.status_code}"}), 502
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


def _job_run(flow_run_id):
    """One flow run for the run dialog and for polling; raises when Prefect cannot be asked."""
    resp = requests.get(
        f"{PREFECT_API_URL}/flow_runs/{flow_run_id}",
        auth=PREFECT_AUTH,
        timeout=10,
    )
    resp.raise_for_status()
    run   = resp.json()
    state = run.get("state") or {}

    return {
        "id":             run.get("id"),
        "name":           run.get("name"),
        "state":          state,
        "result":         _read_flow_result(flow_run_id),
        "start_time":     run.get("start_time"),
        "end_time":       run.get("end_time"),
        "total_run_time": run.get("total_run_time"),
        "auto_scheduled": run.get("auto_scheduled", False),
        "prefect_ui_url": f"{PREFECT_UI_URL}/runs/flow-run/{flow_run_id}" if PREFECT_UI_URL else None,
    }


# ── Logs ──────────────────────────────────────────────────────────────────────



@app.route("/api/logs/config")
@login_required
def logs_config():
    """Provides container names and defaults for the React Logs page."""
    return jsonify({
        "container":        DOCKER_CONTAINER,
        "trevor_container": TREVOR_CONTAINER,
        "default_lines":    200,
    })


@app.route("/api/watchdog/logs")
@login_required
def watchdog_logs():
    lines = request.args.get("lines", 200)
    if not WATCHDOG_IP:
        return jsonify({"error": "Watchdog host not configured", "lines": []})
    try:
        resp = requests.get(
            f"http://{WATCHDOG_IP}:9001/logs/watchdog",
            params={"lines": lines},
            headers={"Authorization": f"Bearer {WATCHDOG_READ_TOKEN}"} if WATCHDOG_READ_TOKEN else {},
            timeout=5,
        )
        if not resp.ok:
            return jsonify({"error": f"Watchdog refused the request ({resp.status_code})", "lines": []})
        return jsonify(resp.json())
    except Exception:
        return jsonify({"error": "Watchdog unavailable", "lines": []})


@app.route("/api/watchdog/status")
@login_required
def watchdog_status():
    if not WATCHDOG_IP:
        return jsonify({"error": "not configured", "checks": {}})
    try:
        resp = requests.get(
            f"http://{WATCHDOG_IP}:9001/status",
            timeout=5,
        )
        return jsonify(resp.json())
    except Exception:
        return jsonify({"error": "Watchdog unavailable", "checks": {}})


@app.route("/api/openai/budget", methods=["POST"])
@login_required
def openai_budget_update():
    """Relay a balance entered on the Overview card; TravelNet validates and stores it."""
    return _compute_relay("POST", "/metadata/openai-budget", json=request.get_json(silent=True) or {})


@app.route("/api/openai/budget")
@login_required
def openai_budget():
    """Estimated remaining OpenAI credit. TravelNet holds the Admin key and does the work (and the low-credit push);
    this only relays its answer, so the Dashboard never sees a secret for it."""
    try:
        resp = requests.get(f"{FASTAPI_URL}/metadata/openai-budget", headers=fastapi_headers(), timeout=20)
        if resp.status_code != 200:
            return jsonify({"configured": True, "error": f"HTTP {resp.status_code}"})
        return jsonify(resp.json())
    except Exception:
        return jsonify({"configured": True, "error": "TravelNet unavailable"})


# ── Compute PC (power guard) ──────────────────────────────────────────────────
# TravelNet owns the PC's power policy (compute/power.py): wakes, leases, shutdown requests and the power guard's
# heartbeats. Writes are relayed to TravelNet; the guard's last report is read from compute_power (read-only).
COMPUTE_HEARTBEAT_FIELDS = ("guard_version", "mode", "boot_time", "situation", "reason", "deadline", "humans",
                            "wsl_up", "action", "lease_source")


def _compute_relay(method, path, **kwargs):
    try:
        resp = requests.request(method, f"{FASTAPI_URL}{path}", headers=fastapi_headers(), timeout=15, **kwargs)
    except Exception:
        return jsonify({"error": "TravelNet unavailable"}), 502
    try:
        body = resp.json()
    except ValueError:
        body = {"error": f"HTTP {resp.status_code}"}
    return jsonify(body), resp.status_code


# ── Trip timezones (for showing times in trip time) ──────────────────────────
@app.route("/api/timezones")
@login_required
def timezones():
    """TravelNet's timezone transitions, oldest first: the browser shows each time in the zone in force then.

    Read-only and small (one row per timezone change over the whole trip). `current` is the newest zone."""
    try:
        conn = get_db()
        try:
            if not table_exists(conn, "transition_timezone"):
                return jsonify({"transitions": [], "current": None})
            rows = conn.execute(
                "SELECT transitioned_at, to_tz FROM transition_timezone "
                "WHERE transitioned_at IS NOT NULL AND to_tz IS NOT NULL ORDER BY transitioned_at, id").fetchall()
        finally:
            conn.close()
    except Exception as e:
        return jsonify({"error": plain(e)}), 500
    transitions = [{"from": r["transitioned_at"], "tz": r["to_tz"]} for r in rows]
    return jsonify({"transitions": transitions, "current": transitions[-1]["tz"] if transitions else None})


@app.route("/api/compute/state")
@login_required
def compute_state():
    """The PC's power state: TravelNet's lease view and SSH reachability, and the power guard's last report."""
    return jsonify(_compute_state())


def _compute_state():
    out = {"lease": None, "ssh_reachable": None, "ssh_polling": None, "ssh_changed_at": None, "probe": None,
           "heartbeat": None, "error": None}
    try:
        r = requests.get(f"{FASTAPI_URL}/compute/lease", headers=fastapi_headers(), timeout=10)
        if r.status_code == 200:
            out["lease"] = r.json()
        else:
            out["error"] = f"HTTP {r.status_code}"
        s = requests.get(f"{FASTAPI_URL}/compute/pc-status", headers=fastapi_headers(), timeout=10)
        if s.status_code == 200:
            st = s.json()
            out["ssh_reachable"] = bool(st.get("active"))
            out["ssh_polling"] = st.get("polling")
            out["ssh_changed_at"] = st.get("changed_at")
            out["probe"] = st.get("probe")   # TravelNet's live look at the PC's SSH ports (newer TravelNet only)
    except Exception:
        out["error"] = "TravelNet unavailable"
    try:
        conn = get_db()
        try:
            if conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='compute_power'").fetchone():
                row = conn.execute(
                    "SELECT last_heartbeat_at, last_heartbeat_json FROM compute_power "
                    "WHERE last_heartbeat_at IS NOT NULL ORDER BY id DESC LIMIT 1").fetchone()
                if row:
                    try:
                        hb = json.loads(row["last_heartbeat_json"] or "{}")
                    except ValueError:
                        hb = {}
                    out["heartbeat"] = {"at": row["last_heartbeat_at"],
                                        **{k: hb.get(k) for k in COMPUTE_HEARTBEAT_FIELDS}}
        finally:
            conn.close()
    except Exception:
        pass
    return out


@app.route("/api/compute/logs")
@login_required
def compute_logs():
    """The PC's logs as TravelNet collected them on the Pi. Never touches or wakes the PC."""
    try:
        after = max(0, int(request.args.get("after", 0)))
        limit = max(1, min(int(request.args.get("limit", 1000)), 2000))
    except ValueError:
        return jsonify({"error": "after and limit must be numbers"}), 400
    return _compute_relay("GET", "/compute/logs", params={"after": after, "limit": limit})


@app.route("/api/compute/wake", methods=["POST"])
@login_required
def compute_wake():
    return _compute_relay("POST", "/compute/wake", params={"source": "dashboard"})


@app.route("/api/compute/lease", methods=["POST"])
@login_required
def compute_lease_set():
    body = request.get_json(silent=True) or {}
    try:
        hours = float(body.get("hours"))
    except (TypeError, ValueError):
        return jsonify({"error": "hours must be a number"}), 400
    if not 0 < hours <= 168:
        return jsonify({"error": "hours must be more than 0 and at most 168"}), 400
    reason = str(body.get("reason") or "")[:200]
    return _compute_relay("POST", "/compute/lease", json={"hours": hours, "reason": reason})


@app.route("/api/compute/lease", methods=["DELETE"])
@login_required
def compute_lease_end():
    return _compute_relay("DELETE", "/compute/lease")


@app.route("/api/compute/shutdown", methods=["POST"])
@login_required
def compute_shutdown():
    return _compute_relay("POST", "/compute/shutdown", params={"source": "dashboard"})


@app.route("/logs/stream")
@login_required
def logs_stream():
    """SSE endpoint: streams docker logs tail then follows."""
    try:
        lines = max(1, min(int(request.args.get("lines", 200)), 5000))
    except ValueError:
        lines = 200
    # Validate container against allowlist to prevent arbitrary command injection
    requested = request.args.get("container", DOCKER_CONTAINER)
    if requested not in {DOCKER_CONTAINER, TREVOR_CONTAINER}:
        requested = DOCKER_CONTAINER
    container = requested

    def generate():
        cmd = ["docker", "logs", "--tail", str(lines), "--follow", container]
        proc = None
        try:
            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
            )
            for line in proc.stdout:
                line = line.rstrip()
                # Strip Docker timestamp prefix (e.g. "2026-03-21T13:42:06.991790564Z ")
                if 'T' in line and line[10] == 'T' and 'Z' in line[:35]:
                    line = line[line.index('Z') + 2:]
                # Strip ANSI colour codes
                line = ANSI_ESCAPE.sub('', line)
                yield f"data: {line}\n\n"
            proc.wait()
        except Exception as e:
            yield f"data: [ERROR] {plain(e)}\n\n"
        finally:
            # Runs on client disconnect (GeneratorExit) too: stop `docker logs --follow`
            # so closed tabs don't leave orphaned processes.
            if proc is not None and proc.poll() is None:
                proc.kill()
                proc.wait()

    return Response(
        stream_with_context(generate()),
        mimetype="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ── Upload ────────────────────────────────────────────────────────────────────



# /upload/revolut and /upload/wise were removed when the Upload page was
# refactored into the Tools page. These endpoints are now handled by the
# iOS share sheet, so the manual upload UI and its backing routes are gone.


@app.route("/api/upload/flight", methods=["POST"])
@login_required
def upload_flight():
    data = request.get_json(silent=True) or {}
    try:
        resp = requests.post(
            f"{FASTAPI_URL}/upload/flight",
            json=data,
            headers=fastapi_headers(),
            timeout=15,
        )
        if resp.ok:
            return jsonify({"ok": True, "result": resp.json()})
        return jsonify({"error": upstream_message(resp)}), 502
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/upload/cost_of_living", methods=["POST"])
@login_required
def upload_cost_of_living():
    data = request.get_json(silent=True) or {}
    try:
        resp = requests.post(
            f"{FASTAPI_URL}/upload/cost-of-living",
            json=data,
            headers=fastapi_headers(),
            timeout=15,
        )
        if resp.ok:
            return jsonify({"ok": True, "result": resp.json()})
        if resp.status_code == 422:
            try:
                detail = resp.json().get("detail", [])
                msgs = "; ".join(d.get("msg", "") for d in detail if isinstance(d, dict))
                return jsonify({"error": msgs or "Validation error"}), 422
            except Exception:
                pass
        return jsonify({"error": upstream_message(resp)}), 502
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


# ── Places ────────────────────────────────────────────────────────────────────


@app.route("/api/places")
@login_required
def places_list():
    try:
        resp = requests.get(
            f"{FASTAPI_URL}/upload/places/list",
            headers=fastapi_headers(),
            timeout=10,
        )
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/places/add-current", methods=["POST"])
@login_required
def places_add_current():
    data = request.get_json(silent=True) or {}
    try:
        resp = requests.post(
            f"{FASTAPI_URL}/upload/places/add-current",
            headers=fastapi_headers(),
            json=data,
            timeout=15,
        )
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/places/sub-place-types")
@login_required
def sub_place_types():
    try:
        resp = requests.get(
            f"{FASTAPI_URL}/upload/places/sub-place-types",
            headers=fastapi_headers(),
            timeout=10,
        )
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/places/<int:place_id>/stops")
@login_required
def place_stops(place_id):
    try:
        resp = requests.get(
            f"{FASTAPI_URL}/upload/places/{place_id}/stops",
            headers=fastapi_headers(),
            timeout=60,   # a busy place takes several seconds the first time
        )
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/places/<int:place_id>/sub-places", methods=["GET", "POST"])
@login_required
def place_sub_places(place_id):
    try:
        if request.method == "POST":
            resp = requests.post(
                f"{FASTAPI_URL}/upload/places/{place_id}/sub-places",
                headers=fastapi_headers(),
                json=request.get_json(silent=True) or {},
                timeout=10,
            )
        else:
            resp = requests.get(
                f"{FASTAPI_URL}/upload/places/{place_id}/sub-places",
                headers=fastapi_headers(),
                timeout=10,
            )
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/places/sub-places/<int:sub_place_id>", methods=["PATCH", "DELETE"])
@login_required
def sub_place_item(sub_place_id):
    try:
        url = f"{FASTAPI_URL}/upload/places/sub-places/{sub_place_id}"
        if request.method == "PATCH":
            resp = requests.patch(url, headers=fastapi_headers(),
                                  json=request.get_json(silent=True) or {}, timeout=10)
        else:
            resp = requests.delete(url, headers=fastapi_headers(), timeout=10)
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/places/<int:place_id>", methods=["DELETE"])
@login_required
def places_delete(place_id):
    data = request.get_json(silent=True) or {}
    try:
        resp = requests.delete(
            f"{FASTAPI_URL}/upload/places/{place_id}",
            headers=fastapi_headers(),
            json=data,
            timeout=10,
        )
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/places/<int:place_id>/restore", methods=["POST"])
@login_required
def places_restore(place_id):
    try:
        resp = requests.post(
            f"{FASTAPI_URL}/upload/places/{place_id}/restore",
            headers=fastapi_headers(),
            timeout=10,
        )
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/places/<int:place_id>", methods=["PATCH"])
@login_required
def places_update(place_id):
    data = request.get_json(silent=True) or {}
    try:
        resp = requests.patch(
            f"{FASTAPI_URL}/upload/places/{place_id}",
            headers=fastapi_headers(),
            json=data,
            timeout=10,
        )
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/places/<int:place_id>/geocode", methods=["POST"])
@login_required
def places_geocode(place_id):
    try:
        resp = requests.post(
            f"{FASTAPI_URL}/upload/places/{place_id}/geocode",
            headers=fastapi_headers(),
            timeout=30,
        )
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


def _proxy(method: str, path: str, timeout: int = 10, json_body=None):
    """Relay one call to the ingest API's places routes and pass its answer through unchanged."""
    try:
        resp = requests.request(method, f"{FASTAPI_URL}{path}", headers=fastapi_headers(), json=json_body, timeout=timeout)
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/places/add-at", methods=["POST"])
@login_required
def places_add_at():
    """Add a place at a point picked on a map (no visit is opened)."""
    return _proxy("POST", "/upload/places/add-at", 15, request.get_json(silent=True) or {})


@app.route("/api/places/merge", methods=["POST"])
@login_required
def places_merge():
    """Merge places into a larger one; {"dry_run": true} returns the counts only."""
    return _proxy("POST", "/upload/places/merge", 30, request.get_json(silent=True) or {})


@app.route("/api/places/visits/<int:visit_id>/sub-places", methods=["GET", "POST"])
@login_required
def place_visit_sub_places(visit_id):
    """Which sub-places a visit touched (GET), or attribute one by hand (POST)."""
    if request.method == "POST":
        return _proxy("POST", f"/upload/places/visits/{visit_id}/sub-places", 10, request.get_json(silent=True) or {})
    return _proxy("GET", f"/upload/places/visits/{visit_id}/sub-places")


@app.route("/api/places/visits/<int:visit_id>/sub-places/<int:row_id>", methods=["DELETE"])
@login_required
def place_visit_sub_place_remove(visit_id, row_id):
    return _proxy("DELETE", f"/upload/places/visits/{visit_id}/sub-places/{row_id}")


@app.route("/api/places/<int:place_id>/visits")
@login_required
def places_visits(place_id):
    try:
        resp = requests.get(
            f"{FASTAPI_URL}/upload/places/{place_id}/visits",
            headers=fastapi_headers(),
            timeout=10,
        )
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/places/visits/<int:visit_id>", methods=["PATCH"])
@login_required
def places_visits_update(visit_id):
    data = request.get_json(silent=True) or {}
    try:
        resp = requests.patch(
            f"{FASTAPI_URL}/upload/places/visits/{visit_id}",
            headers=fastapi_headers(),
            json=data,
            timeout=10,
        )
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


# ── API health proxy ──────────────────────────────────────────────────────────

@app.route("/api/fastapi-health")
@login_required
def fastapi_health():
    try:
        resp = requests.get(f"{FASTAPI_URL}/health", headers=fastapi_headers(), timeout=5)
        try:
            body = resp.json()
        except ValueError:
            body = None
        # Previously any response that parsed as JSON counted as "ok", including a 404.
        if not resp.ok:
            return jsonify({"status": "error", "code": resp.status_code, "body": body}), 503
        return jsonify({"status": "ok", "code": resp.status_code, "body": body})
    except Exception as e:
        return jsonify({"status": "error", "detail": plain(e)}), 503


# ── Location map ──────────────────────────────────────────────────────────────


@app.route("/api/location-points")
@login_required
def location_points():
    """Return location points from location_unified view for a given time window.

    Query params:
      end_date: YYYY-MM-DD (defaults to today UTC)
      hours:    window size — one of 6, 24, 48, 168 (default: 24)
      raw:      1 returns only every point as [lon, lat] pairs (the "All GPS points" layer)
    """
    hours_str = request.args.get("hours", "24")
    try:
        hours = int(hours_str)
    except ValueError:
        return jsonify({"error": "hours must be an integer"}), 400
    if hours not in (6, 24, 48, 168):
        return jsonify({"error": "hours must be one of: 6, 24, 48, 168"}), 400

    end_date_str = request.args.get("end_date")
    try:
        now = datetime.now(timezone.utc)
        if end_date_str:
            end_of_day = datetime.strptime(end_date_str, "%Y-%m-%d").replace(
                hour=23, minute=59, second=59, tzinfo=timezone.utc
            )
        else:
            end_of_day = now.replace(hour=23, minute=59, second=59)
    except ValueError:
        return jsonify({"error": f"Invalid date format: {end_date_str}, use YYYY-MM-DD"}), 400

    window_end   = min(end_of_day, now)
    window_start = window_end - timedelta(hours=hours)

    try:
        conn = get_db()
        if not conn.execute(
            "SELECT name FROM sqlite_master WHERE type='view' AND name='location_unified'"
        ).fetchone():
            conn.close()
            return jsonify({"error": "location_unified view not found"}), 500

        ts_start = window_start.strftime("%Y-%m-%dT%H:%M:%SZ")
        ts_end   = window_end.strftime("%Y-%m-%dT%H:%M:%SZ")
        if request.args.get("raw") == "1":
            rows = conn.execute(location_track.LOCATION_POINTS_SQL, (ts_start, ts_end, ts_start, ts_end)).fetchall()
            conn.close()
            return jsonify({"raw": [[round(r["longitude"], 5), round(r["latitude"], 5)] for r in rows]})

        track = location_track.build_track(conn, table_exists, window_start, window_end)
        conn.close()
    except Exception as e:
        return jsonify({"error": plain(e)}), 500

    return jsonify({
        **track,
        "window_hours":     hours,
        "window_start":     window_start.isoformat(),
        "window_end":       window_end.isoformat(),
    })


@app.route("/api/location/journeys")
@login_required
def location_journeys():
    """The travel log: one local day's journeys, from TravelNet (which holds the rule for local days)."""
    return _location_upload_proxy("GET", "/journeys", params=request.args)


@app.route("/api/location/journeys/label", methods=["POST"])
@login_required
def location_journey_label():
    """Say how a journey was travelled. TravelNet answers its review card, so it can be undone."""
    body = request.get_json(silent=True) or {}
    keys = ("start_ts", "end_ts", "mode", "modes")
    return _location_upload_proxy("POST", "/journeys/label", json_body={k: body[k] for k in keys if k in body})


def _location_upload_proxy(method, path, params=None, json_body=None):
    try:
        resp = requests.request(method, f"{FASTAPI_URL}/upload/location{path}", headers=fastapi_headers(),
                                params=params, json=json_body, timeout=30)
        return (resp.content, resp.status_code, {"Content-Type": resp.headers.get("Content-Type", "application/json")})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/location/known-places")
@login_required
def location_known_places():
    """Return all known places with visit stats and geocoded display name."""
    try:
        conn = get_db()
        if not table_exists(conn, "known_places"):
            conn.close()
            return jsonify({"places": []})

        rows = conn.execute("""
            SELECT
                kp.id,
                kp.label,
                kp.latitude,
                kp.longitude,
                kp.visit_count,
                kp.last_visited,
                {radius},
                p.display_name,
                p.timezone
            FROM known_places kp
            LEFT JOIN places p ON kp.place_id = p.id
            WHERE kp.deleted_at IS NULL
            ORDER BY kp.visit_count DESC
        """.format(radius="kp.radius_m" if _has_column(conn, "known_places", "radius_m") else "NULL AS radius_m")).fetchall()
        conn.close()
    except Exception as e:
        return jsonify({"error": plain(e)}), 500

    return jsonify({"places": [{**dict(r), "effective_radius_m": r["radius_m"] or location_track.DEFAULT_PLACE_RADIUS_M} for r in rows]})


@app.route("/api/config/map-key")
@login_required
def map_key():
    """Return the MapTiler API key for client-side map tile requests."""
    return jsonify({"key": MAPTILER_API_KEY})


# ── Config ────────────────────────────────────────────────────────────────────



@app.route("/api/config", methods=["GET"])
@login_required
def config_get():
    try:
        resp = requests.get(
            f"{FASTAPI_URL}/metadata/config",
            headers=fastapi_headers(),
            timeout=5,
        )
        if resp.ok:
            return jsonify(resp.json())
        return jsonify({"error": f"FastAPI returned {resp.status_code}"}), 502
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/config", methods=["POST"])
@login_required
def config_post():
    data = request.get_json()
    try:
        resp = requests.post(
            f"{FASTAPI_URL}/metadata/config",
            headers=fastapi_headers(),
            json=data,
            timeout=5,
        )
        if resp.ok:
            return jsonify(resp.json())
        return jsonify({"error": upstream_message(resp)}), resp.status_code
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/config/<key>", methods=["DELETE"])
@login_required
def config_delete(key):
    try:
        resp = requests.delete(
            f"{FASTAPI_URL}/metadata/config/{key}",
            headers=fastapi_headers(),
            timeout=5,
        )
        if resp.ok:
            return jsonify(resp.json())
        return jsonify({"error": upstream_message(resp)}), resp.status_code
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


# ── Travel YAML ───────────────────────────────────────────────────────────────

_TRAVEL_YML_REQUIRED_KEYS = ("meta", "legs", "map_route", "links")


@app.route("/api/travel-yml", methods=["GET"])
@login_required
def travel_yml_get():
    if not os.path.isfile(TRAVEL_YML_PATH):
        return jsonify({"error": f"File not found: {TRAVEL_YML_PATH}"}), 404
    try:
        with open(TRAVEL_YML_PATH, "r", encoding="utf-8") as f:
            content = f.read()
        mtime = os.path.getmtime(TRAVEL_YML_PATH)
        last_modified = datetime.fromtimestamp(mtime, tz=timezone.utc).isoformat()
        return jsonify({"content": content, "last_modified": last_modified})
    except Exception as e:
        return jsonify({"error": plain(e)}), 500


@app.route("/api/travel-yml", methods=["POST"])
@login_required
def travel_yml_post():
    data = request.get_json(silent=True) or {}
    content = data.get("content", "")

    try:
        parsed = yaml.safe_load(content)
    except yaml.YAMLError as e:
        return jsonify({"error": f"Invalid YAML: {e}"}), 400

    if not isinstance(parsed, dict):
        return jsonify({"error": "YAML must be a mapping at the top level"}), 400

    for key in _TRAVEL_YML_REQUIRED_KEYS:
        if key not in parsed:
            return jsonify({"error": f"Missing required key: {key}"}), 400

    # The period (TravelNet's periods table) owns the trip start. meta.trip_start stays in the file as a published
    # mirror for the web build's countdown, so it is optional here, but a value that is present must still be a date.
    meta = parsed.get("meta") or {}
    trip_start = meta.get("trip_start")
    for key in ("trip_start", "trip_end"):   # trip_end is null while the trip is open
        value = meta.get(key)
        if value:
            try:
                datetime.strptime(str(value), "%Y-%m-%d")
            except ValueError:
                return jsonify({"error": f"meta.{key} must be YYYY-MM-DD, got: {value!r}"}), 400

    legs = parsed.get("legs") or []
    for i, leg in enumerate(legs):
        if not isinstance(leg, dict):
            return jsonify({"error": f"legs[{i}]: must be a mapping"}), 400
        for field in ("id", "name"):
            if not leg.get(field):
                return jsonify({"error": f"legs[{i}]: missing {field}"}), 400
        planned = leg.get("planned") or {}
        if not planned.get("arrival"):
            return jsonify({"error": f"legs[{i}]: missing planned.arrival"}), 400

    # Write directly to the bind-mounted file. os.replace() (rename) cannot be
    # used here because Docker file-level bind mounts pin the target inode —
    # the kernel rejects any rename onto it with EBUSY.
    try:
        with open(TRAVEL_YML_PATH, "w", encoding="utf-8") as f:
            f.write(content)
    except Exception as e:
        return jsonify({"error": f"Write failed: {plain(e)}"}), 500

    mtime = os.path.getmtime(TRAVEL_YML_PATH)
    last_modified = datetime.fromtimestamp(mtime, tz=timezone.utc).isoformat()
    return jsonify({"ok": True, "last_modified": last_modified})


@app.route("/api/restart", methods=["POST"])
@login_required
def restart_server():
    RESTARTABLE = {DOCKER_CONTAINER, TREVOR_CONTAINER, "travelnet-dashboard"}
    data = request.get_json(silent=True) or {}
    container = data.get("container", DOCKER_CONTAINER)
    if container not in RESTARTABLE:
        return jsonify({"error": f"Container '{container}' is not restartable"}), 400
    try:
        subprocess.Popen(["docker", "restart", container])
        return jsonify({"message": f"Restarting {container}…"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 500


# ── Status proxy ──────────────────────────────────────────────────────────────

@app.route("/api/status")
@login_required
def status_proxy():
    try:
        resp = requests.get(
            f"{FASTAPI_URL}/metadata/status",
            headers=fastapi_headers(),
            timeout=5,
        )
        if resp.ok:
            return jsonify(resp.json())
        return jsonify({"error": f"FastAPI returned {resp.status_code}"}), 502
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/system-status")
@login_required
def system_status_proxy():
    """The "System OK?" read for the sidebar badge: every source's last-seen against its cadence."""
    try:
        resp = requests.get(f"{FASTAPI_URL}/metadata/system-status", headers=fastapi_headers(), timeout=5)
        if resp.ok:
            return jsonify(resp.json())
        return jsonify({"error": f"FastAPI returned {resp.status_code}"}), 502
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


# ── Backups ───────────────────────────────────────────────────────────────────



@app.route("/api/backups")
@login_required
def backups_proxy():
    try:
        resp = requests.get(
            f"{FASTAPI_URL}/metadata/backups",
            headers=fastapi_headers(),
            timeout=20,  # rclone can be slow
        )
        if resp.ok:
            return jsonify(resp.json())
        return jsonify({"error": f"FastAPI returned {resp.status_code}"}), 502
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


# ── Restore ───────────────────────────────────────────────────────────────────

@app.route("/api/database/restore/list")
@login_required
def restore_list_proxy():
    try:
        resp = requests.get(
            f"{FASTAPI_URL}/database/restore/list",
            headers=fastapi_headers(),
            timeout=30,
        )
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/database/restore/stream")
@login_required
def restore_stream_proxy():
    """Restore DRY RUN stream (download, decrypt, verify, row counts). Never changes the database."""
    filename = request.args.get("filename", "")

    def generate():
        resp = None
        try:
            resp = requests.get(
                f"{FASTAPI_URL}/database/restore/stream",
                headers=fastapi_headers(),
                params={"filename": filename},
                stream=True,
                timeout=300,
            )
            for chunk in resp.iter_content(chunk_size=None):
                if chunk:
                    yield chunk
        except Exception as e:
            yield f"data: error|{plain(e)}\n\n".encode()
        finally:
            # Release the upstream connection if the browser disconnects mid-restore.
            if resp is not None:
                resp.close()

    return Response(
        stream_with_context(generate()),
        mimetype="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


def _admin_call(method, path, **kwargs):
    """Call a TravelNet admin route with the admin token. Returns (response, None) or (None, flask_error_response).

    A 401/403 from TravelNet is turned into a 502 here: passing it through would make the frontend redirect to /login.
    """
    if not ADMIN_TOKEN:
        return None, (jsonify({"error": "Restore is disabled: ADMIN_TOKEN is not set on the Dashboard"}), 503)
    try:
        resp = requests.request(
            method, f"{FASTAPI_URL}{path}",
            headers={"Authorization": f"Bearer {ADMIN_TOKEN}"},
            timeout=kwargs.pop("timeout", 30), **kwargs,
        )
    except Exception:
        app.logger.exception("Restore request to TravelNet failed")
        return None, (jsonify({"error": "Could not reach the ingest API"}), 503)
    if resp.status_code in (401, 403):
        resp.close()
        return None, (jsonify({"error": "TravelNet refused the admin token; check ADMIN_TOKEN on both sides"}), 502)
    return resp, None


@app.route("/api/database/restore/stage", methods=["POST"])
@login_required
def restore_stage_proxy():
    """Download, verify and STAGE a backup (nothing is replaced). Streams progress; POST because it changes state."""
    filename = request.args.get("filename", "")
    resp, err = _admin_call("POST", "/database/restore/stage", params={"filename": filename}, stream=True, timeout=300)
    if err:
        return err

    def generate():
        try:
            for chunk in resp.iter_content(chunk_size=None):
                if chunk:
                    yield chunk
        except Exception:
            app.logger.exception("Staging stream failed")
            yield b"data: error|The connection to the ingest API dropped\n\n"
        finally:
            resp.close()

    return Response(
        stream_with_context(generate()),
        status=resp.status_code,
        mimetype="text/event-stream" if resp.ok else "application/json",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.route("/api/database/restore/staged", methods=["GET", "DELETE"])
@login_required
def restore_staged_proxy():
    """GET: the staged backup compared with the live database. DELETE: discard it."""
    resp, err = _admin_call(request.method, "/database/restore/staged")
    if err:
        return err
    return (resp.content, resp.status_code, {"Content-Type": "application/json"})


@app.route("/api/database/restore/request", methods=["POST"])
@login_required
def restore_request_proxy():
    """Ask the Pi's restore helper to swap the staged backup in. The body must carry confirm == "RESTORE"."""
    body = request.get_json(silent=True) or {}
    if body.get("confirm") != "RESTORE":
        return jsonify({"error": "Type RESTORE to confirm"}), 400
    resp, err = _admin_call("POST", "/database/restore/request", json={"confirm": "RESTORE"})
    if err:
        return err
    return (resp.content, resp.status_code, {"Content-Type": "application/json"})


@app.route("/api/database/restore/status")
@login_required
def restore_status_proxy():
    """Outcome of the host-side restore. 503 while the ingest API is down for the swap (expected)."""
    try:
        resp = requests.get(f"{FASTAPI_URL}/database/restore/status", headers=fastapi_headers(), timeout=5)
        return (resp.content, resp.status_code, {"Content-Type": "application/json"})
    except Exception:
        return jsonify({"error": "ingest API unreachable"}), 503


# ── Codex ────────────────────────────────────────────────────────────────────

DOCS_DIR = "/docs"

@app.route("/api/codex/tree")
@login_required
def codex_tree():
    os.makedirs(DOCS_DIR, exist_ok=True)
    sections = []
    try:
        for section_name in sorted(os.listdir(DOCS_DIR)):
            section_path = os.path.join(DOCS_DIR, section_name)
            if not os.path.isdir(section_path):
                continue
            files = []
            for fname in sorted(os.listdir(section_path)):
                if not fname.endswith(".md"):
                    continue
                slug  = f"{section_name}/{fname[:-3]}"
                title = fname[:-3].replace("-", " ").title()
                files.append({"slug": slug, "title": title})
            sections.append({"name": section_name, "files": files})
    except Exception as e:
        return jsonify({"error": plain(e)}), 500
    return jsonify({"sections": sections})


@app.route("/api/codex/file/<path:slug>")
@login_required
def codex_file(slug):
    if ".." in slug:
        return jsonify({"error": "Not found"}), 404
    file_path = os.path.join(DOCS_DIR, slug + ".md")
    if not os.path.isfile(file_path):
        return jsonify({"error": "Not found"}), 404
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            content = f.read()
        return jsonify({"content": content})
    except Exception as e:
        return jsonify({"error": plain(e)}), 500


# ── Trevor proxy ─────────────────────────────────────────────────────────────

def trevor_headers():
    return {"Content-Type": "application/json", "X-API-Key": TREVOR_API_KEY}

HELP_QUESTION_MAX = 1000


@app.route("/api/help/ask", methods=["POST"])
@login_required
def help_ask():
    """The "Ask the docs" help box: relays to Trevor's docs-only /help/ask, which can read the PUBLIC documentation and
    nothing else (no database, journal or photos). Returns {answer, sources: [{title, url}]}."""
    body = request.get_json(silent=True) or {}
    question = str(body.get("question") or "").strip()
    if not question or len(question) > HELP_QUESTION_MAX:
        return jsonify({"error": f"Ask a question of 1 to {HELP_QUESTION_MAX} characters"}), 400
    history = [{"role": m.get("role"), "content": str(m.get("content") or "")[:4000]}
               for m in (body.get("history") or [])[-10:]
               if isinstance(m, dict) and m.get("role") in ("user", "assistant")]
    try:
        resp = requests.post(f"{TREVOR_URL}/help/ask", headers=trevor_headers(),
                             json={"question": question, "history": history}, timeout=90)
    except Exception:
        return jsonify({"error": "Trevor unavailable"}), 502
    try:
        out = resp.json()
    except ValueError:
        out = {"error": f"HTTP {resp.status_code}"}
    return jsonify(out), resp.status_code


@app.route("/api/trevor/health")
@login_required
def trevor_health():
    try:
        resp = requests.get(f"{TREVOR_URL}/health", timeout=5)
        return jsonify(resp.json()), resp.status_code
    except Exception as e:
        return jsonify({"error": plain(e), "status": "unreachable"}), 503

@app.route("/api/trevor/brief")
@login_required
def trevor_brief_latest():
    """The Overview brief card: Trevor's latest daily brief, marked paused while insights are off or capped."""
    try:
        resp = requests.get(f"{TREVOR_URL}/insights/brief/latest", headers=trevor_headers(), timeout=8)
        if resp.ok:
            return jsonify(resp.json())
        return jsonify({"error": f"Trevor returned {resp.status_code}"}), 502
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


def _deployments_for_explain() -> list:
    """The Schedule page's deployment list (cached), for "when does this job run next"."""
    if _prefect_cache["data"] is None or time.time() - _prefect_cache["at"] >= _PREFECT_STALE_MAX:
        _prefect_cache["data"], _prefect_cache["at"] = _build_prefect_deployments(), time.time()
    return _prefect_cache["data"]


def _why_for_card(facts: dict) -> list:
    """The reasons behind a card's warning lines. An explanation must never fail because these could not be read."""
    lines = facts.get("lines")
    if not isinstance(lines, list):
        return []
    try:
        conn = get_db()
        try:
            return explain_why.build(conn, table_exists, str(facts.get("card") or "").lower(), lines,
                                     deployments=_deployments_for_explain, now=datetime.now(timezone.utc))
        finally:
            conn.close()
    except Exception as e:
        logging.getLogger(__name__).warning("Could not work out why for the card: %s", e)
        return []


@app.route("/api/trevor/audit")
@login_required
def trevor_audit():
    """The Trevor page's "what was shared with the model provider" card: counts only (Trevor's audit summary)."""
    try:
        days = max(1, min(int(request.args.get("days", 7)), 90))
    except ValueError:
        days = 7
    try:
        resp = requests.get(f"{TREVOR_URL}/audit/summary", params={"days": days}, headers=trevor_headers(), timeout=8)
        if resp.ok:
            return jsonify(resp.json())
        return jsonify({"error": f"Trevor returned {resp.status_code}"}), 502
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/trevor/explain", methods=["POST"])
@login_required
def trevor_explain():
    """"Explain this" on the Overview cards: works out why the card is warning, sends Trevor the card's figures and those
    reasons, and returns both. The reasons are returned even when Trevor cannot answer."""
    body = request.get_json(silent=True, force=True) or {}
    facts = body.get("facts")
    subject = str(body.get("subject") or "")[:200]
    if not subject or not isinstance(facts, dict) or len(json.dumps(facts)) > 6000:
        return jsonify({"error": "subject and a small facts object are required"}), 400
    facts.pop("why", None)      # only this server says why
    why = _why_for_card(facts)
    if why:
        facts["why"] = {w["label"]: w["lines"] for w in why}

    def unavailable(message, code):
        if why:
            return jsonify({"status": "unavailable", "insight": None, "why": why})
        return jsonify({"error": message}), code

    try:
        resp = requests.post(f"{TREVOR_URL}/insights/explain", headers=trevor_headers(), timeout=100,
                             json={"feature": "explain", "subject": subject, "facts": facts})
        if resp.ok:
            return jsonify({**resp.json(), "why": why})
        return unavailable(f"Trevor returned {resp.status_code}", 502)
    except Exception as e:
        return unavailable(plain(e), 503)


def merchant_context(conn, name: str) -> dict:
    """What the owner's own data says about one merchant string: how it was categorised (most common first), where the card
    was used and the amount range. This is what lets Trevor read a cryptic string by its category and place."""
    expr = finance_hub._merchant_expr("t")
    try:
        cats = [dict(r) for r in conn.execute(
            f"SELECT t.category AS category, t.sub_category AS sub_category, COUNT(*) AS n FROM transactions t WHERE {expr} = ? "
            "AND t.category IS NOT NULL GROUP BY 1, 2 ORDER BY n DESC LIMIT 4", (name,)).fetchall()]
        places = [dict(r) for r in conn.execute(
            f"SELECT COALESCE(NULLIF(p.suburb, ''), NULLIF(p.city, ''), p.locality) AS place, p.country AS country, COUNT(*) AS n "
            f"FROM transactions t JOIN places p ON p.id = t.place_id WHERE {expr} = ? GROUP BY 1, 2 ORDER BY n DESC LIMIT 4", (name,)).fetchall()]
        amt = conn.execute(f"SELECT MIN(t.amount) AS min, MAX(t.amount) AS max FROM transactions t WHERE {expr} = ?", (name,)).fetchone()
    except Exception:
        return {}
    return {"categories": cats, "places": [p for p in places if p["place"]], "amounts": dict(amt) if amt else {}}


def owner_name_examples(conn, limit: int = 12) -> list:
    """Names the owner has already given (rules first): a style guide for new suggestions."""
    try:
        rows = conn.execute("SELECT friendly_name FROM transaction_aliases WHERE friendly_name IS NOT NULL "
                            "ORDER BY created_at DESC LIMIT ?", (limit,)).fetchall()
    except Exception:
        return []
    return [r[0] for r in rows if r[0]]


@app.route("/api/trevor/propose-names", methods=["POST"])
@login_required
def trevor_propose_names():
    """Finance: suggested friendly names for the "Merchants worth naming" rows. Suggestions only; saving one goes through
    the owner's existing name-rule route (/api/finance/aliases) when they tap Accept."""
    body = request.get_json(silent=True) or {}
    items = []
    style = []
    try:
        conn = get_db(10)
    except Exception:
        conn = None
    try:
        for m in (body.get("merchants") or [])[:12]:
            name = str((m or {}).get("name") or "").strip()
            if not name:
                continue
            item = {"key": name, "raw_text": name[:200], "currency": str(m.get("currency") or "")[:8],
                    "count": int(m.get("n") or 0), "usual_amount": m.get("amount") if isinstance(m.get("amount"), (int, float)) else None}
            if conn is not None:
                item.update(merchant_context(conn, name))
            items.append(item)
        if conn is not None:
            style = owner_name_examples(conn)
    finally:
        if conn is not None:
            conn.close()
    if not items:
        return jsonify({"error": "merchants required"}), 400
    try:
        resp = requests.post(f"{TREVOR_URL}/insights/propose-names", headers=trevor_headers(),
                             json={"items": items, "style_examples": style}, timeout=170)
        if resp.ok:
            return jsonify(resp.json())
        return jsonify({"error": f"Trevor returned {resp.status_code}"}), 502
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/trevor/spend-story")
@login_required
def trevor_spend_story():
    """Trevor's latest weekly spending story (the Finance overview card)."""
    try:
        resp = requests.get(f"{TREVOR_URL}/insights/explain/recent", headers=trevor_headers(), timeout=8,
                            params={"feature": "finance", "subject_prefix": "weekly:", "limit": 1, "hours": 720})
        if resp.ok:
            return jsonify(resp.json())
        return jsonify({"error": f"Trevor returned {resp.status_code}"}), 502
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/trevor/triage")
@login_required
def trevor_triage():
    """Trevor's notes on recently failed flow runs (the Overview's "Recent failures, explained")."""
    try:
        resp = requests.get(f"{TREVOR_URL}/insights/explain/recent", headers=trevor_headers(), timeout=8,
                            params={"feature": "triage", "limit": 5, "hours": 48})
        if resp.ok:
            return jsonify(resp.json())
        return jsonify({"error": f"Trevor returned {resp.status_code}"}), 502
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/trevor/chat", methods=["POST"])
@login_required
def trevor_chat():
    body = request.get_json(silent=True) or {}
    try:
        resp = requests.post(
            f"{TREVOR_URL}/chat",
            headers=trevor_headers(),
            json=body,
            timeout=110,  # LLM inference can be slow; stay under gunicorn's 120s worker timeout
        )
        return jsonify(resp.json()), resp.status_code
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


# ── Journal (proxies to TravelNet's /upload/journal/* and Trevor's /journal/draft) ──

def _journal_proxy(method, path, json_body=None, timeout=20):
    """Forward to FastAPI /upload/journal<path>, passing the query string and body through."""
    try:
        resp = requests.request(
            method, f"{FASTAPI_URL}/upload/journal{path}",
            headers=fastapi_headers(), params=request.args, json=json_body, timeout=timeout,
        )
        headers = {"Content-Type": resp.headers.get("Content-Type", "application/json")}
        if resp.headers.get("Content-Disposition"):
            headers["Content-Disposition"] = resp.headers["Content-Disposition"]
        return (resp.content, resp.status_code, headers)
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/journal/days")
@login_required
def journal_days():
    return _journal_proxy("GET", "/days")


@app.route("/api/journal/days/<day>/brief")
@login_required
def journal_day_brief(day):
    return _journal_proxy("GET", f"/days/{quote(day, safe='')}/brief", timeout=30)


@app.route("/api/journal/days/<day>")
@login_required
def journal_day(day):
    return _journal_proxy("GET", f"/days/{quote(day, safe='')}", timeout=30)


@app.route("/api/journal/days/<day>/lock", methods=["PUT", "DELETE"])
@login_required
def journal_day_lock(day):
    """Lock (PUT) or unlock (DELETE) a past day against journal changes."""
    return _journal_proxy(request.method, f"/days/{quote(day, safe='')}/lock")


@app.route("/api/journal/entries")
@login_required
def journal_entries():
    return _journal_proxy("GET", "/entries")


@app.route("/api/journal/entries/<path:entry_id>", methods=["PATCH", "DELETE"])
@login_required
def journal_entry(entry_id):
    body = request.get_json(silent=True) if request.method == "PATCH" else None
    return _journal_proxy(request.method, f"/entries/{quote(entry_id, safe='')}", json_body=body)


@app.route("/api/journal/entries/<path:entry_id>/trevor", methods=["PUT"])
@login_required
def journal_entry_trevor(entry_id):
    """Hide an entry from Trevor, or show it again (TravelNet applies it and updates Trevor's index)."""
    body = request.get_json(silent=True) or {}
    return _journal_proxy("PUT", f"/entries/{quote(entry_id, safe='')}/trevor",
                          json_body={"visible": body.get("visible") is True})     # anything unclear means hidden


@app.route("/api/journal/entry", methods=["POST"])
@login_required
def journal_entry_create():
    return _journal_proxy("POST", "/quick", json_body=request.get_json(silent=True) or {})


@app.route("/api/journal/sync", methods=["POST"])
@login_required
def journal_sync():
    return _journal_proxy("POST", "/sync")


@app.route("/api/journal/export")
@login_required
def journal_export():
    return _journal_proxy("GET", "/export", timeout=60)


@app.route("/api/journal/interview", methods=["POST"])
@login_required
def journal_interview():
    """One turn of the journal interview. Trevor investigates with its tools, so allow for several LLM calls."""
    body = request.get_json(silent=True) or {}
    try:
        resp = requests.post(
            f"{TREVOR_URL}/journal/interview", headers=trevor_headers(), json=body,
            timeout=110,  # stay under gunicorn's 120s worker timeout
        )
        return jsonify(resp.json()), resp.status_code
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


# ── Stored photos ────────────────────────────────────────────────────────────
# Compressed copies and thumbnails live on the HDD (mounted read-only at PHOTOS_DIR). They are served only
# through the dashboard login, never the public API. Paths come from the database, never from the request.

PHOTOS_DIR = os.environ.get("PHOTOS_DIR", "/data/photos")


def _category_review_proxy(method, path, json_body=None):
    """Forward to FastAPI /upload/transaction/review<path> (the category review page: sample, save, stats)."""
    try:
        resp = requests.request(
            method, f"{FASTAPI_URL}/upload/transaction/review{path}",
            headers=fastapi_headers(), params=request.args, json=json_body, timeout=20,
        )
        return (resp.content, resp.status_code, {"Content-Type": resp.headers.get("Content-Type", "application/json")})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/category-review/sample")
@login_required
def category_review_sample():
    return _category_review_proxy("GET", "/sample")


@app.route("/api/category-review/categories")
@login_required
def category_review_categories():
    return _category_review_proxy("GET", "/categories")


@app.route("/api/category-review/stats")
@login_required
def category_review_stats():
    return _category_review_proxy("GET", "/stats")


@app.route("/api/categoriser-report")
@login_required
def categoriser_report():
    """How accurate categorisation is, as last measured by TravelNet's evaluate-categoriser flow.

    Only ``notes`` is read: it holds counts, scores and category names. The test set and the cached model answers are
    in ``params_json``, which is never sent to the page.
    """
    try:
        conn = get_db()
        try:
            row = conn.execute("SELECT notes FROM ml_runs WHERE model = 'categoriser_eval' AND status = 'success' "
                               "ORDER BY id DESC LIMIT 1").fetchone()
        finally:
            conn.close()
        return jsonify({"report": json.loads(row["notes"]) if row else None})
    except (sqlite3.Error, ValueError, TypeError):
        app.logger.warning("Could not read the categoriser report", exc_info=True)
        return jsonify({"report": None})


@app.route("/api/category-review", methods=["POST"])
@login_required
def category_review_save():
    """Save the owner's answer for one transaction. Only the five expected fields are passed on."""
    body = request.get_json(silent=True) or {}
    keys = ("id", "source", "currency", "category", "sub_category")
    return _category_review_proxy("POST", "", json_body={k: body.get(k) for k in keys})


def _relay(method, path, params=None, json_body=None):
    """Forward one request to TravelNet and hand back its answer unchanged (503 JSON if it cannot be reached)."""
    try:
        resp = requests.request(
            method, f"{FASTAPI_URL}{path}", headers=fastapi_headers(),
            params={k: v for k, v in (params or {}).items() if v is not None}, json=json_body, timeout=20,
        )
        return (resp.content, resp.status_code, {"Content-Type": resp.headers.get("Content-Type", "application/json")})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


# The Finance hub's reads and writes live in finance_hub.py (see its docstring for the routes).
finance_hub.register(app, get_db=get_db, table_exists=table_exists, login_required=login_required, relay=_relay)
# The Location hub's reads and the scan relay live in location_hub.py (see its docstring for the routes).
location_hub.register(app, get_db=get_db, table_exists=table_exists, login_required=login_required, relay=_relay)
# The model status table, in location_ml.py.
location_ml.register(app, get_db=get_db, table_exists=table_exists, login_required=login_required)
# The Health hub's reads and its gap and scan relays live in health_hub.py (see its docstring for the routes).
health_hub.register(app, get_db=get_db, table_exists=table_exists, login_required=login_required, relay=_relay)


def _travelnet_json(path, timeout):
    """TravelNet's parsed answer; raises when it cannot be reached or refuses."""
    resp = requests.get(f"{FASTAPI_URL}{path}", headers=fastapi_headers(), timeout=timeout)
    if not resp.ok:
        raise RuntimeError(f"TravelNet answered {resp.status_code} for {path}")
    return resp.json()


def _watchdog_json():
    """The Watchdog's status, or None when there is no Watchdog."""
    if not WATCHDOG_IP:
        return None
    return requests.get(f"http://{WATCHDOG_IP}:9001/status", timeout=5).json()


def _watchdog_read(path):
    """One of the Watchdog's own pages of facts, read with the read-only key; raises when it cannot be read."""
    if not WATCHDOG_IP:
        raise RuntimeError("no Watchdog is set up")
    resp = requests.get(f"http://{WATCHDOG_IP}:9001{path}", timeout=3,
                        headers={"Authorization": f"Bearer {WATCHDOG_READ_TOKEN}"} if WATCHDOG_READ_TOKEN else {})
    if not resp.ok:
        raise RuntimeError(f"the Watchdog answered {resp.status_code}")
    return resp.json()


def _trevor_json(path, params):
    """Trevor's parsed answer; raises when it cannot be reached or refuses."""
    resp = requests.get(f"{TREVOR_URL}{path}", headers=trevor_headers(), params=params, timeout=8)
    if not resp.ok:
        raise RuntimeError(f"Trevor answered {resp.status_code} for {path}")
    return resp.json()


def _server_checks():
    """What could be wrong with the machine: how full the disks are, drive health and temperatures."""
    disks = {"SSD": _disk_pct("/data"), "HDD": _disk_pct("/data/backups")}
    smart = None
    try:
        with open(SMART_DATA_PATH) as f:
            smart = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        pass
    return {"disks": disks, "smart": smart, "temps": _read_system_health()["temps"]}


def _disk(path):
    try:
        usage = shutil.disk_usage(path)
    except OSError:
        return None
    return {"used_gb": round(usage.used / 1e9, 2), "total_gb": round(usage.total / 1e9, 2),
            "pct": round(usage.used / usage.total * 100, 1)}


def _machine():
    """The Pi for the Status page: (load and temperatures, disks, drive health or None)."""
    return _read_system_health(), {"SSD": _disk("/data"), "HDD": _disk("/data/backups")}, _server_checks()["smart"]


def _disk_pct(path):
    try:
        usage = shutil.disk_usage(path)
    except OSError:
        return None
    return round(usage.used / usage.total * 100, 1)


# The versioned routes, in api_v1.py (its docstring holds their rules).
api_v1.register(app, get_db=get_db, table_exists=table_exists, login_required=login_required,
                travelnet=_travelnet_json, watchdog=_watchdog_json, server_checks=_server_checks, trevor=_trevor_json,
                deployments=_prefect_deployment_list, watchdog_source=watchdog_page.Source(
                    _watchdog_read, os.path.join(os.environ.get("DASHBOARD_STATE_DIR", "/state"), "watchdog.json")),
                machine=_machine, compute_state=_compute_state, job_run=_job_run)


@app.route("/api/photos/<int:photo_id>/<kind>")
@login_required
def photo_file(photo_id, kind):
    if kind not in ("thumb", "full"):
        abort(404)
    column = "thumb_path" if kind == "thumb" else "path"
    try:
        conn = get_db(5)
        try:
            row = conn.execute(f"SELECT {column} AS rel FROM photo_files WHERE photo_id = ? AND deleted_at IS NULL",
                               (photo_id,)).fetchone()
        finally:
            conn.close()
    except sqlite3.Error:
        abort(503)
    if not row or not row["rel"]:
        abort(404)
    # Content-addressed files never change, so the browser may keep them. (send_from_directory also refuses
    # any path that escapes PHOTOS_DIR.)
    resp = send_from_directory(PHOTOS_DIR, row["rel"], max_age=31536000)
    resp.headers["Cache-Control"] = "private, max-age=31536000, immutable"
    return resp


def _photos_proxy(method, photo_id, suffix="", json_body=None):
    try:
        resp = requests.request(method, f"{FASTAPI_URL}/upload/photos/{int(photo_id)}{suffix}",
                                headers=fastapi_headers(), json=json_body, timeout=15)
        return (resp.content, resp.status_code, {"Content-Type": resp.headers.get("Content-Type", "application/json")})
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


@app.route("/api/photos/<int:photo_id>/hide", methods=["POST"])
@login_required
def photo_hide(photo_id):
    return _photos_proxy("POST", photo_id, "/hide", request.get_json(silent=True) or {"hidden": True})


@app.route("/api/photos/<int:photo_id>/comment", methods=["POST"])
@login_required
def photo_comment(photo_id):
    """Set or clear the owner's comment on a photo, and whether Trevor may read it (off unless asked for)."""
    body = request.get_json(silent=True) or {}
    return _photos_proxy("POST", photo_id, "/comment",
                         {"comment": str(body.get("comment") or ""), "trevor_visible": bool(body.get("trevor_visible"))})


@app.route("/api/photos/<int:photo_id>/redescribe", methods=["POST"])
@login_required
def photo_redescribe(photo_id):
    """Ask for a photo's AI description to be written again at the next describe-photos run (or cancel that)."""
    body = request.get_json(silent=True) or {}
    return _photos_proxy("POST", photo_id, "/redescribe", {"queued": body.get("queued", True) is not False})


@app.route("/api/photos/<int:photo_id>", methods=["DELETE"])
@login_required
def photo_delete(photo_id):
    return _photos_proxy("DELETE", photo_id)


@app.route("/api/journal/draft", methods=["POST"])
@login_required
def journal_draft():
    body = request.get_json(silent=True) or {}
    # Style rules learned from how the user edits drafts. Only recurring phrase corrections and
    # habit summaries are ever sent on; the saved texts never are. Drafting works without them.
    try:
        rules = requests.get(f"{FASTAPI_URL}/upload/journal/style", headers=fastapi_headers(), timeout=5).json()
        body.setdefault("style_rules", rules.get("rules", []))
    except Exception:
        pass
    try:
        resp = requests.post(
            f"{TREVOR_URL}/journal/draft", headers=trevor_headers(), json=body,
            timeout=110,  # LLM inference can be slow; stay under gunicorn's 120s worker timeout
        )
        return jsonify(resp.json()), resp.status_code
    except Exception as e:
        return jsonify({"error": plain(e)}), 503


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=False)
