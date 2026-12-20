"""Gmail import for inbox.

Connect with python scripts/gmail_connect.py

Use a test Gmail account (ovohackdemo@gmail.com that holds made-up brand emails).
"""

import base64
import html
import re
from datetime import datetime, timezone
from email.utils import parseaddr, parsedate_to_datetime
from pathlib import Path

from backend import db, team
from backend.scam_rules import check_email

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
    from google.auth.transport.requests import Request
    from google.oauth2.credentials import Credentials

    if not token_file.exists():
        raise GmailNotConnected("Run python scripts/gmail_connect.py first.")
    creds = Credentials.from_authorized_user_file(str(token_file), SCOPES)
    if not creds.valid:
        if creds.expired and creds.refresh_token:
            creds.refresh(Request())
            token_file.write_text(creds.to_json())
        else:
            raise GmailNotConnected("Gmail sign-in expired. Run python scripts/gmail_connect.py again.")
    return creds


def build_service(creds=None):
    from googleapiclient.discovery import build

    return build("gmail", "v1", credentials=creds or load_credentials(), cache_discovery=False)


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
        received = parsedate_to_datetime(headers["date"]).astimezone(timezone.utc)
    except (KeyError, TypeError, ValueError):
        millis = int(message.get("internalDate", "0"))
        received = datetime.fromtimestamp(millis / 1000, tz=timezone.utc)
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


def to_inbox_message(email: dict) -> dict:
    """Build an inbox record. AI analysis fills in the deal details later."""
    rule = check_email(email["address"], email["subject"], email["message"])
    fee = MONEY.search(email["message"])
    amount = None
    if fee:
        amount = float(fee.group(1).replace(",", "")) * (1000 if fee.group(2) else 1)
    creator = team.assign(email.get("to", ""), email["subject"], email["message"])
    first = creator["name"].split()[0] if creator else "there"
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
        "managed": bool(creator and creator["managedBy"]),
        "color": "#2a7ab0",
        "received": email["received"],
        "unread": True,
        "greeting": f"Hi {first},",
        "signature": f"Best,\n{email['sender']}",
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


def sync(service=None, query: str = DEFAULT_QUERY, max_results: int = 20, refresh: bool = False) -> dict:
    """Copy recent Gmail messages into the database. Safe to run repeatedly.

    Emails already analyzed are skipped unless refresh=True, which re-imports them.
    """
    service = service or build_service()
    listing = service.users().messages().list(userId="me", q=query, maxResults=max_results).execute()
    db.init_db()
    records, skipped = [], 0
    for item in listing.get("messages", []):
        existing = db.get_message(f"gmail-{item['id']}")
        if existing and existing.get("analyzed") and not refresh:
            skipped += 1  # keep the AI analysis from an earlier sync
            continue
        full = service.users().messages().get(userId="me", id=item["id"], format="full").execute()
        records.append(to_inbox_message(parse_message(full)))
    db.upsert_creators(team.CREATORS)
    db.upsert_messages(records)
    return {"imported": len(records), "skipped": skipped, "ids": [r["id"] for r in records], "query": query}


def status(token_file: Path = TOKEN_FILE) -> dict:
    if not token_file.exists():
        return {"connected": False, "email": None}
    try:
        profile = build_service(load_credentials(token_file)).users().getProfile(userId="me").execute()
    except Exception as error:  # expired or revoked sign-in
        return {"connected": False, "email": None, "error": str(error)}
    return {"connected": True, "email": profile.get("emailAddress")}