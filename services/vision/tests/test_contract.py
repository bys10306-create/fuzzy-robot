"""اختبارات عقد VisionSessionResult — تمنع انحراف الشكل بين Python وTS."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from src.contracts import (
    SCHEMA_VERSION,
    SourceInfo,
    VisionSessionResult,
    build_session_result,
)

DATA = Path(__file__).resolve().parents[1] / "data" / "report.json"


def _report() -> dict:
    return json.loads(DATA.read_text(encoding="utf-8"))


def test_builds_result_from_real_session_report() -> None:
    report = _report()
    result = build_session_result(
        report,
        job_id="job-1",
        academy_id="academy-1",
        source=SourceInfo(kind="upload", filename="soccer.mp4", duration_sec=82.683),
        assignments={
            3: {"playerId": "player-10", "jerseyNumber": 10, "jerseyConfidence": 0.82}
        },
        events=[
            {
                "trackId": 3,
                "type": "pass",
                "timestamp": 14.2,
                "outcome": "complete",
                "confidence": 0.6,
            }
        ],
        clips=[
            {
                "key": "clips/job-1/track-3-pass-14.mp4",
                "playerId": "player-10",
                "trackId": 3,
                "eventType": "pass",
                "startSec": 9.2,
                "endSec": 19.2,
                "durationSec": 10.0,
            }
        ],
        calibration={"pixelsPerMeter": 28.4, "method": "player_height"},
    )

    assert isinstance(result, VisionSessionResult)
    assert result.schema_version == SCHEMA_VERSION
    assert len(result.players) == len(report["players"])

    player3 = next(p for p in result.players if p.track_id == 3)
    assert player3.player_id == "player-10"
    assert player3.jersey_number == 10
    assert player3.metrics.passes == report["players"]["3"]["passes"]
    assert player3.metrics.total_distance_m == pytest.approx(
        report["players"]["3"]["total_distance_m"]
    )

    assert len(result.events) == 1
    assert result.events[0].type == "pass"
    assert len(result.clips) == 1
    assert result.clips[0].player_id == "player-10"
    assert result.calibration.pixels_per_meter == 28.4


def test_json_uses_camel_case_and_round_trips() -> None:
    result = build_session_result(
        _report(),
        job_id="job-2",
        academy_id="academy-1",
        source=SourceInfo(kind="local", url="file:///data/soccer.mp4", duration_sec=82.683),
    )

    payload = json.loads(result.to_json())

    assert "schemaVersion" in payload
    assert "jobId" in payload
    assert "trackId" in payload["players"][0]
    assert "avgSpeedMps" in payload["players"][0]["metrics"]
    assert "totalDistanceM" in payload["players"][0]["metrics"]

    restored = VisionSessionResult.model_validate(payload)
    assert restored.job_id == "job-2"
    assert len(restored.players) == len(result.players)


def test_unknown_severity_is_dropped_not_fatal() -> None:
    report = {
        "duration_seconds": 10.0,
        "players": {"1": {"avg_speed_mps": 1.0}},
        "alerts": [
            {"track_id": 1, "type": "x", "severity": "not-a-level", "message": "bad"},
            {"track_id": 1, "type": "fatigue", "severity": "info", "message": "ok"},
        ],
    }

    result = build_session_result(
        report,
        job_id="job-3",
        academy_id="academy-1",
        source=SourceInfo(kind="upload", duration_sec=10.0),
    )

    assert len(result.players) == 1
    assert [a.type for a in result.players[0].alerts] == ["fatigue"]
