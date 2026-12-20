"""Read-only Gmail inbox import and explicitly bound thread sync and delivery."""

import base64
import html
import json
import os
import re
from datetime import UTC, datetime
from email.message import EmailMessage
from email.utils import parseaddr, parsedate_to_datetime
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, urlopen

from fastapi import HTTPException

from backend import db
from backend.scam_rules import check_email
from backend.services import roster_service


class Rejected(Exception):
    """The provider returned a definitive rejection."""


def binding(workspace, uid):
    if not json.loads(os.getenv("OVOHACK_ACCOUNTS", "{}")):
        return None
    return json.loads(os.getenv("OVOHACK_GMAIL", "{}")).get(workspace, {}).get(uid)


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


# Read-only mailbox connected by scripts/gmail_connect.py.
SCOPES = ["https://www.googleapis.com/auth/gmail.readonly"]
DATA = db.ROOT / "data"
CLIENT_FILE = DATA / "gmail_credentials.json"
TOKEN_FILE = DATA / "gmail_token.json"
DEFAULT_QUERY = "in:inbox newer_than:30d"

MONEY = re.compile(r"\$\s?([\d,]+(?:\.\d+)?)\s*(k)?\b", re.IGNORECASE)


class GmailNotConnected(Exception):
    pass


def load_credentials(token_file: Path = TOKEN_FILE):
    """Return saved credentials, refreshing them if they expired."""
    if not token_file.exists():
        raise GmailNotConnected("Run python scripts/gmail_connect.py first.")

    from google.auth.transport.requests import Request
    from google.oauth2.credentials import Credentials

    creds = Credentials.from_authorized_user_file(str(token_file), SCOPES)
    if not creds.valid:
        if creds.expired and creds.refresh_token:
            creds.refresh(Request())
            token_file.write_text(creds.to_json())
        else:
            raise GmailNotConnected("Gmail sign-in expired. Run python scripts/gmail_connect.py again.")
    return creds


def build_service(creds=None):
    creds = creds or load_credentials()
    from googleapiclient.discovery import build

    return build("gmail", "v1", credentials=creds, cache_discovery=False)


def _decode(data: str) -> str:
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)).decode("utf-8", errors="replace")


def _strip_html(text: str) -> str:
    text = re.sub(r"(?is)<(script|style).*?</\1>", " ", text)
    text = re.sub(r"(?i)<br\s*/?>|</p>|</div>", "\n", text)
    text = html.unescape(re.sub(r"<[^>]+>", " ", text))
    return re.sub(r"[ \t]+", " ", re.sub(r"\n\s*\n+", "\n\n", text)).strip()


def _body(payload: dict) -> str:
    """Prefer the plain-text part. Fall back to HTML with the tags removed."""
    plain, rich = [], []

    def walk(part: dict) -> None:
        mime = part.get("mimeType", "")
        data = part.get("body", {}).get("data")
        if data and mime == "text/plain":
            plain.append(_decode(data))
        elif data and mime == "text/html":
            rich.append(_decode(data))
        for child in part.get("parts", []) or []:
            walk(child)

    walk(payload)
    if plain:
        return "\n".join(plain).strip()
    return _strip_html("\n".join(rich))


