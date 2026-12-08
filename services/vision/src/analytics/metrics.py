"""طبقة التحليل — تحويل مسارات اللاعبين (PlayerTrack) إلى مقاييس أداء رقمية.

تستهلك هذه الطبقة كائنات `PlayerTrack` (src.common.types) — فيها detections[]
مرتّبة زمنياً وtimestamps[] مقابِلة — وتنتج dict مقاييس لكل track_id جاهزاً
للوضع في `SessionReport.metrics`.

المقاييس المحسوبة لكل لاعب:
  * السرعات (m/s): الحالية والمتوسّطة والقصوى — من فروق مراكز الصناديق
    مقسومة على فروق الأزمنة، بعد تحويل البكسل→متر وتنعيم بنافذة متحرّكة.
  * total_distance_m: مجموع المسافات بين المواضع المتتالية (متر).
  * sprint_count: عدد مرّات تجاوز السرعة عتبة sprint_speed_mps (لكل عبور صاعد).
  * kick_events: أوقات (timestamps) لأحداث ركل/تسديد تقريبية.

تحذير مهم بخصوص "الشوت":
    لا نتتبّع الكرة بعد. لذلك `kick_events` هي heuristic مبنية حصراً على طفرة
    مفاجئة في سرعة الكاحل (keypoint 15/16 بتنسيق COCO). هذا يكشف *حركة رجل*
    شبيهة بالركلة فقط، ولا يقيس **سرعة الكرة الفعلية للشوت** — تلك تتطلّب
    تتبّع الكرة (طبقة مستقبلية). لا تُفسَّر هذه الأحداث كقياس لقوة/سرعة التسديد.
"""
from __future__ import annotations

import logging

from src.analytics.homography import PitchCalibration
from src.common.types import Detection, PlayerTrack

logger = logging.getLogger(__name__)

# فهارس الكاحلين في تنسيق COCO (17 مفصلاً)
_LEFT_ANKLE_IDX = 15
_RIGHT_ANKLE_IDX = 16

# أدنى ثقة لاعتماد مفصل الكاحل في كشف الركلة
_MIN_KEYPOINT_CONF = 0.3

# عامل العتبة النسبية لطفرة سرعة الكاحل (× متوسّط سرعة الكاحل)
_KICK_SPIKE_FACTOR = 3.0
# حدّ أدنى مطلق (بكسل/ث) حتى لا تُطلق طفرات على مسار شبه ساكن
_KICK_MIN_ABS_SPEED = 50.0


