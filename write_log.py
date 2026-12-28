"""A record of every change made through the Dashboard: when, from which device, which action, and how it ended.

It holds no contents: only the route, record numbers and a few fixed names (see TARGET_NAMES). A row is written before
the action starts and completed afterwards, so an action that never finished is visible too (its status is empty).

    python -m write_log [count]        show the latest changes (default 50)
"""
import logging
import os
import re
import sqlite3
import sys
import time
from contextlib import contextmanager
from datetime import datetime, timezone

log = logging.getLogger("dashboard")

KEEP_DAYS = 365
TARGET_NAMES = {"table", "key", "action", "deployment_id", "day", "batch_id", "container", "filename"}
_SAFE_VALUE = re.compile(r"[A-Za-z0-9_.:-]{1,80}")


def target(view_args: dict | None, body) -> str:
    """Which record an action was about, from the address and the top level of the request. Anything else is left out."""
    found = {}
    for source in (body if isinstance(body, dict) else {}, view_args or {}):
        for name, value in source.items():
            if isinstance(value, bool):
                continue
            if isinstance(value, int) and (name == "id" or name.endswith("_id")):
                found[name] = str(value)
            elif isinstance(value, str) and name in TARGET_NAMES and _SAFE_VALUE.fullmatch(value):
                found[name] = value
    return " ".join(f"{k}={v}" for k, v in sorted(found.items()))


class WriteLog:
    def __init__(self, directory: str):
        self.path = os.path.join(directory, "writes.db")

    @contextmanager
    def _db(self):
        new = not os.path.exists(self.path)
        conn = sqlite3.connect(self.path, timeout=5, isolation_level=None)
        try:
            if new:
                os.chmod(self.path, 0o600)
            conn.row_factory = sqlite3.Row
            conn.execute("""CREATE TABLE IF NOT EXISTS writes (
                id INTEGER PRIMARY KEY AUTOINCREMENT, at REAL NOT NULL, device_id INTEGER, device TEXT,
                method TEXT NOT NULL, route TEXT NOT NULL, target TEXT NOT NULL, status INTEGER, ms INTEGER)""")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_writes_at ON writes (at)")
            yield conn
        finally:
            conn.close()

    def start(self, device: dict, method: str, route: str, about: str) -> tuple | None:
        """Note that an action is starting. A log that cannot be written is reported, and never stops the action."""
        now = time.time()
        try:
            with self._db() as db:
                db.execute("DELETE FROM writes WHERE at < ?", (now - KEEP_DAYS * 86400,))
                cur = db.execute("INSERT INTO writes (at, device_id, device, method, route, target) VALUES (?,?,?,?,?,?)",
                                 (now, device.get("id"), device.get("device"), method, route, about))
                return cur.lastrowid, time.monotonic()
        except (sqlite3.Error, OSError) as e:
            log.error("Write log unavailable: %s", e)
            return None

    def finish(self, entry: tuple, status: int) -> None:
        row, began = entry
        try:
            with self._db() as db:
                db.execute("UPDATE writes SET status=?, ms=? WHERE id=?", (status, int((time.monotonic() - began) * 1000), row))
        except (sqlite3.Error, OSError) as e:
            log.error("Write log unavailable: %s", e)

    def latest(self, count: int = 50) -> list[dict]:
        with self._db() as db:
            return [dict(r) for r in db.execute("SELECT * FROM writes ORDER BY id DESC LIMIT ?", (count,))]


def from_env() -> WriteLog:
    return WriteLog(os.environ.get("DASHBOARD_STATE_DIR", "/state"))


def main(argv: list[str]) -> int:
    if len(argv) > 1 or (argv and not argv[0].isdigit()):
        print("usage: python -m write_log [count]")
        return 2
    for r in reversed(from_env().latest(int(argv[0]) if argv else 50)):
        at = datetime.fromtimestamp(r["at"], tz=timezone.utc).strftime("%Y-%m-%d %H:%M:%SZ")
        print(f"{at}  {r['status'] or 'unfinished':<10}  {r['device'] or '-'} (#{r['device_id']})  {r['method']} {r['route']}  {r['target']}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
