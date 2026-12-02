#!/usr/bin/env bash
# Build the demo image, run it, and check it behaves like the deployed service. Used by CI and runnable by hand:
#   scripts/demo-smoke.sh            (needs docker and curl)
set -euo pipefail
cd "$(dirname "$0")/.."
IMAGE=tn-demo-smoke NAME=tn-demo-smoke PORT=${PORT:-18000}
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker build -q -f demo/Dockerfile -t "$IMAGE" .
cleanup
docker run -d --name "$NAME" --memory 256m -p "127.0.0.1:$PORT:10000" \
  -e DEMO_ORIGIN="http://localhost:$PORT" -e DEMO_ALLOW_NO_CAPTCHA=1 -e DEMO_INSECURE_COOKIE=1 "$IMAGE" >/dev/null

B="http://127.0.0.1:$PORT"
for i in $(seq 1 40); do curl -sf "$B/healthz" >/dev/null && break; sleep 1; done
curl -sf "$B/healthz" | grep -qx ok || { docker logs "$NAME"; echo "FAIL: /healthz"; exit 1; }

JAR=$(mktemp); H=(-H "Origin: http://localhost:$PORT" -H "X-Requested-With: XMLHttpRequest")
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
[ "$(code "$B/api/overview")" = 401 ] || { echo "FAIL: no-session request was not refused"; exit 1; }
curl -sf -c "$JAR" "${H[@]}" -H 'Content-Type: application/json' -d '{"turnstile":"x"}' "$B/demo/start" | grep -q '"active":true' || { echo "FAIL: /demo/start"; exit 1; }
[ "$(code -b "$JAR" "${H[@]}" "$B/api/overview")" = 200 ] || { echo "FAIL: overview with a session"; exit 1; }
[ "$(code -b "$JAR" "${H[@]}" -X POST -H 'Content-Type: application/json' -d '{}' "$B/api/restart")" = 403 ] || { echo "FAIL: write was not refused"; exit 1; }
echo "demo image smoke test passed"
