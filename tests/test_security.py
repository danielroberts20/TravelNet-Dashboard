"""Cross-site write protection, security headers and fail-closed configuration (audit SEC-001, SEC-005, SEC-006)."""
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch

import pytest

from conftest import signed_in

import app as dashboard

TOKEN = os.environ["DASHBOARD_TOKEN"]
ROOT = Path(__file__).resolve().parents[1]
WRITE = "/api/db/reset/workouts"       # a real write route; with no safelist it answers 400 once it gets past the guard
HOST = "localhost"                       # the test client's Host


@pytest.fixture
def client():
    dashboard.app.config["TESTING"] = True
    with patch.object(dashboard, "_get_resettable_tables", return_value=[]):     # no upstream call
        c = dashboard.app.test_client()
        c.set_cookie("tn_session", signed_in())
        yield c


def post(client, **kw):
    return client.post(WRITE, **kw)


class TestCrossSiteWrites:
    def test_a_forged_form_post_with_the_cookie_is_refused(self, client):
        r = post(client, data={"x": "1"})                                    # what <form method=post action=...> sends
        assert r.status_code == 403 and "X-Requested-With" in r.get_json()["error"]

    def test_a_cross_origin_request_is_refused_even_with_the_header(self, client):
        r = post(client, headers={"X-Requested-With": "XMLHttpRequest", "Origin": "https://evil.example"})
        assert r.status_code == 403 and "Cross-site" in r.get_json()["error"]

    def test_an_opaque_origin_is_refused(self, client):
        assert post(client, headers={"X-Requested-With": "XMLHttpRequest", "Origin": "null"}).status_code == 403

    def test_a_form_post_from_another_origin_without_the_header_is_refused(self, client):
        assert post(client, data={"x": "1"}, headers={"Origin": "https://evil.example"}).status_code == 403

    def test_our_own_origin_with_the_header_gets_through_to_the_handler(self, client):
        r = post(client, headers={"X-Requested-With": "XMLHttpRequest", "Origin": f"http://{HOST}"})
        assert r.status_code == 400 and "safelist" in r.get_json()["error"]     # the handler ran

    def test_a_request_without_an_origin_but_with_the_header_gets_through(self, client):
        r = post(client, headers={"X-Requested-With": "XMLHttpRequest"})
        assert r.status_code == 400

    @pytest.mark.parametrize("method", ["put", "delete", "patch"])
    def test_other_write_methods_need_the_header_too(self, client, method):
        r = getattr(client, method)("/api/config/anything")
        assert r.status_code in (403, 405)
        if r.status_code == 405:
            pytest.skip("route does not accept this method")

    def test_reads_do_not_need_the_header(self, client):
        assert client.get("/healthz").status_code == 200

    def test_the_configured_dashboard_origin_is_allowed(self, client):
        with patch.object(dashboard, "_dashboard_origin", "https://dash.example"):
            r = post(client, headers={"X-Requested-With": "XMLHttpRequest", "Origin": "https://dash.example"})
        assert r.status_code == 400


class TestLogin:
    def test_login_works_without_the_header_but_still_checks_origin(self, client):
        ok = client.post("/login", json={"token": TOKEN})
        assert ok.status_code == 200
        bad = client.post("/login", json={"token": TOKEN}, headers={"Origin": "https://evil.example"})
        assert bad.status_code == 403

    def test_the_cookie_is_lax_httponly_and_secure(self, client):
        cookie = client.post("/login", json={"token": TOKEN}).headers["Set-Cookie"]
        assert "SameSite=Lax" in cookie and "HttpOnly" in cookie and "Secure" in cookie
        assert "SameSite=None" not in cookie

    def test_a_wrong_token_is_rejected(self, client):
        assert client.post("/login", json={"token": "nope"}).status_code == 401
        assert client.post("/login", json={"token": ""}).status_code == 401
        assert client.post("/login", json={}).status_code == 401


