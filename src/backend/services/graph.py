"""FastAPI creates this dependency graph once per application lifespan."""

import json

from backend.identity_db import IdentityDatabase
from backend.access_policy import AccessPolicy
from backend.db import DEFAULTS, Database
from backend.field_validator import FieldValidator
from backend.gmail import GmailAdapter
from backend.term_rules import CommercialTerms
from backend.workflow_engine import WorkflowEngine

from .auth_service import AuthenticationService, SessionService, TransactionalMail
from .configuration_service import ConfigurationService
from .delivery_service import DeliveryService
from .inquiry_service import InquiryService
from .management_service import ManagementService
from .mail_service import MailService
from .mailbox_service import MailboxService
from .roster_service import RosterService
from .settings_service import SettingsService


class Services:
    def __init__(self, database: Database, mailbox=None):
        self.database = database
        self.identities = IdentityDatabase(database)
        self.notifications = TransactionalMail()
        self.sessions = SessionService(self.identities, self.notifications)
        self.auth = AuthenticationService(self.identities, self.sessions, self.notifications)
        self.access = AccessPolicy(self.identities, self.sessions)
        self.roster = RosterService(database)
        self.mailbox = mailbox if mailbox is not None else GmailAdapter(database, self.roster)
        self.fields = FieldValidator()
        defaults = json.loads((DEFAULTS / "terms.json").read_text(encoding="utf-8"))
        legacy_offer = next((f["key"] for f in defaults["fields"] if f.get("isOffer")), None)
        self.terms = CommercialTerms(self.fields, legacy_offer)
        self.engine = WorkflowEngine(self.terms)
        self.connections = MailboxService(self.access, self.notifications.origin)
        self.inquiries = InquiryService(database, self.access, self.engine, self.connections)
        self.management = ManagementService(self.inquiries, self.notifications)
        self.settings = SettingsService(self.inquiries, self.fields)
        self.configuration = ConfigurationService(self.inquiries, self.terms)
        self.mail = MailService(self.inquiries, self.roster, self.connections)
        self.delivery = DeliveryService(self.inquiries, self.mailbox, self.mail)
