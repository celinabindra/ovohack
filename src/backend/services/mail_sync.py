"""Shared manual and background Gmail polling for the workspace owner."""
import logging
import sqlite3
from contextlib import contextmanager
from threading import Event, Thread
from uuid import uuid4

from fastapi import HTTPException

from backend.db import workspace_id

logger = logging.getLogger("backend.mail")
POLL_SECONDS = 300


@contextmanager
def claim(db, workspace, scheduled, *, restoring=False):
    """Lease one mailbox across API processes. Crashed workers release it by expiry."""
    token = uuid4().hex
    with db.connect() as conn:
        binding = conn.execute("""UPDATE mailboxes SET sync_token=?,sync_until=unixepoch()+180
            WHERE workspace=? AND label<>'' AND sync_until<=unixepoch()
            AND (?=0 OR (automatic=1 AND next_sync<=unixepoch())) RETURNING *""",
            (token, workspace, scheduled)).fetchone()
    if not binding:
        if not scheduled:
            raise HTTPException(409, "Choose a Gmail source or wait for the current sync to finish.")
        yield None
        return

    error = ""
    try:
        yield binding
    except Exception as exc:
        error = "Sync failed. Check the connection and try again."
        if isinstance(exc, HTTPException) and exc.status_code == 409:
            error = exc.detail
        raise
    finally:
        with db.connect() as conn:
            conn.execute("""UPDATE mailboxes SET sync_token=NULL,sync_until=0,
                next_sync=CASE WHEN ? THEN next_sync ELSE unixepoch()+? END,
                sync_error=CASE WHEN ? THEN sync_error ELSE ? END WHERE workspace=? AND sync_token=?""",
                (restoring, POLL_SECONDS, restoring, error, workspace, token))


def poll(mail, stop):
    owners = mail.connections.db.rows("""SELECT u.id,u.email,u.name,m.workspace FROM mailboxes m
        JOIN workspaces w ON w.id=m.workspace JOIN users u ON u.id=w.owner
        WHERE automatic=1 AND label<>'' AND next_sync<=unixepoch() AND sync_until<=unixepoch()
        ORDER BY next_sync""")
    for owner in owners:
        if stop.is_set():
            break
        token = workspace_id.set(owner["workspace"])
        try:
            user = mail.access.resolve(owner, owner["workspace"])
            mail.sync(user, stop=stop)
        except HTTPException as exc:
            logger.warning("Mailbox sync failed (HTTP %d)", exc.status_code)
        except Exception as exc:
            logger.error("Mailbox sync failed (%s)", type(exc).__name__)
        finally:
            workspace_id.reset(token)


@contextmanager
def background_sync(mail):
    stop = Event()

    def run():
        while not stop.wait(10):
            try:
                poll(mail, stop)
            except sqlite3.Error:
                logger.warning("Mailbox schedule unavailable. Retrying.")

    worker = Thread(target=run, name="gmail-sync", daemon=True)
    worker.start()
    try:
        yield
    finally:
        stop.set()
        worker.join(timeout=1)
