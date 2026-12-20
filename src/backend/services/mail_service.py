"""Manual intake and owner-selected Gmail conversations."""
import base64
import json
from urllib.parse import quote, urlencode
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request, Response

from backend.gmail import api, conversation_messages, headers, parse_message
from backend.models.email import NewEmail
from backend.models.identity import Result, SkippedPage, SkippedThread
from backend.scam_rules import check_email
from .inquiry_service import now
from .mail_intake import route_new, routine_subject
from .mail_sync import claim

router = APIRouter(prefix="/api/messages")


def file_parts(part):
    body = part.get("body", {})
    if part.get("filename") and (body.get("attachmentId") or "data" in body):
        yield part
    for child in part.get("parts", []):
        yield from file_parts(child)


def attachments(mid, payload):
    for part in file_parts(payload):
        body = part["body"]
        yield dict(name=part["filename"], size=body.get("size", 0),
                   attachmentId=body.get("attachmentId", ""), messageId=mid)


def pages(config, resource, **params):
    while True:
        page = api(config, resource + "?" + urlencode(params))
        yield page
        if not page.get("nextPageToken"):
            return
        params["pageToken"] = page["nextPageToken"]


class MailService:
    def __init__(self, inquiries, roster, connections):
        self.inquiries = inquiries
        self.database = inquiries.database
        self.access = inquiries.access
        self.roster = roster
        self.connections = connections

    def new_record(self, user, email, cid=None):
        address = email["address"].casefold()
        sender = email.get("sender") or address.split("@")[0]
        domain = address.split("@")[-1].split(".")[0]
        record = dict(id=uuid4().hex, source="manual", address=address, sender=sender,
                      brand=email.get("brand") or (domain.title() if domain and domain != "gmail" else sender),
                      subject=email.get("subject") or "(no subject)", message=email["message"],
                      to=email.get("to", ""), recipient=email.get("to", ""), received=email.get("received") or now(),
                      creatorId=user.creatorId if user.personal else cid, unread=True)
        rule = check_email(address, record["subject"], record["message"])
        if rule.risk != "low":
            record.update(risk=" · ".join(rule.reasons) or "Verify sender", riskReasons=rule.reasons)
        return record

    def insert(self, conn, record):
        if record["creatorId"] and record["creatorId"] not in self.inquiries.profiles(conn):
            raise HTTPException(422, "Unknown creator.")
        conn.execute("INSERT INTO messages(id,creator,received,data) VALUES(?,?,?,?)",
                     (record["id"], record["creatorId"], record["received"], json.dumps(record)))
        self.inquiries.pin(conn)

    def add_email(self, user, email: NewEmail):
        self.access.require_admin(user)
        if not email.message.strip():
            raise HTTPException(422, "Enter the inquiry text.")
        record = self.new_record(user, email.model_dump(), email.creatorId)
        with self.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            self.insert(conn, record)
            return self.inquiries.record(conn, record["id"], user).message

    def candidates(self, config, binding):
        selected = binding["label"]
        cursor = binding["cursor"]
        if cursor:
            ids = set()
            try:
                for page in pages(config, "history", startHistoryId=cursor):
                    for change in page.get("history", []):
                        for key in ("messagesAdded", "labelsAdded"):
                            ids.update(event["message"]["threadId"] for event in change.get(key, []))
                return ids, page["historyId"]
            except HTTPException as exc:
                if exc.status_code != 404:
                    raise
        baseline = api(config, "profile")["historyId"]
        query = {"q": "newer_than:30d"} if selected == "INBOX" else {}
        ids = {thread["id"] for page in pages(config, "threads", labelIds=selected, **query)
               for thread in page.get("threads", [])}
        with self.database.connect() as conn:
            ids.update(r[0] for r in conn.execute("SELECT thread FROM mail_threads WHERE mailbox=?", (config["mailbox"],)))
        return ids, baseline

    def sync(self, user, *, stop=None):
        self.access.require_admin(user)
        with claim(self.connections.db, user.workspace, stop is not None) as binding:
            if binding is None:
                return
            config = self.connections.config(user.workspace)
            if config["mailbox"] != binding["address"]:
                raise HTTPException(409, "Mailbox changed. Refresh Settings.")
            ids, cursor = self.candidates(config, binding)
            count = 0
            for thread in ids:
                if stop is not None and stop.is_set():
                    return
                with self.connections.db.connect() as conn:
                    active = conn.execute("""UPDATE mailboxes SET sync_until=unixepoch()+180
                        WHERE workspace=? AND sync_token=?""", (user.workspace, binding["sync_token"]))
                    if not active.rowcount:
                        raise HTTPException(409, "Mailbox settings changed. Sync again.")
                try:
                    count += self.sync_thread(user, config, binding, thread)
                except HTTPException as exc:
                    if exc.status_code != 404:
                        raise
            with self.connections.db.connect() as conn:
                saved = conn.execute("""UPDATE mailboxes SET cursor=?,synced=?
                    WHERE workspace=? AND sync_token=?""", (cursor, now(), user.workspace, binding["sync_token"]))
                if not saved.rowcount:
                    raise HTTPException(409, "Mailbox settings changed. Sync again.")
        return Result(message=f"Synced {count} new message{'s' if count != 1 else ''}.")

    def skip(self, binding, thread, latest):
        with self.connections.db.connect() as conn:
            conn.execute("""INSERT OR REPLACE INTO skipped_threads(workspace,thread,latest)
                SELECT workspace,?,? FROM mailboxes WHERE workspace=? AND sync_token=?""",
                (thread, latest, binding["workspace"], binding["sync_token"]))

    def sync_thread(self, user, config, binding, thread):
        mailbox, label = config["mailbox"], binding["label"]
        path = "threads/" + quote(thread, safe="")
        with self.database.connect() as conn:
            known = conn.thread_owner(mailbox, thread).fetchone()
        if not known:
            params = "?format=metadata&metadataHeaders=Subject" if label == "INBOX" else "?format=minimal"
            metadata = conversation_messages(api(config, path + params)["messages"])
            latest = next((p for p in reversed(metadata) if "SENT" not in p.get("labelIds", [])), None)
            if not latest or not any(label in p.get("labelIds", []) for p in metadata):
                return 0
            if label == "INBOX":
                if self.connections.db.one("SELECT 1 FROM skipped_threads WHERE workspace=? AND thread=? AND latest=?",
                                          user.workspace, thread, latest["id"]):
                    return 0
                if routine_subject(headers(latest).get("subject", "")):
                    self.skip(binding, thread, latest["id"])
                    return 0
        parts = conversation_messages(api(config, path + "?format=full")["messages"])
        route = "inquiry"
        if not known:
            incoming = [p for p in parts if "SENT" not in p.get("labelIds", [])]
            if not incoming or not any(label in p.get("labelIds", []) for p in parts):
                return 0
            latest = incoming[-1]
            current = self.connections.binding(user.workspace)
            if not current or current["sync_token"] != binding["sync_token"]:
                raise HTTPException(409, "Mailbox settings changed. Sync again.")
            route = route_new(parse_message(latest), latest, curated=label != "INBOX", ai=bool(current["ai_sort"]))
            if route == "ignore":
                self.skip(binding, thread, latest["id"])
                return 0
        count = self.ingest(user, mailbox, thread, parts, label=label, route=route, token=binding["sync_token"])
        if not known and count:
            with self.connections.db.connect() as conn:
                conn.execute("DELETE FROM skipped_threads WHERE workspace=? AND thread=?", (user.workspace, thread))
        return count

    def skipped(self, user, before):
        self.access.require_admin(user)
        config = self.connections.config(user.workspace)
        rows = self.connections.db.rows("""SELECT id,thread,latest FROM skipped_threads
            WHERE workspace=? AND (?=0 OR id<?) ORDER BY id DESC LIMIT 11""", user.workspace, before, before)
        threads = []
        for row in rows[:10]:
            try:
                parts = api(config, "threads/" + quote(row["thread"], safe="") +
                            "?format=metadata&metadataHeaders=Subject&metadataHeaders=From")["messages"]
            except HTTPException as exc:
                if exc.status_code == 404:
                    continue
                raise
            part = next((p for p in conversation_messages(parts) if p["id"] == row["latest"]), None)
            if part:
                fields = headers(part)
                threads.append(SkippedThread(id=row["id"], subject=fields.get("subject") or "(no subject)",
                                             sender=fields.get("from", "")))
        return SkippedPage(threads=threads, before=rows[9]["id"] if len(rows) > 10 else None)

    def restore(self, user, item):
        self.access.require_admin(user)
        with claim(self.connections.db, user.workspace, False, restoring=True) as binding:
            row = self.connections.db.one("SELECT thread FROM skipped_threads WHERE workspace=? AND id=?",
                                          user.workspace, item)
            if not row:
                raise HTTPException(404, "Skipped conversation unavailable.")
            config = self.connections.config(user.workspace)
            parts = api(config, "threads/" + quote(row["thread"], safe="") + "?format=full")["messages"]
            count = self.ingest(user, binding["address"], row["thread"], parts, restore=True,
                                token=binding["sync_token"])
            if not count:
                raise HTTPException(409, "This conversation is no longer available for import.")
            with self.connections.db.connect() as conn:
                conn.execute("DELETE FROM skipped_threads WHERE workspace=? AND id=?", (user.workspace, item))
        return Result(message="Conversation imported.")

    @staticmethod
    def seen(inquiry):
        message, state = inquiry.message, inquiry.state
        return {message["original"], *(p["id"] for p in message.get("history", [])),
                *(p["id"] for p in state.get("inbound", [])),
                *(p.get("providerId") for p in state.get("sent", []))}

    def ingest(self, user, mailbox, thread, parts, *, label=None, expected=None,
               route="inquiry", restore=False, token=None):
        parts = conversation_messages(parts)
        with self.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            current = self.connections.binding(user.workspace)
            if (not current or current["address"] != mailbox or (label and label != current["label"])
                    or (token and current["sync_token"] != token)):
                raise HTTPException(409, "Mailbox settings changed. Sync again.")
            bound = conn.thread_owner(mailbox, thread).fetchone()
            count = 0
            if expected and (not bound or bound[0] != expected):
                raise HTTPException(409, "Thread mismatch.")
            if bound:
                uid = bound[0]
            else:
                if not restore and not any(label in p.get("labelIds", []) for p in parts):
                    return 0
                root = next((p for p in parts if "SENT" not in p.get("labelIds", [])), None)
                if not root:
                    return 0
                email = parse_message(root)
                creator = self.roster.assign(email["to"]) if route == "inquiry" else None
                record = self.new_record(user, email, creator["id"] if creator else None)
                if route == "spam":
                    record["kind"] = "Spam"
                elif route == "review":
                    record["status"] = "Needs review"
                record.update(source="gmail", mailbox=mailbox, threadId=thread, original=root["id"],
                              cc=headers(root).get("cc", ""), files=list(attachments(root["id"], root["payload"])))
                self.insert(conn, record)
                uid = record["id"]
                conn.bind_thread(mailbox, thread, uid)
                count += 1
            inquiry = self.inquiries.record(conn, uid, user)
            original_time = next((int(p.get("internalDate", 0)) for p in parts
                                  if p["id"] == inquiry.message["original"]), 0)
            seen = self.seen(inquiry)
            revision = inquiry.state.get("revision", 0)
            for part in parts:
                if part["id"] in seen:
                    continue
                email = parse_message(part)
                item = dict(id=part["id"], sender=email["sender"], address=email["address"],
                            message=email["message"] or "[No message text]", sentAt=email["received"],
                            recipient=email["to"], cc=headers(part).get("cc", ""),
                            files=list(attachments(part["id"], part["payload"])))
                if "SENT" in part.get("labelIds", []):
                    inquiry.message.setdefault("history", []).append(dict(item, outgoing=True))
                    conn.update_message(json.dumps(inquiry.message), uid)
                    if int(part.get("internalDate", 0)) < original_time:
                        count += 1
                        continue
                    change = {"outgoing": item["id"]}
                else:
                    rule = check_email(item["address"], email["subject"], item["message"])
                    if rule.risk != "low" or item["address"] != inquiry.message["address"]:
                        item["risk"] = " · ".join(rule.reasons) or "Check the new sender on this thread."
                    change = {"inbound": item}
                result = self.inquiries.transition(conn, uid, dict(commandId=uuid4().hex,
                                                    expectedRevision=revision, **change), user)
                revision = result["revision"]
                count += 1
            return count

    def download(self, user, uid, mid, index):
        with self.database.connect() as conn:
            inquiry = self.inquiries.record(conn, uid, user)
        message = inquiry.message
        parts = [message, *message.get("history", []), *inquiry.state.get("inbound", [])]
        files = [f for p in parts for f in p.get("files", []) if f["messageId"] == mid]
        if not 0 <= index < len(files):
            raise HTTPException(404, "Attachment unavailable.")
        file = files[index]
        config = self.connections.config(user.workspace, message)
        path = "messages/" + quote(mid, safe="")
        if file["attachmentId"]:
            data = api(config, path + "/attachments/" + quote(file["attachmentId"], safe=""))
        else:
            # Gmail embeds small files in the immutable message instead of assigning an attachment ID.
            original = api(config, path + "?format=full")
            parts = list(file_parts(original["payload"]))
            if (original["id"] != mid or index >= len(parts) or parts[index]["filename"] != file["name"]
                    or "data" not in parts[index]["body"]):
                raise HTTPException(404, "Attachment unavailable.")
            data = parts[index]["body"]
        return Response(base64.urlsafe_b64decode(data["data"] + "=="), media_type="application/octet-stream",
                        headers={"Content-Disposition": "attachment; filename*=UTF-8''" + quote(file["name"], safe=""),
                                 "X-Content-Type-Options": "nosniff"})


@router.get("/{uid}/attachments/{mid}/{index}")
def download(request: Request, uid: str, mid: str, index: int) -> Response:
    return request.app.state.services.mail.download(request.state.user, uid, mid, index)
