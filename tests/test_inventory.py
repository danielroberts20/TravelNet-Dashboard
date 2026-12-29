"""Every page and feature listed in inventory.yml still exists.

Reads the web app's source and the Flask route table; nothing is built or started.
"""
import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
INVENTORY = yaml.safe_load((ROOT / "tests" / "inventory.yml").read_text())
FEATURES = INVENTORY["features"]


def web_source() -> str:
    """The source of every file reachable by imports from main.jsx, without comments.

    A component left on disk but no longer used by any page does not count.
    """
    todo, seen = [SRC / "main.jsx"], {}
    while todo:
        path = todo.pop()
        if path in seen:
            continue
        text = re.sub(r"/\*.*?\*/|(?<![:\\\w'\"`])//[^\n]*", "", path.read_text(), flags=re.S)
        seen[path] = text
        for target in re.findall(r"""(?:\bfrom\s+|\bimport\s*\(?\s*)['"](\.[^'"]+)['"]""", text):
            base = (path.parent / target).resolve()
            for found in (base, base.with_name(base.name + ".js"), base.with_name(base.name + ".jsx")):
                if found.is_file() and found.suffix in (".js", ".jsx"):
                    todo.append(found)
                    break
    return "\n".join(seen.values())


WEB = web_source()


def server_routes() -> set[str]:
    import app
    return {f"{method} {rule.rule}" for rule in app.app.url_map.iter_rules() if rule.endpoint != "static"
            for method in rule.methods - {"HEAD", "OPTIONS"}}


def listed_routes() -> set[str]:
    return {route for feature in FEATURES for route in feature.get("routes", [])} | set(INVENTORY["not_called"])


def shape(path: str) -> str:
    """One form for a server rule and for an address in the source: every variable part is '*'."""
    path = path.split("?")[0]
    return re.sub(r"<[^>]+>|\$\{[^}]*\}?", "*", path)


def test_every_listed_route_still_exists():
    missing = listed_routes() - server_routes()
    assert not missing, f"server routes gone: {sorted(missing)}"


def test_every_server_route_is_listed():
    new = server_routes() - listed_routes()
    assert not new, f"add these to a feature in tests/inventory.yml: {sorted(new)}"


def test_the_web_app_still_calls_each_feature_route():
    called = {shape(address) for address in re.findall(r"""['"`](?:\$\{API_BASE\})?(/[\w\-./]*(?:\$\{[^}]*\}[\w\-./]*)*)""", WEB)}
    missing = []
    for feature in FEATURES:
        for route in feature.get("routes", []):
            if route in INVENTORY["not_called"]:
                continue
            want = shape(route.split(" ", 1)[1])
            # An action name can be built at run time (".../${id}/${action}"); the feature's marks cover those.
            built = want.rsplit("/", 1)[0] + "/*"
            if want not in called and not (built in called and built.endswith("*/*") and feature.get("marks")):
                missing.append(f"{feature['page']}: {route}")
    assert not missing, "the web app no longer calls:\n" + "\n".join(missing)


def test_every_feature_mark_is_still_in_the_web_app():
    missing = [f"{f['page']} ({f['name']}): {mark}" for f in FEATURES for mark in f.get("marks", []) if mark not in WEB]
    assert not missing, "gone from the web app:\n" + "\n".join(missing)


def test_feature_files_still_exist():
    missing = [name for f in FEATURES for name in f.get("files", []) if not (ROOT / name).is_file()]
    assert not missing, f"files gone: {missing}"


def test_every_web_address_still_opens():
    patterns = []
    for path in re.findall(r"""<Route\s+path=["']([^"']+)["']""", WEB):
        regex = re.sub(r"/:\w+\?", "(/[^/]+)?", path)
        regex = re.sub(r":\w+", "[^/]+", regex)
        if "*" not in path:
            patterns.append(re.compile(regex))
    missing = [a for a in INVENTORY["addresses"] if not any(p.fullmatch(re.sub(r":\w+", "x", a)) for p in patterns)]
    assert not missing, f"web addresses that no longer open: {missing}"

    # A hub tab is one route with a variable part, so its tab keys are checked on their own.
    # An address with a route of its own (a redirect from a tab that moved) is not a tab any more.
    own = set(re.findall(r"""<Route\s+path=["']([^"']+)["']""", WEB))
    tabs = {a.split("/")[2] for a in INVENTORY["addresses"]
            if a.count("/") == 2 and a not in own and not a.startswith(("/db/", "/system/"))}
    gone = [t for t in sorted(tabs) if not re.search(rf"""['"]{t}['"]""", WEB)]
    assert not gone, f"hub tabs gone: {gone}"
