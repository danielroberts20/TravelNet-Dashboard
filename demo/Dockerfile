# Demo API for Render (build context: the repository root; see demo/render.yaml).
# Only the files named below enter the image: demo/Dockerfile.dockerignore denies everything else.
FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app.py access_check.py device_sessions.py explain_why.py finance_hub.py finance_pages.py location_hub.py health_hub.py health_pages.py location_ml.py insights.py insights_page.py journal_pages.py correlations.py data_health.py location_track.py status_cards.py today_page.py api_v1.py review_inbox.py plain_errors.py watchdog_page.py write_log.py system_pages.py ./
COPY templates/ ./templates/
# app.py reads the offline page at start, to allow its script in the content policy.
COPY static/fallback.html ./static/
COPY demo/ ./demo/

# The demo database is built into /tmp at start (invented data, nothing to keep), and the app needs no write access
# anywhere else, so run as an unprivileged user.
RUN useradd --system --no-create-home demo && chown -R demo /app
USER demo
ENV DEMO_DB_PATH=/tmp/travel_demo.db DEMO_REBUILD=1 PYTHONUNBUFFERED=1

# ONE worker on purpose: session counters live in memory, so a second worker would not know the first one's sessions.
# gevent still serves ~100 concurrent connections. Render supplies $PORT.
CMD ["sh", "-c", "exec gunicorn demo.demo_app:app --bind 0.0.0.0:${PORT:-10000} --workers 1 --worker-class gevent --worker-connections 100 --timeout 120 --access-logfile - --error-logfile -"]
