"""Google HTTP boundary for exercising the signed-in application without live mail."""
import base64
import json
from io import BytesIO
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlparse
from uuid import uuid4

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from seed import install_storage

from backend import gmail
from backend.main import app
from backend.services import auth_service, mailbox_service

ORIGIN = "http://localhost:5173"
HEADERS = {"Origin": ORIGIN, "X-Deal-Desk": "1"}


def encoded(text):
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")


def message(mid="m1", thread="t1", *, sender="Mia Ellis <mia@brand.com>", to="owner@gmail.com",
            text="Offering $4,500 for two videos.", mime="text/plain", labels=("Label_1",)):
    fields = {"From": sender, "To": to, "Subject": "Summer campaign", "Message-ID": f"<{mid}@brand.com>",
              "Date": "Sat, 19 Dec 2026 10:00:00 -0500"}
    return dict(id=mid, threadId=thread, labelIds=list(labels), internalDate="1797638400000",
                payload=dict(headers=[dict(name=k, value=v) for k, v in fields.items()],
                             parts=[dict(mimeType=mime, body=dict(data=encoded(text)))]))


class Google:
    def __init__(self):
        self.email = "owner@gmail.com"
        self.tokens = dict(access_token="access", refresh_token="refresh", scope=" ".join(mailbox_service.SCOPES))
        self.threads = {"t1": [message()]}
        self.history = {"historyId": "101"}
        self.calls = []
        self.sent = []
        self.matches = []
        self.receipt = {"threadId": "t1", "id": "sent1"}

    def oauth(self, url, data, timeout):
        params = dict(parse_qs(data.decode()))
        self.calls.append((urlparse(url).path, params))
        assert url in ("https://oauth2.googleapis.com/token", "https://oauth2.googleapis.com/revoke")
        return self.response(self.tokens)

    def gmail(self, request, timeout):
        url = urlparse(request.full_url)
        assert url.netloc == "gmail.googleapis.com"
        assert request.get_header("Authorization") == "Bearer access"
        path = url.path.removeprefix("/gmail/v1/users/me/")
        query = parse_qs(url.query)
        self.calls.append((path, query))
        if path == "profile":
            return self.response(dict(emailAddress=self.email, historyId="100"))
        if path == "labels":
            return self.response({"labels": [dict(id="Label_1", name="Deals", type="user"),
                                             dict(id="INBOX", name="Inbox", type="system"),
                                             dict(id="SENT", name="Sent", type="system")]})
        if path == "threads":
            label, = query["labelIds"]
            ids = [tid for tid, parts in self.threads.items() if any(label in p["labelIds"] for p in parts)]
            offset = int(query.get("pageToken", [0])[0])
            page = {"threads": [{"id": tid} for tid in ids[offset:offset + 1]]}
            if offset + 1 < len(ids):
                page["nextPageToken"] = str(offset + 1)
            return self.response(page)
        if path.startswith("threads/"):
            return self.response({"messages": self.threads[path.split("/")[1]]})
        if path == "history":
            return self.response(self.history)
        if path == "messages/send":
            self.sent.append(json.loads(request.data))
            return self.response(self.receipt)
        if path == "messages":
            return self.response({"messages": self.matches})
        if path == "messages/m1/attachments/a1":
            return self.response({"data": encoded("brief")})
        if path == "messages/m1":
            assert query == {"format": ["full"]}
            return self.response(self.threads["t1"][0])
        raise AssertionError(path)

    @staticmethod
    def response(value):
        if isinstance(value, int):
            raise HTTPError("https://googleapis.com", value, "Rejected", {}, BytesIO())
        if isinstance(value, Exception):
            raise value
        return BytesIO(json.dumps(value).encode())


class Desk:
    def __init__(self, client, google):
        self.client = client
        self.google = google
        self.sessions = {}

    def register(self, email="owner@gmail.com", kind="personal"):
        self.client.cookies.clear()
        self.client.headers.pop("X-Workspace", None)
        url = self.client.post("/api/auth/google", json={"kind": kind}).raise_for_status().json()["url"]
        params = parse_qs(urlparse(url).query)
        self.google.identity = dict(sub=email, email=email, email_verified=True, nonce=params["nonce"][0])
        assert self.callback(params["state"][0]).headers["location"] == ORIGIN + "/onboarding"
        body = dict(self.client.get("/api/auth/signup").raise_for_status().json(),
                    workspaceName="Agency", password="local-only-test-password")
        self.client.post("/api/auth/workspace", json=body).raise_for_status()
        self.sessions[email] = self.client.cookies[auth_service.COOKIE]
        return self.client.get("/api/auth/me").json()["workspaces"][0]["id"]

    def switch(self, email, workspace=None):
        self.client.cookies.clear()
        self.client.cookies.set(auth_service.COOKIE, self.sessions[email])
        self.client.headers.pop("X-Workspace", None)
        if workspace:
            self.client.headers["X-Workspace"] = workspace

    def authorize(self):
        url = self.client.post("/api/gmail/connect").raise_for_status().json()["url"]
        return parse_qs(urlparse(url).query)

    def callback(self, state, code="code"):
        return self.client.get("/api/gmail/callback", params={"state": state, "code": code}, follow_redirects=False)

    def connect(self):
        assert self.callback(self.authorize()["state"][0]).status_code == 303
        self.client.put("/api/gmail/intake", json={"label": "Label_1"}).raise_for_status()

    def sync(self):
        return self.client.post("/api/gmail/sync").raise_for_status().json()["message"]

    def import_one(self):
        self.connect()
        self.sync()
        item, = self.client.get("/api/messages").raise_for_status().json()
        return "/api/messages/" + item["id"]

    def approve(self, path, revision=0, **recipients):
        draft = dict(text="Thanks for your offer.", to="mia@brand.com", **recipients)
        patch = dict(commandId=uuid4().hex, expectedRevision=revision, draft=draft)
        saved = self.client.patch(path + "/edit", json=patch).raise_for_status().json()
        review = dict(commandId=uuid4().hex, expectedRevision=saved["revision"], version=1)
        approved = self.client.post(path + "/approve", json=review).raise_for_status().json()
        return dict(commandId=uuid4().hex, expectedRevision=approved["revision"], version=1)


@pytest.fixture
def desk(tmp_path, monkeypatch):
    monkeypatch.setenv("DEALDESK_ORIGIN", ORIGIN)
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "test-secret")
    monkeypatch.setenv("DEALDESK_MAIL_KEY", Fernet.generate_key().decode())
    install_storage(tmp_path, monkeypatch)
    google = Google()
    monkeypatch.setattr(gmail, "urlopen", google.gmail)
    monkeypatch.setattr(mailbox_service, "urlopen", google.oauth)
    monkeypatch.setattr(auth_service, "urlopen", lambda *a, **kw: google.response({"id_token": "test-id"}))
    monkeypatch.setattr(auth_service, "verify_oauth2_token", lambda *a, **kw: google.identity)
    with TestClient(app, headers=HEADERS) as client:
        yield Desk(client, google)
