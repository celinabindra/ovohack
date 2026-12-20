"""Manual intake and owner-selected Gmail conversations."""
import base64
import json
from urllib.parse import quote, urlencode
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request, Response

from backend.gmail import api, conversation_messages, headers, parse_message
from backend.models.email import NewEmail
from backend.models.identity import Result
from backend.scam_rules import check_email
from .inquiry_service import now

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
        ids = {thread["id"] for page in pages(config, "threads", labelIds=selected)
               for thread in page.get("threads", [])}
        with self.database.connect() as conn:
            ids.update(r[0] for r in conn.execute("SELECT thread FROM mail_threads WHERE mailbox=?", (config["mailbox"],)))
        return ids, baseline

    def sync(self, user):
        self.access.require_admin(user)
        binding = self.connections.binding(user.workspace)
        if not binding or not binding["label"]:
            raise HTTPException(409, "Choose which Gmail label to import first.")
        config = self.connections.config(user.workspace)
        if config["mailbox"] != binding["address"]:
            raise HTTPException(409, "Mailbox changed. Refresh Settings.")
        ids, cursor = self.candidates(config, binding)
        count = 0
        for thread in ids:
            path = "threads/" + quote(thread, safe="")
            with self.database.connect() as conn:
                known = conn.thread_owner(config["mailbox"], thread).fetchone()
            try:
                if not known:
                    metadata = api(config, path + "?format=minimal")
                    if not any(binding["label"] in p.get("labelIds", []) for p in metadata["messages"]):
                        continue
                parts = api(config, path + "?format=full")["messages"]
            except HTTPException as exc:
                if exc.status_code == 404:
                    continue
                raise
            count += self.ingest(user, config["mailbox"], thread, parts, label=binding["label"])
        with self.connections.db.connect() as conn:
            conn.execute("""UPDATE mailboxes SET cursor=?,synced=? WHERE workspace=? AND secret=?
                            AND label=? AND cursor IS ?""",
                         (cursor, now(), user.workspace, binding["secret"], binding["label"], binding["cursor"]))
        return Result(message=f"Synced {count} new message{'s' if count != 1 else ''}.")

    @staticmethod
    def seen(inquiry):
        message, state = inquiry.message, inquiry.state
        return {message["original"], *(p["id"] for p in message.get("history", [])),
                *(p["id"] for p in state.get("inbound", [])),
                *(p.get("providerId") for p in state.get("sent", []))}

    def ingest(self, user, mailbox, thread, parts, *, label=None, expected=None):
        parts = conversation_messages(parts)
        with self.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            current = self.connections.binding(user.workspace)
            if not current or current["address"] != mailbox or (label and label != current["label"]):
                raise HTTPException(409, "Mailbox settings changed. Sync again.")
            bound = conn.thread_owner(mailbox, thread).fetchone()
            count = 0
            if expected and (not bound or bound[0] != expected):
                raise HTTPException(409, "Thread mismatch.")
            if bound:
                uid = bound[0]
            else:
                if not label or not any(label in p.get("labelIds", []) for p in parts):
                    return 0
                root = next((p for p in parts if "SENT" not in p.get("labelIds", [])), None)
                if not root:
                    return 0
                email = parse_message(root)
                creator = self.roster.assign(email["to"])
                record = self.new_record(user, email, creator["id"] if creator else None)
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
