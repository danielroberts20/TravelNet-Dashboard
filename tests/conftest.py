"""Dashboard tests run against the Flask app in-process: no network, no containers, no real data.

    python -m pytest            (needs flask, flask-cors, requests, psutil, pyyaml, croniter, pytest)
"""
import os
import sys
import tempfile
from pathlib import Path

# app.py refuses to start without these, so they must be set before it is imported.
os.environ.setdefault("DASHBOARD_TOKEN", "t" * 64)
os.environ.setdefault("FLASK_SECRET_KEY", "s" * 32)
os.environ["DASHBOARD_STATE_DIR"] = tempfile.mkdtemp(prefix="dash-test-state-")

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def signed_in() -> str:
    """The cookie value of a new device session."""
    import app
    return app.SESSIONS.open("pytest")
