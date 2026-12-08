"""اختبارات قراءة أرقام القمصان: قصّ المنطقة، تحليل القراءات، التجميع، والدمج."""
from __future__ import annotations

import numpy as np
import pytest

from src.common.types import BBox, Detection, Frame, PlayerTrack
from src.dashboard.report import SessionReportBuilder
from src.dashboard.state import LiveState
from src.pipeline import Pipeline
from src.vision.jersey_ocr import (
    JerseyNumberReader,
    JerseyReading,
    parse_jersey_readings,
    torso_crop,
)


# -- قصّ منطقة القميص -------------------------------------------------------


def test_torso_crop_stays_inside_player_box() -> None:
    image = np.full((200, 200, 3), 255, dtype=np.uint8)
    bbox = BBox(50, 40, 150, 140)  # 100×100

    crop = torso_crop(image, bbox)

    assert crop is not None
    # هامش جانبي 15%، والجزء العلوي 10%–55% من الارتفاع.
    assert crop.shape == (45, 70, 3)


def test_torso_crop_rejects_tiny_or_empty_boxes() -> None:
    image = np.zeros((50, 50, 3), dtype=np.uint8)
    assert torso_crop(image, BBox(10, 10, 12, 12)) is None
    assert torso_crop(image, BBox(-100, -100, -90, -90)) is None


# -- تحليل مخرجات OCR ------------------------------------------------------


def test_parses_valid_readings_and_normalizes_confusable_chars() -> None:
    readings = parse_jersey_readings(
        [("10", 0.9), ("O", 0.8), ("#7", 0.7), ("l", 0.6)]
    )
    assert [(r.number) for r in readings] == [10, 0, 7, 1]


def test_rejects_low_confidence_noise_and_long_numbers() -> None:
    assert parse_jersey_readings([("10", 0.2), ("abc", 0.9), ("123", 0.9)]) == []


# -- التجميع عبر الإطارات ---------------------------------------------------


def test_aggregates_votes_weighted_by_confidence_and_agreement() -> None:
    reader = JerseyNumberReader(engine=lambda _image: [])
    reader.add_votes(3, [JerseyReading(10, 0.9), JerseyReading(10, 0.8), JerseyReading(7, 0.95)])

    best = reader.best(3)

    assert best is not None
    assert best.number == 10  # 1.7 مقابل 0.95
    assert best.confidence == pytest.approx(round((0.85) * (2 / 3), 3))
    assert reader.results()[3].number == 10


def test_no_votes_returns_none() -> None:
    reader = JerseyNumberReader(engine=lambda _image: [])
    assert reader.best(1) is None
    assert reader.results() == {}


# -- القارئ مع محرك مزيّف ----------------------------------------------------


def test_reader_samples_engine_on_torso_crop() -> None:
    seen_shapes: list[tuple[int, ...]] = []

    def engine(crop: np.ndarray) -> list[tuple[str, float]]:
        seen_shapes.append(crop.shape)
        return [("9", 0.95)]

    reader = JerseyNumberReader(engine=engine)
    image = np.zeros((200, 200, 3), dtype=np.uint8)

    readings = reader.read_frame(image, BBox(20, 20, 120, 180))

    assert [r.number for r in readings] == [9]
    assert seen_shapes and len(seen_shapes[0]) == 3


def test_reader_survives_engine_failure() -> None:
    def engine(_crop: np.ndarray) -> list[tuple[str, float]]:
        raise RuntimeError("boom")

    reader = JerseyNumberReader(engine=engine)
    assert reader.read_frame(np.zeros((100, 100, 3), np.uint8), BBox(0, 0, 90, 90)) == []


# -- الدمج في خط الأنابيب ---------------------------------------------------


class _FakeDetector:
    def detect(self, _frame):
        return [Detection(bbox=BBox(10, 10, 110, 190), confidence=0.9)]


class _FakeTracker:
    def __init__(self) -> None:
        self.track = PlayerTrack(track_id=1)

    def update(self, detections, timestamp):
        self.track.detections.extend(detections)
        self.track.timestamps.append(timestamp)
        return [self.track]


class _FakeAnalyzer:
    def analyze_all(self, tracks):
        return {track.track_id: {"sprint_count": 1} for track in tracks}


class _FakeAssessor:
    def assess_all(self, tracks, metrics_by_track):
        return []


class _FakeJerseyReader:
    def __init__(self) -> None:
        self.calls = 0
        self.votes: dict[int, list[JerseyReading]] = {}

    def read_frame(self, _image, _bbox):
        self.calls += 1
        return [JerseyReading(10, 0.9)]

    def add_votes(self, track_id, readings):
        self.votes.setdefault(track_id, []).extend(readings)

    def results(self):
        return {track_id: JerseyReading(10, 0.9) for track_id in self.votes}


def test_pipeline_reads_jerseys_and_merges_them_into_report() -> None:
    reader = _FakeJerseyReader()
    pipe = Pipeline(
        _FakeDetector(),
        _FakeTracker(),
        _FakeAnalyzer(),
        _FakeAssessor(),
        LiveState(),
        jersey_reader=reader,
        jersey_ocr_every=1,
    )
    frame = Frame(
        camera_id="cam-1",
        frame_index=0,
        timestamp=0.0,
        image=np.zeros((200, 200, 3), dtype=np.uint8),
    )

    pipe.process_frame(frame)
    report = SessionReportBuilder.to_dict(pipe.finalize("cam-1", 0.0, 1.0))

    assert reader.calls == 1
    assert report["players"]["1"]["jersey_number"] == 10
    assert report["players"]["1"]["jersey_confidence"] == 0.9
