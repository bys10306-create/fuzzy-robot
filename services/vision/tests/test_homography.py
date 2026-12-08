"""اختبارات معايرة أرضية الملعب (homography) وتكاملها مع المقاييس."""
from __future__ import annotations

import pytest

from src.analytics import PerformanceAnalyzer, PitchCalibration, compute_homography
from src.common.types import BBox, Detection, PlayerTrack


def _det(cx: float, cy: float) -> Detection:
    return Detection(bbox=BBox(cx - 5, cy - 5, cx + 5, cy + 5), confidence=0.9)


def _track(centers: list[tuple[float, float]], timestamps: list[float]) -> PlayerTrack:
    return PlayerTrack(
        track_id=1,
        detections=[_det(x, y) for x, y in centers],
        timestamps=list(timestamps),
    )


# -- رياضيات التحويل --------------------------------------------------------


def test_corners_map_to_pitch_rectangle() -> None:
    corners = [(100, 100), (900, 120), (880, 500), (120, 480)]
    cal = PitchCalibration.from_corners(corners, pitch_length_m=105, pitch_width_m=68)

    expected = [(0.0, 0.0), (105.0, 0.0), (105.0, 68.0), (0.0, 68.0)]
    for corner, target in zip(corners, expected):
        got = cal.pixel_to_pitch(corner)
        assert got[0] == pytest.approx(target[0], abs=1e-6)
        assert got[1] == pytest.approx(target[1], abs=1e-6)


def test_distance_on_known_rectangle() -> None:
    # مستطيل 1000×500 بكسل = 100×50 مترًا ⇒ 10 بكسل لكل متر.
    cal = PitchCalibration.from_corners(
        [(0, 0), (1000, 0), (1000, 500), (0, 500)],
        pitch_length_m=100,
        pitch_width_m=50,
    )

    assert cal.distance_m((0, 0), (100, 0)) == pytest.approx(10.0)
    assert cal.distance_m((0, 0), (0, 50)) == pytest.approx(5.0)
    assert cal.distance_m((0, 0), (1000, 500)) == pytest.approx((100**2 + 50**2) ** 0.5)
    assert cal.pixels_per_meter_at((500, 250)) == pytest.approx(10.0)


def test_perspective_scale_changes_with_position() -> None:
    # الجانب البعيد (y=0) أعرض بالبكسل من القريب (y=400) ⇒ مقياس أكبر في البعيد.
    cal = PitchCalibration.from_corners(
        [(0, 0), (1000, 0), (600, 400), (400, 400)],
        pitch_length_m=105,
        pitch_width_m=68,
    )

    far = cal.pixels_per_meter_at((500, 0))
    near = cal.pixels_per_meter_at((500, 400))
    assert far > near
    assert cal.distance_m((500, 0), (510, 0)) < cal.distance_m((500, 400), (510, 400))


def test_rejects_degenerate_points() -> None:
    with pytest.raises(ValueError):
        compute_homography(
            [(0, 0), (10, 10), (20, 20), (30, 30)],
            [(0, 0), (1, 0), (1, 1), (0, 1)],
        )


def test_rejects_wrong_point_count() -> None:
    with pytest.raises(ValueError):
        compute_homography([(0, 0), (1, 0), (1, 1)], [(0, 0), (1, 0), (1, 1)])


# -- التكامل مع مقاييس الأداء ----------------------------------------------


def test_analyzer_uses_homography_over_fixed_ppm() -> None:
    cal = PitchCalibration.from_corners(
        [(0, 0), (1000, 0), (1000, 500), (0, 500)],
        pitch_length_m=100,
        pitch_width_m=50,
    )
    track = _track([(100, 250), (200, 250)], [0.0, 1.0])

    with_homography = PerformanceAnalyzer(pixels_per_meter=1, pitch_calibration=cal)
    metrics = with_homography.analyze(track)
    # 100 بكسل = 10 أمتار → 10 m/s بدل 100 m/s بمقياس ثابت خاطئ (ppm=1).
    assert metrics["max_speed_mps"] == pytest.approx(10.0)
    assert metrics["total_distance_m"] == pytest.approx(10.0)

    fixed_scale = PerformanceAnalyzer(pixels_per_meter=1)
    assert fixed_scale.analyze(track)["max_speed_mps"] == pytest.approx(100.0)


def test_analysis_request_accepts_calibration() -> None:
    from src.analysis.models import AnalysisRequest

    request = AnalysisRequest(
        jobId="job-cal",
        academyId="academy-1",
        videoPath="data/soccer.mp4",
        calibration={
            "pointsPx": [[0, 0], [1000, 0], [1000, 500], [0, 500]],
            "pitchLengthM": 100,
            "pitchWidthM": 50,
        },
    )

    assert request.calibration is not None
    assert request.calibration.points_px[1] == (1000.0, 0.0)
    assert request.calibration.pitch_length_m == 100.0


def test_pipeline_disables_height_calibration_when_pitch_given() -> None:
    from analyze_video import _params, build_pipeline

    cal = PitchCalibration.from_corners([(0, 0), (1000, 0), (1000, 500), (0, 500)])
    pipeline = build_pipeline(_params(pitch_calibration=cal))

    assert pipeline.calibration is None
    assert pipeline.analyzer.pitch_calibration is cal
