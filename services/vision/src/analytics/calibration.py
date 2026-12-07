"""طبقة التحليل — المعايرة التلقائية: تقدير pixels_per_meter من طول اللاعب.

المشكلة: قيم ``pixels_per_meter`` في تحليل السرعة/المسافة إن كانت ثابتة
تخمينية (مضبوطة يدوياً لكاميرا واحدة) لا تصلح لأي تصوير آخر (زاوية/بُعد/دقّة
مختلفة) — تُنتج أرقام سرعة مطلقة غير موثوقة على فيديو جديد.

الحل هنا: نستغلّ أن طول اللاعب الحقيقي (واقفاً) شبه ثابت عبر البشر (~1.75م
وسطياً)، فارتفاع صندوق كشفه بالبكسل (bbox.y2 - bbox.y1) هو مقياس تقريبي
لمقدار "بكسل لكل متر" في ذلك الإطار. هذا **تقدير تقريبي** يفترض:
  * أن اللاعبين المكتشَفين واقفون تقريباً بكامل طولهم (لا انحناء/سقوط حادّ).
  * منظور الكاميرا معتدل (لا زاوية حادّة جداً تُقصّر الصندوق العمودي).
يتحسّن هذا التقدير مستقبلاً باستخدام homography لأرضية الملعب، لكنه يعطي
مقياساً واقعياً على أي فيديو (بثّ مباشر أو هاتف) دون الحاجة لمعايرة يدوية.
"""
from __future__ import annotations

import logging
from collections import deque

from src.common.types import Detection

logger = logging.getLogger(__name__)

# الطول الافتراضي للاعب واقفاً (متر) — وسطي معقول لكرة القدم
_DEFAULT_PLAYER_HEIGHT_M = 1.75
# أدنى عدد لاعبين لعيّنة موثوقة (أقل من ذلك: تقدير هشّ جداً)
_DEFAULT_MIN_PLAYERS = 3


def estimate_pixels_per_meter(
    detections: list[Detection],
    *,
    assumed_player_height_m: float = _DEFAULT_PLAYER_HEIGHT_M,
    min_players: int = _DEFAULT_MIN_PLAYERS,
) -> float | None:
    """تقدير pixels_per_meter من وسيط ارتفاع صناديق اللاعبين المكتشَفين.

    نحسب ارتفاع كل صندوق (y2 - y1) بالبكسل، نأخذ الوسيط (median) عبر كل
    اللاعبين (متين ضدّ الشذوذ: لاعب منحنٍ أو صندوق خاطئ)، ثم نقسمه على
    الطول الافتراضي بالمتر لنحصل على بكسل/متر.

    Args:
        detections: كشوفات اللاعبين في إطار واحد (أو دفعة إطارات).
        assumed_player_height_m: الطول الافتراضي للاعب واقفاً (متر).
        min_players: أدنى عدد كشوفات صالحة (ارتفاع > 0) لقبول التقدير.

    Returns:
        pixels_per_meter المقدَّر، أو None إن كانت العيّنة غير كافية
        (أقل من ``min_players`` كشفاً بارتفاع موجب).
    """
    if assumed_player_height_m <= 0:
        return None

    heights_px = [
        det.bbox.y2 - det.bbox.y1
        for det in detections
        if (det.bbox.y2 - det.bbox.y1) > 0
    ]

    if len(heights_px) < min_players:
        logger.debug(
            "عيّنة لاعبين غير كافية للمعايرة (%d < %d) — إرجاع None",
            len(heights_px), min_players,
        )
        return None

    median_height_px = _median(heights_px)
    ppm = median_height_px / assumed_player_height_m
    return ppm


class RunningCalibration:
    """معايرة متحرّكة: تجمّع تقديرات ppm عبر عدّة إطارات وتعطي وسيطاً مستقرّاً.

    تفادياً لتذبذب ``pixels_per_meter`` إطاراً لإطار (بسبب لاعب منحنٍ صدفةً أو
    كشف خاطئ عابر)، نراكم تقديرات كل إطار في نافذة محدودة الحجم ونُرجع وسيط
    النافذة كقيمة "الحالية" المستقرّة نسبياً.
    """

    def __init__(
        self,
        *,
        assumed_player_height_m: float = _DEFAULT_PLAYER_HEIGHT_M,
        min_players: int = _DEFAULT_MIN_PLAYERS,
        window_size: int = 30,
    ) -> None:
        self.assumed_player_height_m = float(assumed_player_height_m)
        self.min_players = int(min_players)
        self._history: deque[float] = deque(maxlen=max(1, int(window_size)))

    def update(self, detections: list[Detection]) -> float | None:
        """إضافة تقدير إطار جديد (إن كانت العيّنة كافية) وإرجاع القيمة الحالية."""
        ppm = estimate_pixels_per_meter(
            detections,
            assumed_player_height_m=self.assumed_player_height_m,
            min_players=self.min_players,
        )
        if ppm is not None:
            self._history.append(ppm)
        return self.current()

    def current(self) -> float | None:
        """القيمة الحالية المستقرّة (وسيط النافذة المتحرّكة)، أو None بلا عيّنات بعد."""
        if not self._history:
            return None
        return _median(list(self._history))


def _median(values: list[float]) -> float:
    """الوسيط — أساس متين ضدّ الشذوذ (نفس نمط analytics/metrics.py)."""
    ordered = sorted(values)
    n = len(ordered)
    mid = n // 2
    if n % 2:
        return ordered[mid]
    return (ordered[mid - 1] + ordered[mid]) / 2.0
