"""The Render packaging: no secrets in the blueprint, one worker, and an allow-list that keeps secrets out of the image."""
import fnmatch
import re
from pathlib import Path

import yaml

DEMO = Path(__file__).resolve().parent.parent / "demo"


def blueprint():
    return yaml.safe_load((DEMO / "render.yaml").read_text())["services"][0]


def test_blueprint_is_one_free_docker_service_with_a_health_check():
    svc = blueprint()
    assert (svc["type"], svc["runtime"], svc["plan"]) == ("web", "docker", "free")
    assert svc["healthCheckPath"] == "/healthz"
    assert svc["dockerfilePath"] == "./demo/Dockerfile" and svc["dockerContext"] == "."


def test_blueprint_holds_no_secret_values():
    env = {e["key"]: e for e in blueprint()["envVars"]}
    assert env["TURNSTILE_SECRET"].get("sync") is False and "value" not in env["TURNSTILE_SECRET"]
    assert env["DEMO_SESSION_SECRET"].get("generateValue") is True and "value" not in env["DEMO_SESSION_SECRET"]
    text = (DEMO / "render.yaml").read_text().lower()
    for bad in ("ts.net", "token", "pushcut", "hc-ping", "healthchecks.io", "admin.travelnet"):
        assert bad not in text, bad
    assert env["DEMO_ORIGIN"]["value"].startswith("https://")


def test_dockerfile_runs_one_gevent_worker_as_a_non_root_user():
    text = (DEMO / "Dockerfile").read_text()
    assert re.search(r"--workers 1\b", text) and "--worker-class gevent" in text
    assert re.search(r"^USER demo$", text, re.M)
    assert "demo.demo_app:app" in text and "${PORT" in text


def test_dockerfile_copies_only_allow_listed_paths():
    copies = re.findall(r"^COPY (?:--\S+ )?(\S+)", (DEMO / "Dockerfile").read_text(), re.M)
    patterns = [l.strip() for l in (DEMO / "Dockerfile.dockerignore").read_text().splitlines()
                if l.strip().startswith("!")]
    allowed = [p[1:].rstrip("/*") for p in patterns]
    assert copies and all(any(c.rstrip("/") == a or c.rstrip("/").startswith(a + "/") for a in allowed) for c in copies), copies


def test_ignore_file_denies_by_default_and_blocks_secrets():
    lines = [l.strip() for l in (DEMO / "Dockerfile.dockerignore").read_text().splitlines() if l.strip() and not l.startswith("#")]
    assert lines[0] == "*"                      # everything denied first
    allowed = [l[1:] for l in lines if l.startswith("!")]
    for secret in (".env", ".env.demo", "certs/server.key", "node_modules/x.js", "src/App.jsx", "tests/test_demo_app.py",
                   "static/dist/index.html", "package.json"):
        assert not any(fnmatch.fnmatch(secret, a) for a in allowed), secret
