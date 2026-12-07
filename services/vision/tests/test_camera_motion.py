"""اختبارات تعويض حركة الكاميرا: رياضيات خالصة + مطابقة وهمية + cv2 حقيقي.

نفس نمط test_ball.py: نحقن frame_matcher وهمياً لاختبار التراكم/التركيب
بمعزل عن cv2، ثم اختبار واحد حقيقي مع cv2/numpy لتقدير إزاحة معروفة.
"""
from __future__ import annotations

import numpy as np
import pytest

from src.vision.camera_motion import (
    IDENTITY,
    CameraMotionEstimator,
    apply_affine,
    compose_affine,
    invert_affine,
)


# -- (أ) رياضيات خالصة: compose_affine و apply_affine ------------------------


def test_apply_affine_identity_keeps_point():
    assert apply_affine((3.0, 4.0), IDENTITY) == (3.0, 4.0)


def test_apply_affine_translation():
    translate = (1.0, 0.0, 10.0, 0.0, 1.0, -5.0)
    assert apply_affine((0.0, 0.0), translate) == (10.0, -5.0)


def test_apply_affine_scaling():
    scale = (2.0, 0.0, 0.0, 0.0, 2.0, 0.0)
    assert apply_affine((3.0, 4.0), scale) == (6.0, 8.0)


def test_compose_affine_two_translations():
    t1 = (1.0, 0.0, 5.0, 0.0, 1.0, 0.0)   # إزاحة x بمقدار 5
    t2 = (1.0, 0.0, 3.0, 0.0, 1.0, 2.0)   # إزاحة (3, 2)
    composed = compose_affine(t1, t2)  # طبّق t2 ثم t1
    assert apply_affine((0.0, 0.0), composed) == (8.0, 2.0)


def test_compose_affine_matches_sequential_application():
    a = (1.0, 0.0, 2.0, 0.0, 1.0, -1.0)
    b = (2.0, 0.0, 0.0, 0.0, 2.0, 0.0)
    composed = compose_affine(a, b)
    point = (3.0, 4.0)
    assert apply_affine(point, composed) == apply_affine(apply_affine(point, b), a)


def test_invert_affine_roundtrip():
    m = (1.0, 0.0, 10.0, 0.0, 1.0, -3.0)
    inv = invert_affine(m)
    point = (5.0, 7.0)
    assert apply_affine(apply_affine(point, m), inv) == pytest.approx(point)


def test_invert_affine_raises_on_singular_matrix():
    singular = (1.0, 1.0, 0.0, 1.0, 1.0, 0.0)  # محدِّد صفري
    with pytest.raises(ValueError):
        invert_affine(singular)


# -- (ب) التراكم عبر عدة إطارات بحقن frame_matcher وهمي ----------------------


def test_estimator_first_frame_returns_identity():
    estimator = CameraMotionEstimator(frame_matcher=lambda p, c: IDENTITY)
    result = estimator.update("frame-0")
    assert result == IDENTITY


def test_estimator_accumulates_known_shifts_keeps_static_point_fixed():
    """الكاميرا "تتحرّك" بإزاحات معروفة؛ نقطة ثابتة بالملعب يجب أن تبقى ثابتة
    في الإحداثيات المرجعية بعد التعويض."""
    # كل استدعاء (بعد الأول) يرجّع تحويل الحركة بين الحالي والسابق (حالي -> سابق)
    shifts = iter([
        (1.0, 0.0, -5.0, 0.0, 1.0, 0.0),   # الكاميرا تحرّكت +5 على x
        (1.0, 0.0, -3.0, 0.0, 1.0, 2.0),   # ثم +3 على x و -2 على y
    ])

    def fake_matcher(prev_image, curr_image):
        return next(shifts)

    estimator = CameraMotionEstimator(frame_matcher=fake_matcher)

    # نقطة ثابتة في الملعب (بإحداثيات المرجعي=الإطار الأول): (50, 50)
    # خطوة الحركة (حالي->سابق) الأولى: (x-5, y)؛ فنقطة الملعب في frame-1
    # (بإحداثيات frame-1 نفسها) تُعطى بحل x_prev = x_curr - 5 => x_curr = x_prev + 5

    m0 = estimator.update("frame-0")  # مرجعي
    assert apply_affine((50.0, 50.0), m0) == (50.0, 50.0)

    m1 = estimator.update("frame-1")
    point_in_frame1 = (55.0, 50.0)  # كما تظهر بعد إزاحة الكاميرا (x_prev = 55-5 = 50)
    assert apply_affine(point_in_frame1, m1) == pytest.approx((50.0, 50.0))

    m2 = estimator.update("frame-2")
    # الخطوة الثانية (حالي->سابق): (x-3, y+2)؛ لتصل نقطة الملعب (50,50) بإحداثيات
    # frame-1 إلى (55,50)، نحل: 55 = x-3, 50 = y+2 -> frame-2 = (58, 48)
    point_in_frame2 = (58.0, 48.0)
    assert apply_affine(point_in_frame2, m2) == pytest.approx((50.0, 50.0))


def test_estimator_falls_back_to_identity_when_matcher_fails():
    """فشل التقدير (None) لا يجب أن يكسر؛ يُستعمل تحويل الهوية لتلك الخطوة."""
    estimator = CameraMotionEstimator(frame_matcher=lambda p, c: None)
    estimator.update("frame-0")
    m1 = estimator.update("frame-1")
    assert m1 == IDENTITY


def test_estimator_zero_motion_stays_identity():
    estimator = CameraMotionEstimator(frame_matcher=lambda p, c: IDENTITY)
    estimator.update("frame-0")
    m1 = estimator.update("frame-1")
    m2 = estimator.update("frame-2")
    assert m1 == IDENTITY
    assert m2 == IDENTITY


# -- (ج) اختبار cv2 حقيقي: صورة نمطية مُزاحة بمقدار معروف --------------------


def test_estimator_recovers_known_translation_with_real_cv2():
    rng = np.random.default_rng(42)
    base = np.zeros((240, 320), dtype=np.uint8)
    # نمط غني بالتفاصيل (ضجيج + مستطيلات) حتى تجد goodFeaturesToTrack زوايا كافية
    noise = rng.integers(0, 255, size=base.shape, dtype=np.uint8)
    base = noise.copy()
    for (x, y, w, h) in [(30, 30, 40, 40), (150, 80, 50, 30), (200, 150, 60, 60)]:
        base[y:y + h, x:x + w] = 255

    prev_gray = base
    dx, dy = 7, 4  # إزاحة معروفة (بكسل)
    curr_gray = np.roll(np.roll(base, dy, axis=0), dx, axis=1)

    prev_bgr = np.stack([prev_gray] * 3, axis=-1)
    curr_bgr = np.stack([curr_gray] * 3, axis=-1)

    estimator = CameraMotionEstimator()
    estimator.update(prev_bgr)
    m = estimator.update(curr_bgr)

    # الإطار الحالي (المُزاح) يُحوَّل إلى إحداثيات المرجعي (الأول)؛ نقطة انتقلت
    # بمقدار (dx, dy) في curr يجب أن تعود قريباً لمكانها الأصلي بعد التطبيق.
    point_in_curr = (100.0 + dx, 100.0 + dy)
    recovered = apply_affine(point_in_curr, m)
    assert recovered == pytest.approx((100.0, 100.0), abs=2.0)
