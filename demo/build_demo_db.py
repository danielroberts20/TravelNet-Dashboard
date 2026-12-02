"""Build the demo database from demo/schema.sql (structure only).

    python3 demo/build_demo_db.py demo/travel_demo.db

The result has every real table and view, filled with invented data from
fixtures.py (one dummy row per table plus a small fake five-day trip). check_no_leaks() is the safety net: it fails the build if the
output contains anything that looks like real data or real infrastructure.
"""
import sqlite3
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fixtures  # noqa: E402

SCHEMA = Path(__file__).with_name("schema.sql")
# Hosts, URLs and webhook endpoints that must never appear in the demo DB's schema
# or data. (Plain words like "tailscale_ok" are ordinary column names, not leaks.)
FORBIDDEN = ("ts.net", "travelnet.dev", "pushcut.io", "hc-ping.com", "healthchecks.io",
             "http://", "https://")


def build(out_path: Path, schema: Path = SCHEMA, anchor: date | None = None, now=None) -> None:
    out_path = Path(out_path)
    if out_path.exists():
        out_path.unlink()
    conn = sqlite3.connect(out_path)
    try:
        conn.executescript(schema.read_text())
        fixtures.populate(conn, anchor, now)
    finally:
        conn.close()


def rebuild_in_place(db_path: Path) -> list[str]:
    """Rebuild the demo DB next to `db_path`, leak-check it, then swap it in atomically (readers open the file per
    request, so they see either the old or the new one). Returns the leak problems; nothing is swapped if any."""
    db_path = Path(db_path)
    tmp = db_path.with_name(db_path.name + ".new")
    build(tmp)
    problems = check_no_leaks(tmp)
    if problems:
        tmp.unlink(missing_ok=True)
        return problems
    tmp.replace(db_path)
    return []


def check_no_leaks(db_path: Path, caps: dict | None = None) -> list[str]:
    """Return a list of problems (empty list = clean)."""
    caps = fixtures.ROW_CAPS if caps is None else caps
    lat_min, lat_max, lon_min, lon_max = fixtures.BOX
    problems = []
    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        tables = [r[0] for r in conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
        for t in tables:
            n = conn.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0]
            limit = caps.get(t, 1)
            if n > limit:
                problems.append(f"{t}: {n} rows (limit {limit})")
            info = conn.execute(f'PRAGMA table_info("{t}")').fetchall()
            for _, c, decl, *_ in info:
                toks = c.lower().split("_")
                if (decl or "").upper() == "REAL" and ({"lat", "latitude"} & set(toks) or {"lon", "longitude"} & set(toks)):
                    lo, hi = (lat_min, lat_max) if {"lat", "latitude"} & set(toks) else (lon_min, lon_max)
                    out = conn.execute(f'SELECT COUNT(*) FROM "{t}" WHERE "{c}" IS NOT NULL AND ("{c}" < ? OR "{c}" > ?)', (lo, hi)).fetchone()[0]
                    if out:
                        problems.append(f"{t}.{c}: {out} value(s) outside the demo coordinate box")
            cols = [r[1] for r in info if (r[2] or "").upper() in ("", "TEXT")]
            for c in cols:
                for bad in FORBIDDEN:
                    hit = conn.execute(f'SELECT COUNT(*) FROM "{t}" WHERE lower("{c}") LIKE ?', (f"%{bad}%",)).fetchone()[0]
                    if hit:
                        problems.append(f"{t}.{c}: {hit} row(s) contain {bad!r}")
        for name, sql in conn.execute("SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL"):
            for bad in FORBIDDEN:
                if bad in sql.lower():
                    problems.append(f"schema object {name} mentions {bad!r}")
    finally:
        conn.close()
    return problems


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    build(Path(sys.argv[1]))
    issues = check_no_leaks(Path(sys.argv[1]))
    if issues:
        print("LEAK CHECK FAILED:\n  " + "\n  ".join(issues))
        raise SystemExit(1)
    print(f"Built {sys.argv[1]} (leak check clean)")
