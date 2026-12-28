"""Device sessions, the login attempt limit and the Cloudflare Access check."""
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

import app as dashboard
import device_sessions
from access_check import HEADER, AccessCheck
from device_sessions import DAY, Sessions, StoreUnavailable, device_name, session_days

TOKEN = os.environ["DASHBOARD_TOKEN"]
WRITE = {"X-Requested-With": "XMLHttpRequest"}
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1"


@pytest.fixture(autouse=True)
def store(tmp_path):
    s = Sessions(str(tmp_path), "s" * 32, TOKEN, 90)
    with patch.object(dashboard, "SESSIONS", s):
        yield s


def browser(token=TOKEN, addr="198.51.100.1", ua=IPHONE):
    c = dashboard.app.test_client()
    r = c.post("/login", json={"token": token}, headers={"CF-Connecting-IP": addr, "User-Agent": ua}, base_url="https://localhost")
    return c, r


def status(c):
    return c.get("/api/devices", base_url="https://localhost").status_code


class TestSessions:
    def test_the_cookie_is_not_the_token_and_the_file_holds_no_usable_id(self, store):
        c, r = browser()
        cookie = c.get_cookie("tn_session").value
        assert r.status_code == 200 and TOKEN not in r.headers["Set-Cookie"] and status(c) == 200
        raw = open(store.path, "rb").read()
        assert cookie.encode() not in raw and store._signer.loads(cookie).encode() not in raw and TOKEN.encode() not in raw
        assert os.stat(store.path).st_mode & 0o077 == 0

    def test_the_token_itself_and_a_forged_cookie_are_not_a_login(self, store):
        for name, value in (("tn_auth", TOKEN), ("tn_session", TOKEN), ("tn_session", store._signer.dumps("made-up"))):
            c = dashboard.app.test_client()
            c.set_cookie(name, value)
            assert c.get("/api/devices").status_code == 401

    def test_the_old_cookie_is_removed_from_the_browser(self):
        c = dashboard.app.test_client()
        c.set_cookie("tn_auth", "an-old-value")
        assert any(v.startswith("tn_auth=;") for v in c.get("/healthz").headers.getlist("Set-Cookie"))

    def test_a_login_ends_after_the_set_number_of_days(self, store):
        c, _ = browser()
        now = time.time()
        with patch.object(device_sessions.time, "time", return_value=now + 90 * DAY - 60):
            assert status(c) == 200
        with patch.object(device_sessions.time, "time", return_value=now + 90 * DAY + 60):
            assert status(c) == 401
        store.days = 1                                                       # a shorter setting applies to logins already open
        with patch.object(device_sessions.time, "time", return_value=now + 2 * DAY):
            assert status(c) == 401

    def test_changing_the_token_or_the_secret_signs_everything_out(self, store, tmp_path):
        value = store.open(IPHONE)
        assert store.find(value)
        assert Sessions(str(tmp_path), "s" * 32, "another", 90).find(value) is None
        assert Sessions(str(tmp_path), "x" * 32, TOKEN, 90).find(value) is None

    def test_sign_out_one_the_others_and_yourself(self):
        (a, _), (b, _), (c, _) = browser(), browser(), browser()
        devices = a.get("/api/devices", base_url="https://localhost").get_json()["devices"]
        assert len(devices) == 3 and devices[0]["current"] and devices[0]["device"] == "Safari on iPhone"
        other = b.get("/api/devices", base_url="https://localhost").get_json()["devices"][0]["id"]
        assert a.post(f"/api/devices/{other}/sign-out", headers=WRITE, base_url="https://localhost").status_code == 200
        assert (status(a), status(b), status(c)) == (200, 401, 200)
        assert a.post("/api/devices/sign-out-others", headers=WRITE, base_url="https://localhost").get_json()["signed_out"] == 1
        assert (status(a), status(c)) == (200, 401)
        value = a.get_cookie("tn_session").value
        assert a.post("/logout", headers=WRITE, base_url="https://localhost").status_code == 200
        a.set_cookie("tn_session", value)
        assert a.get("/api/devices").status_code == 401                      # the old cookie is dead on the server too

    def test_sign_out_needs_a_login_and_the_write_header(self):
        a, _ = browser()
        assert dashboard.app.test_client().post("/api/devices/1/sign-out", headers=WRITE).status_code == 401
        assert a.post("/api/devices/1/sign-out", base_url="https://localhost").status_code == 403
        assert a.post("/api/devices/999/sign-out", headers=WRITE, base_url="https://localhost").status_code == 404

    def test_an_open_stream_ends_when_its_device_is_signed_out(self, store):
        store.open(IPHONE)
        sid = store.list()[0]["id"]
        with patch.object(dashboard, "STREAM_CHECK_SECONDS", 0):
            stream = dashboard._while_signed_in(iter(["a", "b", "c"]), sid)
            assert next(stream) == "a"
            store.close(sid)
            assert list(stream) == []

    def test_no_session_file_is_an_error_not_a_login(self, store):
        c, _ = browser()
        store.path = "/nonexistent/sessions.db"
        with pytest.raises(StoreUnavailable):
            store.list()
        assert status(c) == 503 and browser()[1].status_code == 503

    def test_settings_and_names(self):
        assert [session_days(v) for v in ("30", None, "", "x", "0", "9999")] == [30, 90, 90, 90, 90, 90]
        assert device_name("") == "Unknown device"
        assert device_name("Mozilla/5.0 (Macintosh; Intel) AppleWebKit Chrome/140 Safari/537.36") == "Chrome on Mac"


