from __future__ import annotations

import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import service
from src.analysis import AnalysisRequest, JobStore, run_analysis

client = TestClient(service.app)
DATA = Path(__file__).resolve().parents[1] / "data" / "soccer.mp4"


@pytest.fixture(autouse=True)
def fresh_store() -> None:
    service.store = JobStore()


def test_health_returns_ok() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "academy-vision"
    assert payload["phase"] == "1-recorded"


def test_version_exposes_engine_and_mode() -> None:
    response = client.get("/version")
    assert response.status_code == 200
    payload = response.json()
    assert payload["version"] == "0.2.0"
    assert "yolov8" in payload["engine"]
    assert payload["mode"] == "recorded"


def test_schema_is_available() -> None:
    response = client.get("/schema/vision-session-result")
    assert response.status_code == 200
    schema = response.json()
    assert "properties" in schema
    assert "players" in schema["properties"]
    assert "jobId" in schema["properties"]


def _fake_analyze(video: Path, max_frames: int, stride: int) -> dict:
    return {
        "camera_id": "video",
        "duration_seconds": 30.0,
        "players": {
            "1": {
                "avg_speed_mps": 2.0,
                "max_speed_mps": 7.5,
                "total_distance_m": 120.0,
                "sprint_count": 2,
                "possession_pct": 10.0,
                "passes": 3,
                "passes_received": 2,
                "dribbles": 1,
                "challenges_won": 0,
                "recoveries": 1,
                "jumps": 0,
                "headers": 0,
                "shots": 0,
                "max_shot_speed_mps": 0.0,
                "kick_events": [5.0, 12.0],
                "team": "A",
            }
        },
        "alerts": [
            {
                "track_id": 1,
                "type": "fatigue",
                "severity": "info",
                "message": "إرهاق محتمل",
                "timestamp": 20.0,
            }
        ],
        "_ppm": 28.0,
    }


def _fake_run(request: AnalysisRequest, progress_cb=None):
    return run_analysis(request, analyze_fn=_fake_analyze, progress_cb=progress_cb)


@pytest.mark.skipif(not DATA.exists(), reason="sample video is not available")
def test_analyze_job_lifecycle(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(service, "run_analysis", _fake_run)

    response = client.post(
        "/analyze",
        json={
            "jobId": "job-test-1",
            "academyId": "academy-1",
            "videoPath": str(DATA),
            "assignments": {
                "1": {"playerId": "player-9", "jerseyNumber": 9, "jerseyConfidence": 0.8}
            },
            "extractClips": False,
        },
    )
    assert response.status_code == 202
    assert response.json()["status"] == "queued"

    deadline = time.time() + 10
    while time.time() < deadline:
        status = client.get("/jobs/job-test-1").json()
        if status["status"] in {"done", "failed"}:
            break
        time.sleep(0.05)

    assert status["status"] == "done", status
    assert status["progress"] == 100

    result = client.get("/jobs/job-test-1/result").json()
    assert result["jobId"] == "job-test-1"
    assert result["players"][0]["trackId"] == 1
    assert result["players"][0]["playerId"] == "player-9"
    assert result["players"][0]["jerseyNumber"] == 9
    assert result["players"][0]["metrics"]["maxSpeedMps"] == 7.5
    assert result["players"][0]["alerts"][0]["type"] == "fatigue"
    assert result["calibration"]["pixelsPerMeter"] == 28.0


@pytest.mark.skipif(not DATA.exists(), reason="sample video is not available")
def test_duplicate_job_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(service, "run_analysis", _fake_run)
    payload = {
        "jobId": "job-test-2",
        "academyId": "academy-1",
        "videoPath": str(DATA),
        "extractClips": False,
    }
    assert client.post("/analyze", json=payload).status_code == 202
    assert client.post("/analyze", json=payload).status_code == 409


def test_missing_job_returns_404() -> None:
    assert client.get("/jobs/does-not-exist").status_code == 404
    assert client.get("/jobs/does-not-exist/result").status_code == 404


def test_result_before_done_returns_409(monkeypatch: pytest.MonkeyPatch) -> None:
    # مهمة مسجّلة لكنها لم تُنفّذ بعد
    service.store.create(
        AnalysisRequest(
            jobId="job-pending",
            academyId="academy-1",
            videoPath="data/soccer.mp4",
        )
    )
    assert client.get("/jobs/job-pending/result").status_code == 409
