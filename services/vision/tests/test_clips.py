"""اختبارات قصّ اللقطات — تعمل على فيديو حقيقي صغير."""
from __future__ import annotations

from pathlib import Path

import cv2
import pytest

from src.clips import extract_clips

DATA = Path(__file__).resolve().parents[1] / "data" / "soccer.mp4"


@pytest.mark.skipif(not DATA.exists(), reason="sample video is not available")
def test_extracts_clip_around_event(tmp_path: Path) -> None:
    clips = extract_clips(
        DATA,
        [{"trackId": 3, "type": "kick", "timestamp": 14.0, "confidence": 0.7}],
        tmp_path,
        pre_sec=1.0,
        post_sec=1.0,
        max_clips=1,
    )

    assert len(clips) == 1
    clip = clips[0]
    assert clip["trackId"] == 3
    assert clip["eventType"] == "kick"
    assert clip["startSec"] == pytest.approx(13.0)
    assert clip["endSec"] == pytest.approx(15.0)

    path = Path(clip["key"])
    assert path.exists() and path.stat().st_size > 0
    assert Path(clip["thumbnailKey"]).exists()

    cap = cv2.VideoCapture(str(path))
    assert cap.isOpened()
    assert cap.get(cv2.CAP_PROP_FRAME_COUNT) > 0
    cap.release()


@pytest.mark.skipif(not DATA.exists(), reason="sample video is not available")
def test_merges_events_that_are_too_close(tmp_path: Path) -> None:
    clips = extract_clips(
        DATA,
        [
            {"trackId": 1, "type": "kick", "timestamp": 10.0, "confidence": 0.4},
            {"trackId": 1, "type": "kick", "timestamp": 10.5, "confidence": 0.9},
            {"trackId": 2, "type": "kick", "timestamp": 20.0, "confidence": 0.5},
        ],
        tmp_path,
        pre_sec=0.5,
        post_sec=0.5,
        max_clips=5,
        min_gap_sec=2.0,
    )

    # الحدثان 10.0 و10.5 يُدمجان في واحد (الأعلى ثقة)، والثاني عند 20 يبقى.
    assert len(clips) == 2
    assert clips[0]["confidence"] == pytest.approx(0.9)
    assert clips[1]["trackId"] == 2