def parse_message(message: dict) -> dict:
    """Turn a Gmail API message (format=full) into plain fields."""
    payload = message.get("payload", {})
    headers = {h["name"].lower(): h["value"] for h in payload.get("headers", [])}
    name, address = parseaddr(headers.get("from", ""))
    try:
        received = parsedate_to_datetime(headers["date"]).astimezone(UTC)
    except (KeyError, TypeError, ValueError):
        millis = int(message.get("internalDate", "0"))
        received = datetime.fromtimestamp(millis / 1000, tz=UTC)
    return {
        "gmail_id": message["id"],
        "thread_id": message.get("threadId"),
        "sender": name or address.split("@")[0],
        "address": address.lower(),
        "to": headers.get("to", "") or headers.get("delivered-to", ""),
        "subject": headers.get("subject", "(no subject)"),
        "message": _body(payload) or message.get("snippet", ""),
        "received": received.strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


def _brand(email: dict) -> str:
    domain = email["address"].split("@")[-1].split(".")[0] if "@" in email["address"] else ""
    return domain.replace("-", " ").title() or email["sender"] or "Unknown brand"


def to_inbox_message(email: dict, roster=roster_service) -> dict:
    """Build an inbox record. AI analysis fills in the deal details later."""
    rule = check_email(email["address"], email["subject"], email["message"])
    fee = MONEY.search(email["message"])
    amount = None
    if fee:
        amount = float(fee.group(1).replace(",", "")) * (1000 if fee.group(2) else 1)
    creator = roster.assign(email.get("to", ""), email["subject"], email["message"])
    record = {
        "id": f"gmail-{email['gmail_id']}",
        "source": "gmail",
        "brand": _brand(email),
        "sender": email["sender"],
        "address": email["address"],
        "subject": email["subject"],
        "message": email["message"],
        "to": email.get("to", ""),
        "creatorId": creator["id"] if creator else None,
        "managed": bool(creator and creator.get("managedBy")),
        "received": email["received"],
        "unread": True,
        "fee": f"${amount:,.0f}" if amount else "",
        "work": "",
        "date": "",
        "rights": "",
        "status": "Needs review" if rule.risk == "high" else "Priority",
        "reply": "",
        "kind": "Sponsorship",
        "analyzed": False,
    }
    if rule.risk != "low":
        record["risk"] = rule.reasons[0]
        record["riskReasons"] = rule.reasons
    return record


class GmailAdapter:
    """Mailbox operations shared by import, inquiry display and delivery."""

    Rejected = Rejected
    GmailNotConnected = GmailNotConnected

    def __init__(self, database: db.Database, roster: roster_service.RosterService):
        self.database = database
        self.roster = roster

    @staticmethod
    def enabled():
        return os.getenv("OVOHACK_DELIVERY") == "gmail" and bool(
            json.loads(os.getenv("OVOHACK_ACCOUNTS", "{}"))
        )

    @staticmethod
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

    @staticmethod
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

    @staticmethod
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

    @staticmethod
    def deliver(config, raw):
        return api(config, "messages/send", {"threadId": config["thread"], "raw": raw})[
            "id"
        ]

    @staticmethod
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

    @staticmethod
    def status(token_file: Path = TOKEN_FILE) -> dict:
        if not token_file.exists():
            return {"connected": False, "email": None}
        try:
            profile = build_service(load_credentials(token_file)).users().getProfile(userId="me").execute()
        except Exception as error:  # expired or revoked sign-in
            return {"connected": False, "email": None, "error": str(error)}
        return {"connected": True, "email": profile.get("emailAddress")}

    @staticmethod
    def assigned_binding(workspace, uid, creator):
        """Expose the same mailbox to the inbox and to delivery."""
        config = binding(workspace, uid)
        address = creator.get("address") if creator else None
        if not address or not config or address.casefold() != config.get("mailbox", "").casefold():
            return None
        return config

    def sync(self, import_messages, service=None, query=DEFAULT_QUERY, max_results=20, refresh=False) -> dict:
        """Copy recent Gmail messages into the database. Safe to run repeatedly.

        Emails already analyzed are skipped unless refresh=True, which re-imports them.
        """
        service = service or build_service()
        listing = service.users().messages().list(userId="me", q=query, maxResults=max_results).execute()
        records, skipped = [], 0
        for item in listing.get("messages", []):
            existing = self.database.get_message(f"gmail-{item['id']}")
            if existing and existing.get("analyzed") and not refresh:
                skipped += 1  # keep the AI analysis from an earlier sync
                continue
            full = service.users().messages().get(userId="me", id=item["id"], format="full").execute()
            records.append(to_inbox_message(parse_message(full), self.roster))
        import_messages(records)
        return {"imported": len(records), "skipped": skipped, "ids": [r["id"] for r in records], "query": query}


def sync(service=None, query=DEFAULT_QUERY, max_results=20, refresh=False):
    """Standalone import for callers outside FastAPI."""
    from backend.services.graph import Services

    services = Services(db.database)
    services.database.init_db()
    return services.mailbox.sync(services.inquiries.import_messages, service, query, max_results, refresh)


# Public helpers used by standalone Gmail tooling.
status = GmailAdapter.status
enabled = GmailAdapter.enabled
