from backend import db, gmail
from backend.main import app
from gmail_support import desk, encoded, message


def test_plain_text_preferred_and_html_only_is_cleaned():
    rich = message(text="<style>body{}</style><p>Hi<br>We pay <b>$2k</b></p>", mime="text/html")
    html = gmail.parse_message(rich)
    assert "We pay $2k" in html["message"] and "<" not in html["message"] and "body" not in html["message"]
    rich["payload"]["parts"].append(dict(mimeType="text/plain", body={"data": encoded("Plain offer")}))
    plain = gmail.parse_message(rich)
    assert plain["message"] == "Plain offer"
    assert plain["sender"] == "Mia Ellis" and plain["address"] == "mia@brand.com"
    assert plain["subject"] == "Summer campaign" and plain["received"] == "2026-12-19T15:00:00Z"


def test_agency_import_paginates_routes_and_flags_risk(desk):
    desk.register("manager@agency.com", "agency")
    c = desk.client
    creator = c.post("/api/creators", json=dict(name="Ava", email="ava@gmail.com")).raise_for_status().json()
    desk.google.threads = {
        "t1": [message(to="Ava <ava@gmail.com>")],
        "t2": [message("m2", "t2", sender="Support <support@payouts-verify.biz>",
                       text="Pay a small processing fee and send your login credentials at http://payouts-verify.biz/claim")],
        "t3": [message("m3", "t3", labels=["INBOX"])],
        "t4": [message("m4", "t4", labels=["SENT", "Label_1"])],
    }
    desk.connect()
    assert c.put("/api/gmail/intake", json={"label": "SENT"}).status_code == 422
    assert desk.sync() == "Synced 2 new messages."
    items = {m["address"]: m for m in c.get("/api/messages").json()}
    assert items["mia@brand.com"]["creatorId"] == creator["id"]
    assert items["support@payouts-verify.biz"]["creatorId"] is None
    assert items["support@payouts-verify.biz"]["risk"]
    assert ("threads", {"labelIds": ["Label_1"], "pageToken": ["1"]}) in desk.google.calls
    assert all(path != "threads/t3" for path, _ in desk.google.calls)


def test_history_imports_replies_once_and_limits_unrelated_access(desk):
    desk.register()
    path = desk.import_one()
    google = desk.google
    google.threads["t1"].extend([message("m2", labels=["INBOX"]), message("m3", labels=["SENT"]),
                                 message("m4", labels=["DRAFT"])])
    google.threads["t2"] = [message("m5", "t2", labels=["INBOX"])]
    google.history = {"historyId": "103", "history": [
        {"messagesAdded": [{"message": {"threadId": "t1"}}, {"message": {"threadId": "t2"}}]},
        {"labelsAdded": [{"message": {"threadId": "t1"}}]}]}
    assert desk.sync() == "Synced 2 new messages."
    assert desk.sync() == "Synced 0 new messages."
    assert ("history", {"startHistoryId": ["103"]}) in google.calls
    assert ("threads/t2", {"format": ["full"]}) not in google.calls
    result = desk.client.get(path).json()
    assert [item["id"] for item in result["edit"]["inbound"]] == ["m2"]
    assert [item["id"] for item in result["history"]] == ["m3"]
    assert len(desk.client.get("/api/messages").json()) == 1


def test_expired_history_rescans_and_label_change_preserves_existing_threads(desk):
    desk.register()
    path = desk.import_one()
    desk.approve(path)
    desk.google.history = 404
    assert desk.sync() == "Synced 0 new messages."
    assert desk.client.get(path).json()["edit"]["approval"]["version"] == 1
    desk.google.threads["t1"].append(message("reply", labels=[]))
    desk.google.threads["t2"] = [message("m2", "t2", labels=["INBOX"])]
    desk.client.put("/api/gmail/intake", json={"label": "INBOX"}).raise_for_status()
    assert not desk.client.get("/api/gmail/status").json()["lastSync"]
    desk.google.calls.clear()
    assert desk.sync() == "Synced 2 new messages."
    assert ("threads", {"labelIds": ["INBOX"], "q": ["newer_than:30d"]}) in desk.google.calls
    assert all(resource != "history" for resource, _ in desk.google.calls)
    assert len(desk.client.get("/api/messages").json()) == 2


def test_temporary_history_failure_keeps_cursor(desk):
    desk.register()
    desk.import_one()
    desk.google.history = 503
    assert desk.client.post("/api/gmail/sync").status_code == 502
    desk.google.history = {"historyId": "104"}
    assert desk.sync() == "Synced 0 new messages."
    assert desk.google.calls.count(("history", {"startHistoryId": ["100"]})) == 2


def test_repeated_sync_preserves_saved_analysis(desk):
    workspace = desk.register()
    path = desk.import_one()
    token = db.workspace_id.set(workspace)
    try:
        service = app.state.services.inquiries
        item, = service.database.list_messages()
        service.save_analysis(dict(item, analyzed=True, reply="Saved reply"))
        desk.google.history = 404
        assert desk.sync() == "Synced 0 new messages."
        saved = service.database.get_message(path.split("/")[-1])
        assert saved["analyzed"] and saved["reply"] == "Saved reply"
    finally:
        db.workspace_id.reset(token)
