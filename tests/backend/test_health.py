from fastapi.testclient import TestClient
from seed import install_storage

from backend.main import app


def test_health(tmp_path, monkeypatch):
    install_storage(tmp_path, monkeypatch)
    with TestClient(app) as client:
        response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
