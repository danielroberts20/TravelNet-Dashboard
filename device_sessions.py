"""Device sessions for the Dashboard login: one signed session per device, listed and signed out from the Config page.

The browser holds a random id, signed with the Flask secret. The server keeps only a hash of it, in a small SQLite file
in DASHBOARD_STATE_DIR (shared by the gunicorn workers). Losing that file signs every device out and nothing else.

From the server's shell, if you are locked out:

    docker exec travelnet-dashboard python -m device_sessions list
    docker exec travelnet-dashboard python -m device_sessions unblock        # forget the wrong attempts
    docker exec travelnet-dashboard python -m device_sessions sign-out-all
"""
import hashlib
import hmac
import os
import secrets
import sqlite3
import sys
import time
from contextlib import contextmanager
from datetime import datetime, timezone

from itsdangerous import BadSignature, URLSafeSerializer

DAY = 86400
MAX_WRONG = 5                 # wrong attempts from one address ...
MAX_WRONG_TOTAL = 30          # ... or from everywhere ...
WINDOW = 15 * 60              # ... within this many seconds pause new logins
TOUCH_EVERY = 5 * 60          # how often "last used" is written


class StoreUnavailable(RuntimeError):
    """The session file cannot be read or written."""


def session_days(raw) -> int:
    """The session length setting: whole days, 1 to 400 (the longest a browser keeps a cookie); anything else is 90."""
    try:
        days = int(raw)
    except (TypeError, ValueError):
        return 90
    return days if 1 <= days <= 400 else 90


def device_name(user_agent: str) -> str:
    """A short name for the list, such as "Safari on iPhone"."""
    ua = user_agent or ""
    system = next((name for key, name in (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"),
                                          ("Macintosh", "Mac"), ("Windows", "Windows"), ("Linux", "Linux")) if key in ua), None)
    browser = next((name for key, name in (("Edg", "Edge"), ("OPR/", "Opera"), ("FxiOS", "Firefox"), ("Firefox", "Firefox"),
                                           ("CriOS", "Chrome"), ("Chrome", "Chrome"), ("Safari/", "Safari")) if key in ua), None)
    if system and browser:
        return f"{browser} on {system}"
    return system or browser or "Unknown device"


