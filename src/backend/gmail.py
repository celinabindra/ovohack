"""Explicit Gmail thread bindings. No network calls until the user requests sync or delivery."""

import base64
import json
import os
from datetime import UTC, datetime
from email.message import EmailMessage
from email.utils import parseaddr
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, urlopen

from fastapi import HTTPException


class Rejected(Exception):
    """The provider returned a definitive rejection."""


def binding(workspace, uid):
    if not json.loads(os.getenv("OVOHACK_ACCOUNTS", "{}")):
        return None
    return json.loads(os.getenv("OVOHACK_GMAIL", "{}")).get(workspace, {}).get(uid)


def enabled():
    return os.getenv("OVOHACK_DELIVERY") == "gmail" and bool(
        json.loads(os.getenv("OVOHACK_ACCOUNTS", "{}"))
    )


def api(config, path, body=None):
    request = Request(
        "https://gmail.googleapis.com/gmail/v1/users/me/" + path,
        headers={
            "Authorization": "Bearer " + config["token"],
            "Content-Type": "application/json",
        },
        data=json.dumps(body).encode() if body else None,
    )
    try:
        with urlopen(request, timeout=15) as response:
            return json.load(response)
    except HTTPError as exc:
        if body and exc.code in (400, 401, 403, 404, 413, 422, 429):
            raise Rejected() from exc
        raise HTTPException(502, "Gmail request failed. Check mailbox access.") from exc
    except (OSError, ValueError) as exc:
        raise HTTPException(502, "Could not confirm Gmail response") from exc


def headers(part):
    return {h["name"].lower(): h["value"] for h in part["payload"]["headers"]}


def thread(config, message):
    if (
        api(config, "profile")["emailAddress"].casefold()
        != config["mailbox"].casefold()
    ):
        raise HTTPException(409, "Mailbox identity mismatch")
    messages = api(
        config, "threads/" + quote(config["thread"], safe="") + "?format=full"
    )["messages"]
    start = next(
        (i for i, m in enumerate(messages) if m["id"] == config["original"]), None
    )
    if start is None:
        raise HTTPException(409, "Original message is missing")
    root = headers(messages[start])
    if (
        parseaddr(root["from"])[1].casefold() != message["address"].casefold()
        or root["subject"] != message["subject"]
        or "message-id" not in root
    ):
        raise HTTPException(409, "Original message does not match this inquiry")
    return messages[start:]


def body(payload):
    if payload.get("filename"):
        return ""
    if payload.get("mimeType") == "text/plain":
        data = payload.get("body", {}).get("data", "")
        return (
            base64.urlsafe_b64decode(data + "==")
            .decode("utf-8", errors="replace")
            .strip()
        )
    return "\n".join(filter(None, (body(p) for p in payload.get("parts", []))))


def incoming(parts, message, state):
    seen = {m["id"] for m in state.get("inbound", [])}
    for part in parts[1:]:
        if (
            "SENT" in part["labelIds"]
            or "DRAFT" in part["labelIds"]
            or part["id"] in seen
        ):
            continue
        envelope = headers(part)
        if parseaddr(envelope["from"])[1].casefold() != message["address"].casefold():
            raise HTTPException(
                409, "Thread sender changed. Inspect the mailbox before replying."
            )
        text = body(part["payload"])
        if not text:
            raise HTTPException(
                409, "Open this message in Gmail. Plain text is unavailable."
            )
        yield {
            "id": part["id"],
            "message": text,
            "recipient": envelope.get("to", ""),
            "cc": envelope.get("cc", ""),
            "sentAt": datetime.fromtimestamp(
                int(part["internalDate"]) / 1000, UTC
            ).isoformat(),
        }


def prepare(item, subject, parts, identifier):
    mail = EmailMessage()
    for key in ("from", "to", "cc", "bcc"):
        if item.get(key):
            mail[key.title()] = item[key]
    mail["Subject"] = subject
    mail["Message-ID"] = identifier
    refs = [
        headers(m)["message-id"]
        for m in parts
        if "message-id" in headers(m) and "DRAFT" not in m["labelIds"]
    ]
    mail["In-Reply-To"] = refs[-1]
    mail["References"] = " ".join(refs)
    mail.set_content(item["text"])
    if item.get("html"):
        mail.add_alternative(item["html"], subtype="html")
    return base64.urlsafe_b64encode(mail.as_bytes()).decode("ascii")


def deliver(config, raw):
    return api(config, "messages/send", {"threadId": config["thread"], "raw": raw})[
        "id"
    ]


def lookup(config, identifier):
    result = api(
        config,
        "messages?q=" + quote("in:sent rfc822msgid:" + identifier.strip("<>"), safe=""),
    )
    return next(
        (
            m["id"]
            for m in result.get("messages", [])
            if m["threadId"] == config["thread"]
        ),
        None,
    )
