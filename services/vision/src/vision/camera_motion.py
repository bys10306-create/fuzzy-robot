"""طبقة الرؤية — تعويض حركة الكاميرا (camera motion compensation).

المشكلة: على فيديو بكاميرا متحرّكة (بثّ تلفزيوني/هاتف) تُقاس حركة اللاعبين
والكرة نسبةً للإطار المتحرّك لا للملعب، فتنفجر السرعات المحسوبة لاحقاً.
هذه الوحدة تقدّر تحويلاً affine 2x3 تراكمياً يحوّل إحداثيات الإطار الحالي
إلى إحداثيات الإطار المرجعي (أول إطار)، ليستعمله الأنبوب (pipeline) في
تحويل مراكز الكشوفات قبل التتبّع/التحليل.

اتفاقية التحويل: تحويل affine 2x3 بالشكل [[a, b, tx], [c, d, ty]] يُطبَّق
على نقطة عمود (x, y, 1) فيعطي نقطة في فضاء الإطار *المرجعي*. المركّب
compose_affine(a, b) يعني: طبّق b أولاً ثم a (تركيب دوال قياسي a∘b).
التراكم: cumulative_new = compose_affine(motion_ref_from_prev، ... )
حيث يُقدَّر التحويل بين كل إطارين متتاليين (من الحالي إلى السابق) ثم
يُركَّب مع التراكمي السابق (من السابق إلى المرجعي).
"""
from __future__ import annotations

import logging
from typing import Callable

logger = logging.getLogger(__name__)

# تحويل الهوية: لا إزاحة ولا دوران ولا تكبير
IDENTITY: tuple[float, float, float, float, float, float] = (1.0, 0.0, 0.0, 0.0, 1.0, 0.0)

Affine = tuple[float, float, float, float, float, float]
FrameMatcher = Callable[[object, object], "Affine | None"]


# -- رياضيات خالصة (بدون cv2/numpy) قابلة للاختبار باستقلال -------------------


def compose_affine(a: Affine, b: Affine) -> Affine:
    """تركيب تحويلين 2x3: النتيجة تعادل تطبيق b أولاً ثم a (a∘b).

    كل تحويل بالشكل (a11, a12, tx, a21, a22, ty) يمثّل المصفوفة:
        [[a11, a12, tx],
         [a21, a22, ty],
         [0,   0,   1]]
    """
    a11, a12, atx, a21, a22, aty = a
    b11, b12, btx, b21, b22, bty = b

    c11 = a11 * b11 + a12 * b21
    c12 = a11 * b12 + a12 * b22
    ctx = a11 * btx + a12 * bty + atx

    c21 = a21 * b11 + a22 * b21
    c22 = a21 * b12 + a22 * b22
    cty = a21 * btx + a22 * bty + aty

    return (c11, c12, ctx, c21, c22, cty)


def apply_affine(point: tuple[float, float], m: Affine) -> tuple[float, float]:
    """تطبيق تحويل affine 2x3 على نقطة (x, y) وإرجاع (x', y')."""
    x, y = point
    a11, a12, tx, a21, a22, ty = m
    return (a11 * x + a12 * y + tx, a21 * x + a22 * y + ty)


def invert_affine(m: Affine) -> Affine:
    """عكس تحويل affine 2x3. يرفع ValueError إن كان غير قابل للعكس (محدِّد صفري)."""
    a11, a12, tx, a21, a22, ty = m
    det = a11 * a22 - a12 * a21
    if abs(det) < 1e-12:
        raise ValueError("تحويل affine غير قابل للعكس (محدِّد صفري تقريباً)")

    inv11 = a22 / det
    inv12 = -a12 / det
    inv21 = -a21 / det
    inv22 = a11 / det

    inv_tx = -(inv11 * tx + inv12 * ty)
    inv_ty = -(inv21 * tx + inv22 * ty)

    return (inv11, inv12, inv_tx, inv21, inv22, inv_ty)


# -- المطابقة الافتراضية عبر cv2 (استيراد كسول) ------------------------------