class TestAuthCookie:
    def test_missing_wrong_and_empty_cookies_are_unauthorised(self):
        dashboard.app.config["TESTING"] = True
        for cookie in (None, "", "wrong"):
            c = dashboard.app.test_client()
            if cookie is not None:
                c.set_cookie("tn_session", cookie)
            r = c.get("/api/db/meta")
            assert r.status_code == 401, cookie

    def test_the_right_cookie_passes_login_required(self, client):
        assert client.get("/api/db/meta").status_code != 401


def test_security_headers_are_on_every_response(client):
    for resp in (client.get("/healthz"), client.get("/api/db/meta"), post(client, data={"x": "1"})):
        h = resp.headers
        assert h["X-Content-Type-Options"] == "nosniff"
        assert h["X-Frame-Options"] == "DENY"
        assert "frame-ancestors 'none'" in h["Content-Security-Policy"]
        assert h["Referrer-Policy"] == "same-origin"


class TestFailClosed:
    def _import(self, **env):
        base = {k: v for k, v in os.environ.items() if k not in ("DASHBOARD_TOKEN", "FLASK_SECRET_KEY")}
        return subprocess.run([sys.executable, "-I", "-c", "import sys; sys.path.insert(0, '.'); import app"],
                              cwd=ROOT, env={**base, **env}, capture_output=True, text=True, timeout=60)

    def test_an_empty_dashboard_token_refuses_to_start(self):
        r = self._import(DASHBOARD_TOKEN="", FLASK_SECRET_KEY="s" * 32)
        assert r.returncode != 0 and "DASHBOARD_TOKEN" in r.stderr

    def test_the_default_flask_secret_refuses_to_start(self):
        r = self._import(DASHBOARD_TOKEN="t" * 64)
        assert r.returncode != 0 and "FLASK_SECRET_KEY" in r.stderr

    def test_proper_secrets_start(self):
        r = self._import(DASHBOARD_TOKEN="t" * 64, FLASK_SECRET_KEY="s" * 32)
        assert r.returncode == 0, r.stderr


class TestContentSecurityPolicy:
    def _headers(self, client, mode):
        with patch.object(dashboard, "CSP_MODE", mode):
            return client.get("/healthz").headers

    def test_default_is_report_only_with_frame_ancestors_enforced(self, client):
        h = self._headers(client, "report-only")
        assert h["Content-Security-Policy"] == "frame-ancestors 'none'"
        assert h["Content-Security-Policy-Report-Only"] == dashboard.CSP_POLICY

    def test_enforce_mode_enforces_the_whole_policy(self, client):
        h = self._headers(client, "enforce")
        assert h["Content-Security-Policy"] == f"{dashboard.CSP_POLICY}; frame-ancestors 'none'"
        assert "Content-Security-Policy-Report-Only" not in h

    def test_off_still_blocks_framing_but_sets_no_policy(self, client):
        h = self._headers(client, "off")
        assert h["Content-Security-Policy"] == "frame-ancestors 'none'"
        assert "Content-Security-Policy-Report-Only" not in h

    def test_a_typo_falls_back_to_report_only(self, client):
        assert "Content-Security-Policy-Report-Only" in self._headers(client, "enfroce")

    def test_the_policy_allows_only_what_the_app_uses(self):
        policy = dashboard.CSP_POLICY
        assert "script-src 'self'" in policy and "'unsafe-eval'" not in policy
        assert "script-src 'self' 'unsafe-inline'" not in policy          # no inline script
        assert "object-src 'none'" in policy and "base-uri 'self'" in policy
        for host in ("tiles.openfreemap.org", "api.maptiler.com", "tile.openstreetmap.org"):
            assert host in policy
        assert "fonts.g" not in policy                                    # fonts are served by the Dashboard itself
        assert "worker-src 'self' blob:" in policy                         # MapLibre workers
        assert "*" not in policy.replace("'self'", "")                     # no wildcard sources
