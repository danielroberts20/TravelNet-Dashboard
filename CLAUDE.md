@CONTEXT.md

# CLAUDE.md — Dashboard (public-safe)

The line above loads this repository's `CONTEXT.md` automatically: working agreements, production safety, privacy and the
docs rule. The rules below are specific to the Dashboard. This is a public repository: never put secrets, private
addresses or private hostnames in it.

## What this repo is
A Flask app (`app.py`) serving a React/Vite frontend (`src/`), plus the read-only public demo (`demo/`). The real console
runs in a container on the TravelNet Pi with this folder bind-mounted: what is checked out is what runs.

## Rules that matter here
1. **Docs first and last.** Read the docs for the page or route you change (the Dashboard section of the private docs repo:
   `guides/pages.md`, `reference/endpoints.md`, `reference/frontend.md`) before changing it, and open a docs PR with the
   code PR. Say which pages changed in the PR text.
2. **A frontend change needs a build.** `npm run build` in this folder, then restart the dashboard container. Do not run the
   full build on the production Pi without the owner's say-so (it is heavy); CI builds it. Locally, syntax-check changed
   JSX with the bundler's parser and run `node --test tests/js/`.
3. **Python tests** need only Flask, flask-cors, requests, psutil, pyyaml, croniter and pytest. Use a small scratch virtualenv:
   never install the full requirements or run a heavy suite on the production Pi. Run `pytest` from the repo root.
4. **The demo.** Every new GET route must be classified on the demo allow-list (`ALLOWED_GET` in `demo/demo_app.py`) or
   `tests/test_demo_app.py` fails. Writes are refused by design; do not add to `ALLOWED_POST` without a reason. The demo holds
   no secrets and never contacts another service (`demo/upstream.py` fakes them). Invent data; never copy real data into
   fixtures.
5. **TravelNet schema changes** (a new table, view or column): regenerate `demo/schema.sql` and run the D11 drift check once
   TravelNet has been rebuilt (the procedure is on the Dashboard operations page of the docs).
6. **Writes go through TravelNet's API.** The Dashboard mounts the data read-only. A new write needs a TravelNet route, a proxy
   route here that forwards only the fields you expect, and a test.
7. **Keep the runtime checkout on `main`.** Do not switch branches in the live folder; use a separate worktree for branch work,
   `git pull` before a rebuild, and verify what is actually running afterwards.
8. **Working style:** explain and wait for "go"; wait for "commit and open PR" and for "merge"; check CI before merging.
