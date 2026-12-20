from gmail_support import desk, message

MANAGER = "manager@agency.com"
CREATOR = "owner@gmail.com"


def link(desk):
    agency = desk.register(MANAGER, "agency")
    desk.client.post("/api/creators", json=dict(name="Ava", email=CREATOR, invite=True)).raise_for_status()
    personal = desk.register(CREATOR)
    desk.client.post("/api/invitations/respond", json=dict(token=desk.links[CREATOR, "invite"],
                                                          accept=True)).raise_for_status()
    return agency, personal


def assert_owner_only(client):
    for method, endpoint in (("get", "status"), ("post", "connect"), ("put", "intake"),
                             ("post", "sync"), ("delete", "disconnect")):
        body = {"label": "INBOX"} if method == "put" else None
        assert client.request(method, "/api/gmail/" + endpoint, json=body).status_code == 403


def test_linked_reviewer_only_sees_assigned_mail_and_cannot_send(desk):
    agency, _ = link(desk)
    desk.switch(MANAGER)
    desk.google.email = MANAGER
    desk.google.threads["t2"] = [message("m2", "t2", to=MANAGER)]
    desk.connect()
    desk.sync()
    c = desk.client
    assert len(c.get("/api/messages").json()) == 2
    desk.switch(CREATOR, agency)
    assigned, = c.get("/api/messages").json()
    assert assigned["recipient"] == CREATOR
    assert_owner_only(c)
    request = dict(commandId="reviewer", expectedRevision=0, version=1)
    assert c.post("/api/messages/" + assigned["id"] + "/deliver", json=request).status_code == 403
    assert not desk.google.sent


def test_manager_must_have_current_per_inquiry_send_grant(desk):
    agency, personal = link(desk)
    path = desk.import_one()
    send = desk.approve(path)
    grant = path + "/managers/" + agency
    c = desk.client
    desk.switch(MANAGER, personal)
    assert c.get(path).status_code == 403
    desk.switch(CREATOR)
    c.put(grant, json=dict(shared=True)).raise_for_status()
    desk.switch(MANAGER, personal)
    assert c.get(path).is_success
    assert_owner_only(c)
    assert c.post(path + "/deliver", json=send).status_code == 403
    desk.switch(CREATOR)
    c.put(grant, json=dict(shared=True, send=True)).raise_for_status()
    desk.switch(MANAGER, personal)
    send["expectedRevision"] = c.get(path).json()["edit"]["revision"]
    assert c.post(path + "/deliver", json=send).json() == {"status": "sent"}
    desk.switch(CREATOR)
    c.put(grant, json=dict(shared=False)).raise_for_status()
    desk.switch(MANAGER, personal)
    assert c.get(path).status_code == 403
    assert c.post(path + "/deliver", json=send).status_code == 403
    assert len(desk.google.sent) == 1
