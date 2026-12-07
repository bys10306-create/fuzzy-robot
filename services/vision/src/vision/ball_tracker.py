"""طبقة الرؤية — تتبّع الكرة: بناء/تحديث BallTrack واحد عبر الإطارات.

تستهلك مخرجات BallDetector (BallDetection | None) وتنتج كائن `BallTrack`
واحداً (src.common.types) يراكم كل كشفات الكرة عبر الزمن. على عكس
PlayerTracker لا حاجة لمطابقة nearest-neighbor بين عدة كائنات لأن الكرة
كائن واحد فقط؛ يكفي تجاهل الإطارات التي غابت فيها الكرة (occlusion) دون كسر.

بوّابة المعقولية الفيزيائية: كشف الكرة (خصوصاً من نموذج عام كـYOLO) قد يقفز
أحياناً لجسم آخر شبيه لإطار واحد (كرة أخرى، رأس لاعب، إعلان دائري...)، فتُحسب
سرعة وهمية بمئات m/s تُفسَّر خطأً كـ"تسديدة". نرفض هنا أي كشف جديد تتجاوز
سرعته المحسوبة (من آخر كشف مقبول) عتبة قصوى معقولة فيزيائياً.
"""
from __future__ import annotations

import logging

from src.common.types import BallDetection, BallTrack

logger = logging.getLogger(__name__)

# أقصى سرعة واقعية لكرة قدم حقيقية (m/s) تُستعمل لضبط العتبة ديناميكياً من ppm
_DEFAULT_MAX_BALL_SPEED_MPS = 45.0


class BallTracker:
    """متتبّع الكرة: يراكم كشفات الكرة عبر الإطارات في BallTrack واحد.

    عند غياب الكرة في إطار ما (None) — بسبب انسداد الرؤية مثلاً — يتجاهل
    الاستدعاء بلا كسر ولا إضافة كشف/زمن جديدين، فيبقى المسار متماسكاً.

    بوّابة السرعة (اختيارية، ``max_ball_speed_px_per_s``): إن كانت السرعة بين
    آخر كشف مقبول والكشف الجديد (بكسل/ثانية) تتجاوز العتبة، يُرفَض الكشف
    الجديد (يُعامَل كأنه غياب — لا يُضاف للمسار) لأنه على الأرجح قفزة كشف
    خاطئة لا حركة كرة حقيقية. القيمة الافتراضية ``None`` تعني بلا بوّابة
    إطلاقاً — توافق خلفي كامل مع الاستخدام القديم.
    """

    def __init__(self, max_ball_speed_px_per_s: float | None = None) -> None:
        # المسار الوحيد المتراكم عبر كل الاستدعاءات
        self._track = BallTrack()
        # عتبة السرعة القصوى (بكسل/ث)؛ None = بلا بوّابة (توافق خلفي)
        self.max_ball_speed_px_per_s = max_ball_speed_px_per_s

    def set_max_speed_from_ppm(
        self, pixels_per_meter: float | None, max_mps: float = _DEFAULT_MAX_BALL_SPEED_MPS
    ) -> None:
        """ضبط عتبة السرعة القصوى ديناميكياً من معايرة pixels_per_meter حالية.

        يُستعمل مع المعايرة التلقائية (src.analytics.calibration): تُقدَّر
        ppm من طول اللاعب، ثم تُترجَم مباشرة لعتبة بكسل/ثانية بضرب أقصى سرعة
        واقعية لكرة قدم (افتراضياً ~45 m/s تغطي أقوى التسديدات المسجَّلة).

        إن كانت ``pixels_per_meter`` غير صالحة (None أو <= 0) لا تُغيَّر
        العتبة الحالية (تبقى كما كانت — قد تكون None، أي بلا بوّابة).
        """
        if pixels_per_meter is None or pixels_per_meter <= 0:
            logger.debug("ppm غير صالح لضبط عتبة سرعة الكرة — تجاهل التحديث")
            return
        self.max_ball_speed_px_per_s = pixels_per_meter * max_mps

    def update(self, ball_detection: BallDetection | None, timestamp: float) -> BallTrack:
        """تحديث مسار الكرة بكشف إطار جديد (أو None عند الغياب) وإرجاعه.

        عند None: نتجاهل الإطار (الكرة غير مرئية) دون تعديل المسار.

        عند وجود كشف جديد وبوّابة سرعة مفعّلة (``max_ball_speed_px_per_s``
        ليست None) ووجود كشف سابق مقبول: نحسب السرعة (مسافة إقليدية بين
        المركزين / فرق الزمن). إن تجاوزت السرعة العتبة نرفض الكشف الجديد
        (لا نضيفه، كأنه غياب). أول كشف يُقبل دائماً (لا كشف سابق للمقارنة).
        ``dt <= 0`` (زمن رجوعي/متساوٍ) لا يُستعمل لحساب سرعة، فيُقبل الكشف.
        """
        if ball_detection is None:
            logger.debug("لا كشف للكرة في الطابع الزمني %s — تجاهُل الإطار", timestamp)
            return self._track

        if self.max_ball_speed_px_per_s is not None and self._track.detections:
            prev_detection = self._track.detections[-1]
            prev_timestamp = self._track.timestamps[-1]
            dt = timestamp - prev_timestamp
            if dt > 0:
                distance_px = _euclidean(
                    prev_detection.bbox.center, ball_detection.bbox.center
                )
                speed_px_per_s = distance_px / dt
                if speed_px_per_s > self.max_ball_speed_px_per_s:
                    logger.debug(
                        "كشف كرة مرفوض: سرعة %.1f px/s تتجاوز العتبة %.1f px/s "
                        "عند الطابع الزمني %s — قفزة كشف محتملة",
                        speed_px_per_s, self.max_ball_speed_px_per_s, timestamp,
                    )
                    return self._track

        self._track.detections.append(ball_detection)
        self._track.timestamps.append(timestamp)
        return self._track


def _euclidean(a: tuple[float, float], b: tuple[float, float]) -> float:
    """المسافة الإقليدية بين نقطتين (مركزَي صندوقين)."""
    return ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5
