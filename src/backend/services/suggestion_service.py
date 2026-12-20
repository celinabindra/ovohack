"""Read-only, on-demand suggestions. Only normal inquiry edits can apply them."""
import re
from decimal import Decimal

from fastapi import APIRouter, HTTPException, Request

from backend.models.suggestion import ReplySuggestion, ReplySuggestionRequest, Suggestion, SuggestionRequest
from backend.services.inquiry_service import InquiryService
from backend.services.suggestion_provider import CLASSIFY, EXTRACT, REPLY, generate

router = APIRouter(prefix="/api/messages/{uid}/suggestions")


def incoming(inquiry):
    message = inquiry.message
    parts = [*message.get("history", []), message, *inquiry.state.get("inbound", [])]
    return [(part["id"], part["message"][:6000]) for part in reversed(parts)
            if not part.get("outgoing") and part.get("message")][:5]


def suggest_type(inquiry, types):
    if not types:
        return Suggestion(value=None, reason="No inquiry types are configured.")
    subject = inquiry.message.get("subject", "")
    messages = [text for _, text in incoming(inquiry)]
    output = generate(CLASSIFY, {"types": types, "subject": subject, "messages": messages})
    kind, quote = output.get("value"), output.get("quote")
    if "value" not in output or (kind is not None and not isinstance(kind, str)):
        raise HTTPException(502, "Adaption returned an invalid inquiry type.")
    if kind not in types:
        return Suggestion(value=None, reason="No clear match among the workspace's inquiry types.")
    if (not isinstance(quote, str) or not quote.strip() or len(quote) > 200
            or not any(quote in text for text in [subject, *messages])):
        return Suggestion(value=None, reason="No supporting quote found for this type.")
    return Suggestion(value=kind, reason=quote)


def conversation(inquiry):
    message, state = inquiry.message, inquiry.state
    parts = [*message.get("history", []), dict(message, sentAt=message["received"]),
             *state.get("inbound", []), *state.get("sent", [])]
    return [{"from": "creator" if part.get("outgoing") or "text" in part else "brand",
             "body": (part.get("message") or part.get("text", ""))[:4000]}
            for part in sorted(parts, key=lambda p: p["sentAt"])[-6:]]


def extract(field, sources, validator):
    output = generate(EXTRACT, {"field": field, "messages": [body for _, body in sources]})
    if "value" in output and output["value"] is None:
        return Suggestion(value=None, reason="No clear evidence for this term.")
    quote = output.get("quote")
    value = output.get("value")
    try:
        if not isinstance(quote, str) or not quote.strip() or len(quote) > 500:
            raise ValueError
        mid = next((mid for mid, text in sources if quote in text), None)
        if not mid or not validator.valid(field, value):
            raise ValueError
        if field["type"] == "url" and value not in quote:
            raise ValueError
        if field["type"] == "money":
            codes = set(re.findall(r"\b[A-Z]{3}\b", quote)) & validator.currencies.keys()
            if codes and value["currency"] not in codes:
                raise ValueError
        if field["type"] in ("money", "number", "percentage", "duration"):
            number = value if isinstance(value, str) else value.get("amount", value.get("count"))
            numbers = re.findall(r"\d+(?:\.\d+)?", quote.replace(",", ""))
            if Decimal(number) not in map(Decimal, numbers):
                raise ValueError
        return Suggestion(value=value, reason=quote, source=dict(kind="email", messageId=mid, quote=quote))
    except (ValueError, TypeError, AttributeError, KeyError):
        raise HTTPException(502, "Could not verify this value against the email and field rules.") from None


class SuggestionService:
    def __init__(self, inquiries: InquiryService):
        self.inquiries = inquiries
        self.terms = inquiries.engine.terms

    def context(self, user, uid, body):
        with self.inquiries.database.connect() as conn:
            conn.execute("BEGIN")
            inquiry = self.inquiries.record(conn, uid, user)
            state, message = inquiry.state, inquiry.message
            self.inquiries.require_editable(conn, uid)
            if state.get("revision", 0) != body.expectedRevision:
                raise HTTPException(409, "Inquiry changed. Refresh and try again.")
            risk = message.get("risk") or any(m.get("risk") for m in state.get("inbound", []))
            if (state.get("lifecycle") == "Closed" or state.get("junk", message.get("kind") == "Spam")
                    or (risk and not state.get("riskReviewedBy"))):
                raise HTTPException(409, "Suggestions unavailable for this inquiry.")
            if isinstance(body, SuggestionRequest) and body.field is None:
                if not user.handler:
                    raise HTTPException(403, "Only handlers can change the inquiry type.")
                return inquiry, self.inquiries.inquiry_layout(conn)["types"]

            if not inquiry.creator_id or inquiry.creator_id not in self.inquiries.profiles(conn):
                raise HTTPException(409, "Assign an active creator first.")
            kind = state.get("attributes", {}).get("type", message.get("kind", ""))
            if kind == "Spam" and state.get("junk") is False:
                kind = ""
            current = state["commercial"]["history"][-1]
            active = self.terms.active(current, kind)
            fields = {f["key"]: f for f in current["fields"] if f["key"] in active}
            if isinstance(body, SuggestionRequest):
                if not (user.handler or user.canCorrectTerms):
                    raise HTTPException(403, "Term editing is unavailable.")
                if body.field not in fields:
                    raise HTTPException(422, "Choose an active field for this inquiry.")
                return inquiry, fields[body.field]

            owner = "creator" if user.role == "creator" else "manager"
            if (state.get("approval") or state.get("change") or state.get("reviewerLost")
                    or (state.get("draft") and state.get("draftOwner", "manager") != owner)):
                raise HTTPException(409, "Open an editable reply first.")
            verified = [{"field": fields[key]["label"], "value": self.terms.describe(fields[key], term["value"])}
                        for key, term in current["entries"].items() if key in fields
                        and term["status"] == "verified" and term["state"] == "known"]
            return inquiry, verified

    def suggest(self, request, uid, body):
        inquiry, context = self.context(request.state.user, uid, body)
        if isinstance(body, ReplySuggestionRequest):
            output = generate(REPLY, {
                "conversation": conversation(inquiry), "verified_terms": context,
                "intent": body.intent, "tone": body.tone, "instructions": body.instructions,
            })
            text = output.get("text")
            if not isinstance(text, str) or not text.strip() or len(text) > 5000 or "\x00" in text:
                raise HTTPException(502, "Adaption returned an invalid reply.")
            result = ReplySuggestion(text=text.strip())
        elif body.field is not None:
            result = extract(context, incoming(inquiry), self.terms.validator)
        else:
            result = suggest_type(inquiry, context)

        # Do not hold a SQLite transaction during inference. Recheck membership and revision afterwards.
        user = self.inquiries.access.authenticate(request)
        if user.workspace != request.state.user.workspace or user.key != request.state.user.key:
            raise HTTPException(409, "Workspace changed. Try again.")
        _, latest = self.context(user, uid, body)
        if isinstance(body, SuggestionRequest) and body.field is None and latest != context:
            raise HTTPException(409, "Inquiry types changed. Refresh and try again.")
        return result


@router.post("", response_model=Suggestion)
def suggest_field(request: Request, uid: str, body: SuggestionRequest):
    return request.app.state.services.suggestions.suggest(request, uid, body)


@router.post("/reply", response_model=ReplySuggestion)
def suggest_reply(request: Request, uid: str, body: ReplySuggestionRequest):
    return request.app.state.services.suggestions.suggest(request, uid, body)
