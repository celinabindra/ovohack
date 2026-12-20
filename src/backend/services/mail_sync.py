"""Shared manual and background Gmail polling for the workspace owner."""
import logging
import sqlite3
from contextlib import contextmanager
from threading import Event, Thread
from uuid import uuid4

from fastapi import HTTPException

from backend.db import workspace_id

logger = logging.getLogger("backend.mail")
BACKGROUND_SECONDS = 300
ACTIVE_SECONDS = 5


@contextmanager
def claim(db, workspace, scheduled, *, active=False):
    """Lease one mailbox across API processes. Crashed workers release it by expiry."""
    token = uuid4().hex
    with db.connect() as conn:
        binding = conn.execute("""UPDATE mailboxes SET sync_token=?,sync_until=unixepoch()+180,
            next_active=unixepoch()+?
            WHERE workspace=? AND label<>'' AND sync_until<=unixepoch()
            AND (?=0 OR next_sync<=unixepoch()) AND (?=0 OR next_active<=unixepoch()) RETURNING *""",
            (token, ACTIVE_SECONDS, workspace, scheduled, active)).fetchone()
    if not binding:
        if not scheduled and not active:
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
                next_sync=unixepoch()+?,
                next_active=CASE WHEN ? THEN unixepoch()+30 ELSE next_active END,
                sync_error=? WHERE workspace=? AND sync_token=?""",
                (BACKGROUND_SECONDS, bool(error), error, workspace, token))


def poll(mail, stop):
    owners = mail.connections.db.rows("""SELECT u.id,u.email,u.name,m.workspace FROM mailboxes m
        JOIN workspaces w ON w.id=m.workspace JOIN users u ON u.id=w.owner
        WHERE label<>'' AND next_sync<=unixepoch() AND sync_until<=unixepoch()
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
        while not stop.wait(ACTIVE_SECONDS):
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