def _default_frame_matcher(prev_image, curr_image) -> Affine | None:
    """تقدير تحويل affine بين إطارين متتاليين (من curr إلى prev) عبر cv2.

    يستخرج نقاطاً مميّزة (goodFeaturesToTrack) من الإطار السابق، يتتبّعها في
    الإطار الحالي (calcOpticalFlowPyrLK)، ثم يقدّر تحويلاً جزئياً
    (estimateAffinePartial2D: إزاحة + دوران + تكبير موحّد) من نقاط الإطار
    الحالي إلى نقاط الإطار السابق. يُرجع None عند نقص المطابقات أو فشل التقدير.
    """
    import cv2  # استيراد كسول: فقط عند الاستخدام الحقيقي
    import numpy as np

    prev_gray = cv2.cvtColor(prev_image, cv2.COLOR_BGR2GRAY) if prev_image.ndim == 3 else prev_image
    curr_gray = cv2.cvtColor(curr_image, cv2.COLOR_BGR2GRAY) if curr_image.ndim == 3 else curr_image

    prev_pts = cv2.goodFeaturesToTrack(
        prev_gray, maxCorners=200, qualityLevel=0.01, minDistance=8
    )
    if prev_pts is None or len(prev_pts) < 6:
        logger.debug("نقاط مميّزة غير كافية لتقدير حركة الكاميرا")
        return None

    curr_pts, status, _err = cv2.calcOpticalFlowPyrLK(prev_gray, curr_gray, prev_pts, None)
    if curr_pts is None or status is None:
        return None

    mask = status.reshape(-1).astype(bool)
    good_prev = prev_pts[mask]
    good_curr = curr_pts[mask]
    if len(good_prev) < 6:
        logger.debug("مطابقات صالحة غير كافية بعد الفلترة")
        return None

    m, inliers = cv2.estimateAffinePartial2D(good_curr, good_prev)
    if m is None:
        logger.debug("فشل تقدير التحويل affine بين الإطارين")
        return None

    a11, a12, tx = m[0]
    a21, a22, ty = m[1]
    return (float(a11), float(a12), float(tx), float(a21), float(a22), float(ty))


class CameraMotionEstimator:
    """يقدّر ويراكم تحويل affine يحوّل إحداثيات الإطار الحالي إلى المرجعي.

    عند كل استدعاء update(image) يقدَّر تحويل الحركة بين الإطار الحالي
    والسابق عبر frame_matcher قابل للحقن (افتراضياً يستعمل cv2)، ثم يُركَّب
    مع التحويل التراكمي السابق للحصول على تحويل من الحالي إلى المرجعي (أول
    إطار). أول استدعاء يُرجع تحويل الهوية دائماً.
    """

    def __init__(self, *, frame_matcher: FrameMatcher = _default_frame_matcher) -> None:
        # الدالة القابلة للحقن لتقدير الحركة بين إطارين (اختبار بلا cv2)
        self._matcher = frame_matcher

        # آخر صورة رُئيت (للمطابقة مع الإطار التالي)
        self._prev_image: object | None = None
        # التحويل التراكمي الحالي: من الإطار الحالي إلى المرجعي
        self._cumulative: Affine = IDENTITY

    def update(self, image) -> Affine:
        """تحديث المقدّر بإطار جديد وإرجاع التحويل التراكمي (حالي → مرجعي)."""
        if self._prev_image is None:
            # أول إطار: هو نفسه المرجعي، فالتحويل هوية
            self._prev_image = image
            self._cumulative = IDENTITY
            return self._cumulative

        step = self._matcher(self._prev_image, image)
        if step is None:
            # فشل التقدير: لا نكسر، نفترض عدم حركة لهذه الخطوة
            logger.warning("تعذّر تقدير حركة الكاميرا بين الإطارين؛ استُخدمت الهوية")
            step = IDENTITY

        # step: من الحالي إلى السابق. self._cumulative (القديم): من السابق إلى المرجعي
        # التركيب: من الحالي إلى المرجعي = cumulative_old ∘ step
        self._cumulative = compose_affine(self._cumulative, step)
        self._prev_image = image
        return self._cumulative
