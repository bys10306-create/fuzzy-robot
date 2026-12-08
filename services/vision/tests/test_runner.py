"""اختبارات جسر التحليل: التقرير الخام → العقد + الأحداث المرشّحة للقصّ."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from src.analysis import AnalysisRequest, run_analysis


def _fake_analyze(video: Path, max_frames: int, stride: int) -> dict[str, Any]:
    return {
        "camera_id": "video",
        "duration_seconds": 20.0,
        "players": {
            "1": {
                "avg_speed_mps": 2.0,
                "max_speed_mps": 7.5,
                "total_distance_m": 100.0,
                "sprint_count": 2,
                "kick_events": [5.0],
                "peak_speed_timestamp": 12.0,
                "team": "A",
            },
            "2": {
                "avg_speed_mps": 1.0,
                "max_speed_mps": 2.0,
                "total_distance_m": 30.0,
                "sprint_count": 0,
                "kick_events": [],
                "peak_speed_timestamp": 8.0,
                "team": "B",
            },
        },
        "alerts": [],
        "_ppm": 30.0,
    }


def _request(tmp_path: Path, **overrides: Any) -> AnalysisRequest:
    video = tmp_path / "clip.mp4"
    video.write_bytes(b"not-a-real-video")
    return AnalysisRequest(
        jobId="job-runner-1",
        academyId="acad-1",
        videoPath=str(video),
        extractClips=overrides.pop("extract_clips", True),
        maxClips=overrides.pop("max_clips", 10),
        **overrides,
    )


def test_candidate_events_include_kick_and_sprint_peak(tmp_path: Path) -> None:
    captured: dict[str, Any] = {}

    def fake_clip(video, events, out_dir, **kwargs):
        captured["events"] = events
        return [
            {
                "key": f"data/clips/{kwargs.get('job_id', 'x')}/{i}.mp4",
                "trackId": event["trackId"],
                "eventType": event["type"],
                "startSec": 0.0,
                "endSec": 1.0,
                "durationSec": 1.0,
                "confidence": event["confidence"],
            }
            for i, event in enumerate(events)
        ]

    result = run_analysis(
        _request(tmp_path),
        analyze_fn=_fake_analyze,
        clip_fn=fake_clip,
    )

    events = captured["events"]
    assert {(e["trackId"], e["type"]) for e in events} == {(1, "kick"), (1, "sprint")}
    # اللاعب 2 أبطأ من عتبة السبرنت فلا يُولّد لقطة سبرنت.
    assert all(e["trackId"] != 2 for e in events)

    assert [e.type for e in result.events] == ["kick", "sprint"]
    assert len(result.clips) == 2
    assert result.players[0].metrics.kick_events == 1
    assert result.calibration.pixels_per_meter == 30.0


def test_clips_are_skipped_when_disabled(tmp_path: Path) -> None:
    result = run_analysis(
        _request(tmp_path, extract_clips=False),
        analyze_fn=_fake_analyze,
        clip_fn=lambda *a, **k: (_ for _ in ()).throw(AssertionError("should not clip")),
    )

    assert result.clips == []
    # الأحداث تبقى موثّقة حتى لو لم تُقصّ لقطات.
    assert len(result.events) == 2


def test_missing_video_raises(tmp_path: Path) -> None:
    request = AnalysisRequest(
        jobId="job-missing",
        academyId="acad-1",
        videoPath=str(tmp_path / "nope.mp4"),
    )
    try:
        run_analysis(request, analyze_fn=_fake_analyze)
    except FileNotFoundError:
        pass
    else:  # pragma: no cover
        raise AssertionError("expected FileNotFoundError")