class PerformanceAnalyzer:
    """محلّل الأداء: يحوّل مسار لاعب إلى dict مقاييس رقمية.

    يعتمد رياضيات بايثون خالصة (بلا numpy) تفادياً للتبعيات. كل الأطوال
    بالبكسل تُحوَّل إلى متر عبر ``pixels_per_meter``، وكل الأزمنة بالثواني.
    """

    def __init__(
        self,
        pixels_per_meter: float,
        analytics_config: dict | None = None,
        sprint_speed_mps: float = 7.0,
        pitch_calibration: PitchCalibration | None = None,
    ) -> None:
        # معايرة تحويل البكسل→متر (تُؤخذ من cameras[].pixels_per_meter)
        self.pixels_per_meter = float(pixels_per_meter) if pixels_per_meter else 1.0
        # عند توفّر homography للملعب تتقدّم على مقياس طول اللاعب الثابت،
        # لأن المقياس يتغيّر مع الموضع بسبب المنظور.
        self.pitch_calibration = pitch_calibration
        analytics_config = analytics_config or {}
        # نافذة التنعيم المتحرّك للسرعة (بعدد العيّنات)؛ 1 = بلا تنعيم
        self.smoothing_window = max(1, int(analytics_config.get("smoothing_window", 1) or 1))
        # عتبة اعتبار السرعة "سبرنت" (m/s)
        self.sprint_speed_mps = float(sprint_speed_mps)

    # -- الواجهة العامة -----------------------------------------------------

    def analyze(self, track: PlayerTrack) -> dict:
        """حساب مقاييس الأداء لمسار لاعب واحد وإرجاعها كـ dict.

        الحالات الحديّة: مسار بإطار واحد (أو صفر) → كل السرعات والمسافة 0؛
        الأزمنة المتساوية → تُتخطّى القسمة على صفر (لا سرعة لتلك الفجوة).
        """
        centers = [self._center(det) for det in track.detections]
        timestamps = list(track.timestamps)

        # السرعات اللحظية الخام (m/s) بين كل موضعين متتاليين
        raw_speeds = self._instant_speeds(centers, timestamps)
        # التنعيم بنافذة متحرّكة لتقليل الضجيج
        smoothed = self._moving_average(raw_speeds, self.smoothing_window)

        total_distance_m = self._total_distance(centers)
        current_speed = smoothed[-1] if smoothed else 0.0
        avg_speed = sum(smoothed) / len(smoothed) if smoothed else 0.0
        max_speed = max(smoothed) if smoothed else 0.0
        sprint_count = self._count_sprints(smoothed)
        kick_events = self._detect_kick_events(track.detections, timestamps)
        peak_speed_timestamp = self._peak_speed_timestamp(centers, timestamps)

        return {
            "current_speed_mps": round(current_speed, 4),
            "avg_speed_mps": round(avg_speed, 4),
            "max_speed_mps": round(max_speed, 4),
            "total_distance_m": round(total_distance_m, 4),
            "sprint_count": sprint_count,
            "kick_events": kick_events,
            "peak_speed_timestamp": peak_speed_timestamp,
        }

    def analyze_all(self, tracks: list[PlayerTrack]) -> dict:
        """حساب المقاييس لكل المسارات وإرجاع {track_id: metrics_dict}.

        الشكل متوافق مباشرة مع ``SessionReport.metrics``.
        """
        return {track.track_id: self.analyze(track) for track in tracks}

    # -- مساعدات هندسية -----------------------------------------------------

    @staticmethod
    def _center(detection: Detection) -> tuple[float, float]:
        """مركز صندوق الكشف بالبكسل."""
        return detection.bbox.center

    def _distance_m(self, a: tuple[float, float], b: tuple[float, float]) -> float:
        """تحويل مسافة بين موضعين إلى متر (عبر homography إن توفّرت)."""
        if self.pitch_calibration is not None:
            return self.pitch_calibration.distance_m(a, b)
        return _euclidean(a, b) / self.pixels_per_meter

    def _instant_speeds(
        self,
        centers: list[tuple[float, float]],
        timestamps: list[float],
    ) -> list[float]:
        """السرعات اللحظية (m/s) بين كل موضعين متتاليين.

        نتجاهل أي فجوة زمنية ≤ 0 (أزمنة متساوية/رجوعية) لتفادي القسمة على صفر.
        """
        speeds: list[float] = []
        n = min(len(centers), len(timestamps))
        for i in range(1, n):
            dt = timestamps[i] - timestamps[i - 1]
            if dt <= 0:
                continue  # أزمنة متساوية أو غير متصاعدة: لا سرعة لهذه الفجوة
            dist_m = self._distance_m(centers[i - 1], centers[i])
            speeds.append(dist_m / dt)
        return speeds

    def _total_distance(self, centers: list[tuple[float, float]]) -> float:
        """مجموع المسافات (متر) بين المواضع المتتالية على المسار كاملاً."""
        total_m = 0.0
        for i in range(1, len(centers)):
            total_m += self._distance_m(centers[i - 1], centers[i])
        return total_m

    @staticmethod
    def _moving_average(values: list[float], window: int) -> list[float]:
        """تنعيم بمتوسّط متحرّك بنافذة ``window`` (متمركزة على العنصر ونهايته)."""
        if window <= 1 or not values:
            return list(values)
        smoothed: list[float] = []
        for i in range(len(values)):
            start = max(0, i - window + 1)
            chunk = values[start : i + 1]
            smoothed.append(sum(chunk) / len(chunk))
        return smoothed

    def _count_sprints(self, speeds: list[float]) -> int:
        """عدّ السبرنتات: كل عبور *صاعد* للعتبة يُحتسب مرّة واحدة.

        نعدّ الانتقال من (دون العتبة) إلى (فوقها أو تساويها) حتى لا نضاعف
        العدّ لبقاء السرعة عالية عبر عدّة عيّنات متتالية.
        """
        count = 0
        was_above = False
        for s in speeds:
            is_above = s >= self.sprint_speed_mps
            if is_above and not was_above:
                count += 1
            was_above = is_above
        return count

    # -- كشف الركلة (heuristic من حركة الكاحل فقط) ---------------------------

    def _detect_kick_events(
        self,
        detections: list[Detection],
        timestamps: list[float],
    ) -> list[float]:
        """كشف تقريبي لأحداث الركل من طفرة سرعة الكاحل — لا يقيس سرعة الكرة.

        نحسب سرعة أسرع كاحلٍ موثوق (يسار/يمين، ثقة ≥ عتبة) بين كل إطارين،
        ثم نعتبر طفرةً كل عيّنة تتجاوز مضاعفاً من *وسيط* سرعة الكاحل وحدّاً
        أدنى مطلقاً. نستعمل الوسيط (median) لا المتوسّط لأنه متين ضدّ الطفرة
        نفسها فلا ترفع الطفرةُ عتبتَها. نُعيد timestamps تلك الطفرات.

        تنبيه: هذه إشارة *حركة رجل* شبيهة بالركلة فقط. سرعة الكرة الفعلية
        للشوت تتطلّب تتبّع الكرة (طبقة مستقبلية) وليست مقيسة هنا.
        """
        n = min(len(detections), len(timestamps))
        if n < 2:
            return []

        # سرعة الكاحل (بكسل/ث) لكل فجوة، وزمنها (نهاية الفجوة)
        ankle_speeds: list[float] = []
        gap_times: list[float] = []
        for i in range(1, n):
            dt = timestamps[i] - timestamps[i - 1]
            if dt <= 0:
                continue
            speed = self._max_ankle_speed(detections[i - 1], detections[i], dt)
            if speed is None:
                continue
            ankle_speeds.append(speed)
            gap_times.append(timestamps[i])

        if not ankle_speeds:
            return []

        baseline = _median(ankle_speeds)
        threshold = max(_KICK_MIN_ABS_SPEED, baseline * _KICK_SPIKE_FACTOR)

        events: list[float] = []
        for speed, t in zip(ankle_speeds, gap_times):
            if speed >= threshold:
                events.append(t)
        return events

    def _peak_speed_timestamp(
        self,
        centers: list[tuple[float, float]],
        timestamps: list[float],
    ) -> float | None:
        """زمن أقصى سرعة لحظية — يُستخدم كمرشّح للقطة "سبرنت" عند غياب الركلات."""
        best_speed = -1.0
        best_time: float | None = None
        n = min(len(centers), len(timestamps))
        for i in range(1, n):
            dt = timestamps[i] - timestamps[i - 1]
            if dt <= 0:
                continue
            speed = self._distance_m(centers[i - 1], centers[i]) / dt
            if speed > best_speed:
                best_speed = speed
                best_time = timestamps[i]
        return round(best_time, 3) if best_time is not None else None

    def _max_ankle_speed(
        self,
        prev: Detection,
        curr: Detection,
        dt: float,
    ) -> float | None:
        """أعلى سرعة كاحل (بكسل/ث) بين كشفين، أو None إن غابت المفاصل الموثوقة."""
        speeds = []
        for idx in (_LEFT_ANKLE_IDX, _RIGHT_ANKLE_IDX):
            a = _keypoint_at(prev, idx)
            b = _keypoint_at(curr, idx)
            if a is None or b is None:
                continue
            speeds.append(_euclidean((a.x, a.y), (b.x, b.y)) / dt)
        return max(speeds) if speeds else None


# -- دوال حرة مساعدة --------------------------------------------------------


def _euclidean(a: tuple[float, float], b: tuple[float, float]) -> float:
    """المسافة الإقليدية بين نقطتين."""
    return ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5


def _median(values: list[float]) -> float:
    """الوسيط — أساس متين لعتبة الطفرة (لا يتأثّر بقيمة الطفرة الشاذّة)."""
    ordered = sorted(values)
    n = len(ordered)
    if n == 0:
        return 0.0
    mid = n // 2
    if n % 2:
        return ordered[mid]
    return (ordered[mid - 1] + ordered[mid]) / 2.0


def _keypoint_at(detection: Detection, idx: int):
    """إرجاع مفصل الفهرس idx إن توفّر وثقته كافية، وإلا None."""
    kpts = detection.keypoints
    if not kpts or idx >= len(kpts):
        return None
    kp = kpts[idx]
    if kp.confidence < _MIN_KEYPOINT_CONF:
        return None
    return kp
