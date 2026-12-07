from fastapi.testclient import TestClient

from service import app

client = TestClient(app)


def test_health_returns_ok() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "academy-vision"
    assert payload["phase"] == "0"


def test_version_exposes_engine() -> None:
    response = client.get("/version")
    assert response.status_code == 200
    payload = response.json()
    assert payload["version"] == "0.1.0"
    assert "yolov8" in payload["engine"]
