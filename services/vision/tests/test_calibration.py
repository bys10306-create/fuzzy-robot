"""اختبارات المعايرة التلقائية لـ pixels_per_meter من طول اللاعب.

نبني صناديق لاعبين بارتفاعات معروفة بالبكسل ونتحقق أن التقدير يطابق
الحساب اليدوي (ارتفاع الوسيط / الطول الافتراضي).
"""
from __future__ import annotations

from src.analytics import RunningCalibration, estimate_pixels_per_meter
from src.common.types import BBox, Detection


def _player_det(height_px: float) -> Detection:
    """كشف لاعب بارتفاع صندوق معروف (x عشوائي، y1=0)."""
    return Detection(bbox=BBox(0, 0, 10, height_px), confidence=0.9)


# -- (أ) ارتفاع معروف 175px والطول الافتراضي 1.75م → ppm = 100 --------------


def test_estimate_ppm_known_height():
    detections = [_player_det(175.0) for _ in range(3)]
    ppm = estimate_pixels_per_meter(detections, assumed_player_height_m=1.75)
    assert ppm == 100.0


# -- (ب) الوسيط عبر عدّة لاعبين بارتفاعات مختلفة (متين ضدّ الشاذّ) ------------


def test_estimate_ppm_uses_median_across_players():
    # ارتفاعات: 170, 175, 180, 500 (شاذّ) — الوسيط بين 175 و180 = 177.5
    detections = [
        _player_det(170.0),
        _player_det(175.0),
        _player_det(180.0),
        _player_det(500.0),
    ]
    ppm = estimate_pixels_per_meter(detections, assumed_player_height_m=1.75)
    assert ppm == 177.5 / 1.75


# -- (ج) عيّنة غير كافية (أقل من min_players) → None ------------------------


def test_estimate_ppm_insufficient_sample_returns_none():
    detections = [_player_det(175.0), _player_det(180.0)]  # عددان فقط
    ppm = estimate_pixels_per_meter(detections, min_players=3)
    assert ppm is None


def test_estimate_ppm_no_players_returns_none():
    ppm = estimate_pixels_per_meter([])
    assert ppm is None


def test_estimate_ppm_ignores_zero_height_boxes():
    detections = [
        _player_det(175.0),
        _player_det(175.0),
        _player_det(175.0),
        Detection(bbox=BBox(0, 0, 10, 0), confidence=0.9),  # ارتفاع صفري
    ]
    ppm = estimate_pixels_per_meter(detections, min_players=3)
    assert ppm == 100.0


# -- (د) RunningCalibration يستقرّ عبر عدّة إطارات ---------------------------


def test_running_calibration_returns_none_before_any_valid_update():
    calib = RunningCalibration(min_players=3)
    assert calib.current() is None
    # تحديث بعيّنة غير كافية لا يضيف شيئاً
    calib.update([_player_det(175.0)])
    assert calib.current() is None


def test_running_calibration_stabilizes_with_median():
    calib = RunningCalibration(min_players=3, window_size=10)
    # إطارات متتالية بنفس الارتفاع تقريباً، مع طفرة واحدة شاذّة
    for _ in range(5):
        calib.update([_player_det(175.0) for _ in range(3)])
    # إطار شاذّ (كشف خاطئ يرفع الارتفاع كثيراً) لا يجب أن يقلب النتيجة كلياً
    calib.update([_player_det(900.0) for _ in range(3)])
    result = calib.current()
    assert result is not None
    # الوسيط عبر النافذة يبقى قريباً من 100 رغم الطفرة الأخيرة
    assert abs(result - 100.0) < 5.0
