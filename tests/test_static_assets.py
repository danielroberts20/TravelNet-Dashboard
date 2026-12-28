"""Hashed build files may be kept by the browser, are sent gzipped when the build wrote a .gz, and index.html is not."""
import base64
import gzip
import hashlib
import re

import pytest

import app as dashboard


@pytest.fixture
def client(tmp_path, monkeypatch):
    assets = tmp_path / "static" / "dist" / "assets"
    assets.mkdir(parents=True)
    (assets / "app-abc123.js").write_text("console.log(1)")
    (assets / "app-abc123.js.gz").write_bytes(gzip.compress(b"console.log(1)"))
    (assets / "font-abc123.woff2").write_bytes(b"wOF2")
    (assets.parent / "index.html").write_text("<!DOCTYPE html>")
    monkeypatch.setattr(dashboard.app, "root_path", str(tmp_path))
    return dashboard.app.test_client()


def test_gzipped_when_accepted(client):
    r = client.get("/assets/app-abc123.js", headers={"Accept-Encoding": "gzip, br"})
    assert r.headers["Content-Encoding"] == "gzip"
    assert "javascript" in r.headers["Content-Type"]
    assert gzip.decompress(r.data) == b"console.log(1)"


def test_plain_when_not_accepted_or_not_compressed(client):
    r = client.get("/assets/app-abc123.js", headers={"Accept-Encoding": "identity"})
    assert "Content-Encoding" not in r.headers and r.data == b"console.log(1)"
    r = client.get("/assets/font-abc123.woff2", headers={"Accept-Encoding": "gzip"})
    assert "Content-Encoding" not in r.headers and r.data == b"wOF2"


def test_assets_are_kept_but_the_page_and_missing_files_are_not(client):
    r = client.get("/assets/app-abc123.js")
    assert r.headers["Cache-Control"] == "private, max-age=31536000, immutable"
    assert r.headers["Vary"] == "Accept-Encoding"
    assert client.get("/").headers["Cache-Control"] == "no-cache"
    gone = client.get("/assets/app-old999.js")
    assert gone.status_code == 404 and "immutable" not in gone.headers.get("Cache-Control", "")


def test_the_offline_page_may_run_its_own_script_and_no_other_page_may(monkeypatch):
    monkeypatch.setattr(dashboard, "CSP_MODE", "enforce")
    client = dashboard.app.test_client()
    html = client.get("/static/fallback.html")
    script = re.search(r"<script>(.*?)</script>", html.get_data(as_text=True), re.S).group(1)
    digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
    assert f"'sha256-{digest}'" in html.headers["Content-Security-Policy"]
    assert "sha256-" not in client.get("/healthz").headers["Content-Security-Policy"]
