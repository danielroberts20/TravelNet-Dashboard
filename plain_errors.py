"""Short, plain error messages for the browser. The full error goes to the container log instead."""
import logging
import sqlite3

import requests

log = logging.getLogger("dashboard")


def plain(e: Exception) -> str:
    """Log an exception in full and return a message that is safe and useful to show."""
    log.error("Request failed: %s: %s", type(e).__name__, e)
    if isinstance(e, requests.Timeout):
        return "The service took too long to answer"
    if isinstance(e, requests.HTTPError) and e.response is not None:
        return f"The service answered with an error ({e.response.status_code})"
    if isinstance(e, requests.exceptions.InvalidJSONError):
        return "The service sent an answer that could not be read"
    if isinstance(e, requests.RequestException):
        return "The service could not be reached"
    if isinstance(e, sqlite3.Error):
        return "The database query took too long" if "interrupted" in str(e) else "The database could not be read"
    if isinstance(e, OSError):
        return "A file could not be read or written on the server"
    return "Something went wrong on the server"


def upstream_message(resp) -> str:
    """The message another service wrote for people (its "detail" or "error" text), else only its status code."""
    try:
        body = resp.json()
    except ValueError:
        body = None
    message = (body.get("detail") or body.get("error")) if isinstance(body, dict) else None
    if isinstance(message, str) and resp.status_code < 500:
        return message
    log.error("Service answered %s: %s", resp.status_code, (resp.text or "")[:500])
    return f"The service answered with an error ({resp.status_code})"
