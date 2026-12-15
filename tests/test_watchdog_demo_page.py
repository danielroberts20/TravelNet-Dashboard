"""The Watchdog demo page generator only reads the Watchdog's web files and changes the paths, adds the shim and a banner."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "demo" / "watchdog"))
import make_demo_page as gen  # noqa: E402

HTML = """<!DOCTYPE html>
<html><head><link rel="stylesheet" href="/web/app.css"></head><body><h1>Watchdog</h1>
<script src="/web/app.js"></script></body></html>"""


def test_paths_shim_and_banner_are_the_only_changes():
    page = gen.build_page(HTML, "commit abc1234")
    assert "commit abc1234" in page and "Demo page: invented data" in page
    assert page.index("/watchdog/shim.js") < page.index("/watchdog/app.js")   # the shim must load first
    assert "/web/" not in page


def test_no_inline_script_is_added():
    page = gen.build_page(HTML, "x")
    assert page.count("<script") == 2 and all("src=" in line for line in page.splitlines() if "<script" in line)


def test_refuses_an_unexpected_layout():
    with pytest.raises(SystemExit):
        gen.build_page("<html><body></body></html>", "y")
    with pytest.raises(SystemExit):
        gen.build_page(HTML.replace("<body>", "<body class='x'>"), "y")


def test_committed_page_matches_the_generator_shape():
    here = Path(gen.HERE)
    page = (here / "index.html").read_text()
    assert page.count(gen.BANNER) == 1 and "/watchdog/shim.js" in page and "/web/" not in page
    for name in ("app.css", "app.js", "shim.js"):
        assert (here / name).is_file()
