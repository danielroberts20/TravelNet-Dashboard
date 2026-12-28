"""Checks the signed pass that Cloudflare Access adds to each request (the Cf-Access-Jwt-Assertion header).

ACCESS_CHECK: "enforce" refuses a request without a valid pass | "report" (default) only notes it | "off".
ACCESS_TEAM_DOMAIN and ACCESS_AUD say whose pass to accept. With neither set there is nothing to check against:
"report" then does nothing, and "enforce" refuses everything rather than pretend to check.
"""
import json
import logging
import threading
import time

import jwt
import requests

log = logging.getLogger("access_check")
HEADER = "Cf-Access-Jwt-Assertion"
KEYS_MAX_AGE = 24 * 3600
RETRY_AFTER = 60              # at most one key download a minute
LOG_EVERY = 600               # the same failure is logged at most this often


class AccessCheck:
    def __init__(self, mode: str, team_domain: str, audience: str):
        mode = (mode or "").strip().lower()
        self.mode = mode if mode in ("enforce", "report", "off") else "report"
        self.issuer = f"https://{team_domain.strip().removeprefix('https://').rstrip('/')}" if team_domain.strip() else ""
        self.audience = audience.strip()
        self.configured = bool(self.issuer and self.audience)
        self._keys: dict = {}
        self._loaded_at = self._tried_at = float("-inf")
        self._logged: dict[str, float] = {}
        self._loading = threading.Lock()

    def _stale(self, kid) -> bool:
        now = time.monotonic()
        return (kid not in self._keys or now - self._loaded_at > KEYS_MAX_AGE) and now - self._tried_at > RETRY_AFTER

    def _key(self, kid):
        if kid not in self._keys or self._stale(kid):
            with self._loading:                                               # a page sends many requests at once: the others wait
                if self._stale(kid):
                    self._load()
        return self._keys.get(kid)

    def _load(self):
        self._tried_at = time.monotonic()
        try:
            resp = requests.get(f"{self.issuer}/cdn-cgi/access/certs", timeout=5)
            resp.raise_for_status()
            keys = {k["kid"]: jwt.algorithms.RSAAlgorithm.from_jwk(json.dumps(k)) for k in resp.json()["keys"]}
            if keys:
                self._keys, self._loaded_at = keys, time.monotonic()
        except Exception as e:                                                # keep the keys we have
            log.warning("Cloudflare Access keys could not be loaded: %s", type(e).__name__)

    def result(self, token: str | None) -> str | None:
        """None when nothing is checked, "ok", or the reason it failed."""
        if self.mode == "off" or (self.mode == "report" and not self.configured):
            return None
        if not self.configured:
            return "not configured"
        if not token:
            return "missing"
        try:
            key = self._key(jwt.get_unverified_header(token).get("kid"))
            if key is None:
                return "unknown key"
            jwt.decode(token, key, algorithms=["RS256"], audience=self.audience, issuer=self.issuer, leeway=60,
                       options={"require": ["exp", "iat", "aud", "iss"]})
            return "ok"
        except jwt.ExpiredSignatureError:
            return "expired"
        except jwt.PyJWTError:
            return "invalid"

    def refuses(self, result: str | None) -> bool:
        """True when the request must be stopped. Failures are logged in both modes."""
        if result in (None, "ok"):
            return False
        now = time.monotonic()
        if now - self._logged.get(result, float("-inf")) > LOG_EVERY:
            self._logged[result] = now
            log.warning("Cloudflare Access check failed (%s), mode %s", result, self.mode)
        return self.mode == "enforce"