class TestAttemptLimit:
    def test_five_wrong_tokens_pause_that_address_only(self):
        signed_in, _ = browser(addr="198.51.100.9")
        assert [browser("nope", "198.51.100.9")[1].status_code for _ in range(6)] == [401] * 5 + [429]
        r = browser(addr="198.51.100.9")[1]                                  # the right token waits too
        assert r.status_code == 429 and 0 < int(r.headers["Retry-After"]) <= 901 and "minute" in r.get_json()["error"]
        assert browser(addr="198.51.100.10")[1].status_code == 200
        assert status(signed_in) == 200

    def test_the_pause_ends_by_itself_or_with_the_command(self, store):
        for _ in range(5):
            browser("nope")
        with patch.object(device_sessions.time, "time", return_value=time.time() + 901):
            assert store.start_attempt("198.51.100.1") == 0
        with patch.object(device_sessions, "from_env", return_value=store):
            assert device_sessions.main(["unblock"]) == 0
        assert browser()[1].status_code == 200

    def test_a_good_login_clears_the_count(self):
        for _ in range(3):
            assert [browser("nope")[1].status_code for _ in range(4)] == [401] * 4
            assert browser()[1].status_code == 200

    def test_changing_address_does_not_give_endless_attempts(self):
        codes = [browser("nope", f"198.51.100.{i}")[1].status_code for i in range(31)]
        assert codes == [401] * 30 + [429]


KEY, OTHER = (rsa.generate_private_key(public_exponent=65537, key_size=2048) for _ in range(2))
TEAM, AUD = "team.example", "aud-1"


def make_pass(key=KEY, **over):
    now = int(time.time())
    return jwt.encode({"aud": [AUD], "iss": f"https://{TEAM}", "iat": now, "exp": now + 600, **over}, key,
                      algorithm="RS256", headers={"kid": "k1"})


class Certs:
    def raise_for_status(self): pass
    def json(self): return {"keys": [{**json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(KEY.public_key())), "kid": "k1"}]}


class TestAccessCheck:
    @pytest.fixture(autouse=True)
    def certs(self):
        with patch("access_check.requests.get", return_value=Certs()) as get:
            yield get

    def test_only_a_valid_pass_for_this_app_is_ok(self, certs):
        check = AccessCheck("enforce", TEAM, AUD)
        assert check.result(make_pass()) == "ok"
        assert check.result(None) == "missing"
        assert check.result(make_pass(exp=int(time.time()) - 120)) == "expired"
        for bad in (make_pass(aud=["other"]), make_pass(iss="https://evil.example"), make_pass(key=OTHER), "junk",
                    jwt.encode({"aud": AUD}, "k" * 32, algorithm="HS256", headers={"kid": "k1"})):
            assert check.result(bad) == "invalid"
        assert certs.call_count == 1                                         # the keys are kept

    def test_keys_that_cannot_be_loaded_never_pass(self, certs):
        certs.side_effect = OSError
        check = AccessCheck("enforce", TEAM, AUD)
        assert check.result(make_pass()) == "unknown key" and check.refuses("unknown key")
        check.result(make_pass())
        assert certs.call_count == 1                                         # and are not asked for on every request

    def test_requests_that_arrive_together_all_wait_for_the_keys(self, certs):
        certs.side_effect = lambda *a, **k: (time.sleep(0.2), Certs())[1]
        check, token = AccessCheck("enforce", TEAM, AUD), make_pass()
        with ThreadPoolExecutor(8) as pool:
            assert list(pool.map(check.result, [token] * 8)) == ["ok"] * 8
        assert certs.call_count == 1

    def test_enforce_refuses_and_report_only_notes(self, store):
        c, _ = browser()
        with patch.object(dashboard, "ACCESS", AccessCheck("enforce", TEAM, AUD)):
            assert status(c) == 403 and browser()[1].status_code == 403
            assert c.get("/healthz").status_code == 200
            assert c.get("/api/devices", headers={HEADER: make_pass()}, base_url="https://localhost").status_code == 200
        assert store.list()[0]["access"] == "ok"
        with patch.object(dashboard, "ACCESS", AccessCheck("report", TEAM, AUD)):
            assert status(c) == 200
        assert store.list()[0]["access"] == "missing"

    def test_unset_off_and_a_typo(self):
        assert AccessCheck("report", "", "").result(None) is None
        assert AccessCheck("off", TEAM, AUD).result(None) is None
        assert AccessCheck("enfroce", TEAM, AUD).mode == "report"
        unset = AccessCheck("enforce", "", "")
        assert unset.refuses(unset.result(make_pass()))