def _iso(ts) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class Sessions:
    def __init__(self, directory: str, secret: str, token: str, days: int = 90):
        self.path = os.path.join(directory, "sessions.db")
        self.days = days
        self._signer = URLSafeSerializer(secret, salt="tn-device-session")
        # Ties every session to the token it was opened with: changing the token signs every device out.
        self._token_mark = hmac.new(secret.encode(), token.encode(), hashlib.sha256).hexdigest()[:32]

    @contextmanager
    def _db(self):
        try:
            new = not os.path.exists(self.path)
            conn = sqlite3.connect(self.path, timeout=5, isolation_level=None)
            try:
                if new:
                    os.chmod(self.path, 0o600)
                conn.row_factory = sqlite3.Row
                conn.execute("""CREATE TABLE IF NOT EXISTS sessions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, sid_hash TEXT NOT NULL UNIQUE, token_mark TEXT NOT NULL,
                    device TEXT NOT NULL, created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, access TEXT)""")
                conn.execute("CREATE TABLE IF NOT EXISTS attempts (addr TEXT NOT NULL, at REAL NOT NULL)")
                yield conn
            finally:
                conn.close()
        except (sqlite3.Error, OSError) as e:
            raise StoreUnavailable(str(e)) from e

    # ---- sessions ----
    @staticmethod
    def _hash(sid: str) -> str:
        return hashlib.sha256(sid.encode()).hexdigest()

    def _oldest(self) -> int:
        return int(time.time()) - self.days * DAY

    def open(self, user_agent: str, access: str | None = None) -> str:
        """Start a session and return the signed value for the cookie."""
        sid, now = secrets.token_urlsafe(32), int(time.time())
        with self._db() as db:
            db.execute("DELETE FROM sessions WHERE created_at <= ? OR token_mark != ?", (self._oldest(), self._token_mark))
            db.execute("INSERT INTO sessions (sid_hash, token_mark, device, created_at, last_seen, access) VALUES (?,?,?,?,?,?)",
                       (self._hash(sid), self._token_mark, device_name(user_agent), now, now, access))
        return self._signer.dumps(sid)

    def find(self, cookie: str | None, access: str | None = None) -> dict | None:
        """The live session behind a cookie, or None. Also notes when it was last used and its Cloudflare check result."""
        if not cookie:
            return None
        try:
            sid = self._signer.loads(cookie)
        except BadSignature:
            return None
        if not isinstance(sid, str):
            return None
        now = int(time.time())
        with self._db() as db:
            row = db.execute("SELECT id, device, last_seen, access FROM sessions WHERE sid_hash=? AND token_mark=? AND created_at>?",
                             (self._hash(sid), self._token_mark, self._oldest())).fetchone()
            if row is None:
                return None
            if now - row["last_seen"] >= TOUCH_EVERY or access != row["access"]:
                db.execute("UPDATE sessions SET last_seen=?, access=? WHERE id=?", (now, access, row["id"]))
        return {"id": row["id"], "device": row["device"]}

    def is_live(self, session_id: int) -> bool:
        with self._db() as db:
            return db.execute("SELECT 1 FROM sessions WHERE id=? AND token_mark=? AND created_at>?",
                              (session_id, self._token_mark, self._oldest())).fetchone() is not None

    def list(self, current_id: int | None = None) -> list[dict]:
        with self._db() as db:
            rows = db.execute("SELECT * FROM sessions WHERE token_mark=? AND created_at>? ORDER BY last_seen DESC, id DESC",
                              (self._token_mark, self._oldest())).fetchall()
        rows.sort(key=lambda r: r["id"] != current_id)                       # this device first
        return [{"id": r["id"], "device": r["device"], "signed_in": _iso(r["created_at"]), "last_used": _iso(r["last_seen"]),
                 "expires": _iso(r["created_at"] + self.days * DAY), "current": r["id"] == current_id, "access": r["access"]}
                for r in rows]

    def close(self, session_id: int) -> bool:
        with self._db() as db:
            return db.execute("DELETE FROM sessions WHERE id=?", (session_id,)).rowcount > 0

    def close_all(self, keep_id: int | None = None) -> int:
        with self._db() as db:
            return db.execute("DELETE FROM sessions WHERE id IS NOT ?", (keep_id,)).rowcount

    # ---- login attempts ----
    def start_attempt(self, addr: str) -> int:
        """Count an attempt before the token is looked at. Returns 0 to go on, or the seconds to wait."""
        now = time.time()
        with self._db() as db:
            db.execute("BEGIN IMMEDIATE")                                     # parallel attempts cannot slip past the count
            db.execute("DELETE FROM attempts WHERE at <= ?", (now - WINDOW,))
            times = [r[0] for r in db.execute("SELECT at FROM attempts WHERE addr=? ORDER BY at", (addr,))]
            total = [r[0] for r in db.execute("SELECT at FROM attempts ORDER BY at")]
            wait = 0
            for found, limit in ((times, MAX_WRONG), (total, MAX_WRONG_TOTAL)):
                if len(found) >= limit:
                    wait = max(wait, int(found[-limit] + WINDOW - now) + 1)
            if not wait:
                db.execute("INSERT INTO attempts VALUES (?,?)", (addr, now))
            db.execute("COMMIT")
        return wait

    def forget_attempts(self, addr: str | None = None) -> None:
        with self._db() as db:
            if addr is None:
                db.execute("DELETE FROM attempts")
            else:
                db.execute("DELETE FROM attempts WHERE addr=?", (addr,))


def from_env() -> Sessions:
    return Sessions(os.environ.get("DASHBOARD_STATE_DIR", "/state"), os.environ.get("FLASK_SECRET_KEY", ""),
                    os.environ.get("DASHBOARD_TOKEN", ""), session_days(os.environ.get("SESSION_DAYS")))


def main(argv: list[str]) -> int:
    store, command = from_env(), argv[0] if len(argv) == 1 else ""
    if command == "list":
        for d in store.list():
            print(f"{d['id']:>4}  {d['device']:<24} last used {d['last_used']}  expires {d['expires']}  cloudflare: {d['access'] or '-'}")
    elif command == "unblock":
        store.forget_attempts()
        print("Login attempts forgotten; you can log in again now.")
    elif command == "sign-out-all":
        print(f"Signed out {store.close_all()} device(s).")
    else:
        print("usage: python -m device_sessions list | unblock | sign-out-all")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
