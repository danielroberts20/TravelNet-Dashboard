"""The Watchdog demo page generator reads the page with ast (never imports server.py) and only adds the shim and banner."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "demo" / "watchdog"))
import make_demo_page as gen  # noqa: E402

SERVER = '''import os
os.system("echo this must never run")
_DASHBOARD_HTML = """<!DOCTYPE html>
<html><head><title>Watchdog</title></head><body><script>var s='a\\\\nb';fetch('/status')</script></body></html>"""
'''


def test_extracts_without_executing_server_py():
    html = gen.extract_html(SERVER)
    assert html.startswith("<!DOCTYPE html>") and "fetch('/status')" in html


def test_only_shim_and_banner_are_added():
    html = gen.extract_html(SERVER)
    page = gen.build_page(html, "/*SHIM*/", "abc1234")
    assert "/*SHIM*/" in page and "Demo page: invented data" in page and "abc1234" in page
    stripped = page.replace("<head>\n<script>\n/*SHIM*/\n</script>", "<head>").replace(f"<body>\n{gen.BANNER}", "<body>")
    assert stripped.split("-->\n", 1)[1] == html


def test_refuses_an_unexpected_layout():
    with pytest.raises(SystemExit):
        gen.build_page("<html></html>", "x", "y")
    with pytest.raises(SystemExit):
        gen.extract_html("x = 1")


def test_committed_page_matches_the_generator_output_shape():
    page = (Path(gen.HERE) / "index.html").read_text()
    shim = (Path(gen.HERE) / "shim.js").read_text()
    assert shim in page and page.count(gen.BANNER) == 1
