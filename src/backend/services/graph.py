"""FastAPI creates this dependency graph once per application lifespan."""

import json

from backend.access_policy import AccessPolicy
from backend.db import DEFAULTS, Database
from backend.field_validator import FieldValidator
from backend.gmail import GmailAdapter
from backend.term_rules import CommercialTerms
from backend.workflow_engine import WorkflowEngine

from .analysis_service import AnalysisService, EmailAnalyzer, make_client
from .configuration_service import ConfigurationService
from .delivery_service import DeliveryService
from .inquiry_service import InquiryService
from .mail_service import MailService
from .roster_service import RosterService
from .settings_service import SettingsService


class Services:
    def __init__(self, database: Database, mailbox=None, client_factory=make_client):
        self.database = database
        self.access = AccessPolicy()
        self.roster = RosterService(database)
        self.mailbox = mailbox if mailbox is not None else GmailAdapter(database, self.roster)
        self.fields = FieldValidator()
        defaults = json.loads((DEFAULTS / "terms.json").read_text(encoding="utf-8"))
        legacy_offer = next((f["key"] for f in defaults["fields"] if f.get("isOffer")), None)
        self.terms = CommercialTerms(self.fields, legacy_offer)
        self.engine = WorkflowEngine(self.terms)
        self.inquiries = InquiryService(database, self.access, self.engine, self.mailbox)
        self.settings = SettingsService(self.inquiries, self.fields)
        self.configuration = ConfigurationService(self.inquiries, self.terms)
        self.analyzer = EmailAnalyzer(client_factory)
        self.analysis = AnalysisService(self.inquiries, self.roster, self.analyzer)
        self.mail = MailService(self.inquiries, self.roster, self.analysis, self.mailbox)
        self.delivery = DeliveryService(self.inquiries, self.mailbox)
