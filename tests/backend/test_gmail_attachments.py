from gmail_support import desk, encoded


def test_download_uses_bound_message_and_safe_filename(desk):
    desk.register()
    payload = desk.google.threads["t1"][0]["payload"]
    payload["parts"].append(dict(parts=[dict(filename="brief / 1.pdf", body=dict(size=5, attachmentId="a1"))]))
    path = desk.import_one()
    c = desk.client
    file, = c.get(path).json()["files"]
    assert file["name"] == "brief / 1.pdf" and file["size"] == 5
    response = c.get(path + "/attachments/m1/0").raise_for_status()
    assert response.content == b"brief"
    assert response.headers["content-disposition"] == "attachment; filename*=UTF-8''brief%20%2F%201.pdf"
    assert response.headers["x-content-type-options"] == "nosniff"
    count = len(desk.google.calls)
    for invalid in ("other/0", "m1/1", "m1/-1"):
        assert c.get(path + "/attachments/" + invalid).status_code == 404
    assert len(desk.google.calls) == count
    desk.register("stranger@example.com")
    assert c.get(path + "/attachments/m1/0").status_code in (403, 404)
    assert len(desk.google.calls) == count


def test_small_inline_attachment_stays_out_of_body_and_is_downloadable(desk):
    desk.register()
    payload = desk.google.threads["t1"][0]["payload"]
    payload["parts"].append(dict(filename="terms.txt", mimeType="text/plain",
                                 body=dict(size=6, data=encoded("secret"))))
    path = desk.import_one()
    detail = desk.client.get(path).json()
    assert "secret" not in detail["message"]
    assert detail["files"][0]["name"] == "terms.txt"
    assert desk.client.get(path + "/attachments/m1/0").content == b"secret"
