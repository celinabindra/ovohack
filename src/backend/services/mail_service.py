from datetime import UTC, datetime

from fastapi import HTTPException

from backend import models as schema
from backend.services.inquiry_service import InquiryService


class MailService:
    def __init__(self, inquiries: InquiryService, roster, analysis, gmail):
        self.inquiries = inquiries
        self.database = inquiries.database
        self.access = inquiries.access
        self.roster = roster
        self.analysis = analysis
        self.gmail = gmail

    def _require_local_mailbox(self, user):
        # The local token file is shared by the server, unlike per-workspace bindings.
        if self.access.accounts() or user.workspace != "local":
            raise HTTPException(403, "Shared mailbox available only in local mode")

    def gmail_status(self, user) -> dict:
        """Whether a Gmail account is connected, and which one."""
        self._require_local_mailbox(user)
        return self.gmail.status()

    def gmail_sync(self, user, max_results: int = 20, analyze: bool = True, refresh: bool = False) -> dict:
        """Pull recent emails from the connected Gmail account into the inbox, then analyze the new ones.

        refresh=true re-imports and re-analyzes emails that were already synced.
        """
        self._require_local_mailbox(user)
        try:
            result = self.gmail.sync(
                self.inquiries.import_messages, max_results=max_results, refresh=refresh
            )
        except self.gmail.GmailNotConnected as error:
            raise HTTPException(status_code=409, detail=str(error)) from error
        if analyze:
            sources = [self.analysis.analyze_and_save(message_id)["aiSource"] for message_id in result["ids"]]
            result["analyzed"] = len(sources)
            result["usedAI"] = sources.count("ai")
        return result

    def analyze(self, user, message_id: str) -> dict:
        """Run the AI on one email: deal details, scam risk and a draft reply. Saves the result."""
        with self.database.connect() as conn:
            self.inquiries.record(conn, message_id, user)
            if not self.access.is_handler(user):
                raise HTTPException(403, "Handler access required")
            self.inquiries.require_editable(conn, message_id)
        self.analysis.analyze_and_save(message_id)
        with self.database.connect() as conn:
            return self.inquiries.record(conn, message_id, user).message

    def add_email(self, user, email: schema.NewEmail) -> dict:
        """Add a pasted email to the inbox and analyze it."""
        now = datetime.now(UTC)
        record = {
            "id": f"manual-{now.strftime('%Y%m%d%H%M%S%f')}",
            "source": "manual",
            "brand": email.sender or email.address.split("@")[-1].split(".")[0].title() or "Unknown brand",
            "sender": email.sender or email.address.split("@")[0],
            "address": email.address.lower(),
            "subject": email.subject or "(no subject)",
            "message": email.message,
            "to": email.to,
            "creatorId": email.creatorId,
            "received": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "unread": True,
        }
        if not email.creatorId:
            creator = self.roster.assign(email.to, email.subject, email.message)
            record["creatorId"] = creator["id"] if creator else None
        if not self.access.is_handler(user) or not self.access.permits(user, record["creatorId"]):
            raise HTTPException(403, "Handler access required for this creator")
        if email.creatorId and not self.roster.by_id(email.creatorId):
            raise HTTPException(422, "Unknown creator")
        self.inquiries.import_messages([record])
        self.analysis.analyze_and_save(record["id"])
        with self.database.connect() as conn:
            return self.inquiries.record(conn, record["id"], user).message
