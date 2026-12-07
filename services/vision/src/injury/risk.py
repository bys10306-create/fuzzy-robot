"""طبقة الإصابات — كشف الأنماط الحركية الخطرة والإنذار المبكر.

تستهلك هذه الطبقة كائنات `PlayerTrack` (src.common.types) — مفاصل الجسم عبر
الزمن — مع dict المقاييس المنتَج من طبقة التحليل (sprint_count, max_speed_mps...
انظر src.analytics.metrics)، وتنتج قائمة تنبيهات جاهزة لوضعها في
`SessionReport.alerts`.

⚠️ إخلاء مسؤولية (assistive early-warning, ليس تشخيصاً طبياً):
    هذا النظام أداة **إنذار مبكر مساعِدة** تلفت انتباه الطاقم الطبي/المدرّب
    إلى أنماط حركية قد تستحق المتابعة. إنه **لا يشخّص إصابة**، ولا يحلّ محلّ
    الفحص الطبي المتخصّص، ولا يجزم بوجود ضرر. كل تنبيه تقديري ويجب أن يراجعه
    مختصّ بشري. لا تُبنى قرارات طبية على مخرجات هذه الطبقة وحدها.
"""
from __future__ import annotations

import logging
import math

from src.common.types import Detection, PlayerTrack

logger = logging.getLogger(__name__)

# نص إخلاء المسؤولية المرفق بكل تنبيه (تذكير إلزامي بالطبيعة المساعِدة)
_DISCLAIMER = (
    "إنذار مبكر مساعِد فقط — ليس تشخيصاً طبياً. يلفت انتباه الطاقم الطبي/المدرّب "
    "للمراجعة، ولا يحلّ محلّ الفحص الطبي المتخصّص."
)

# فهارس مفاصل COCO المستعملة (وركان/ركبتان/كاحلان) — يسار ثم يمين
_LEFT_HIP_IDX = 11
_RIGHT_HIP_IDX = 12
_LEFT_KNEE_IDX = 13
_RIGHT_KNEE_IDX = 14
_LEFT_ANKLE_IDX = 15
_RIGHT_ANKLE_IDX = 16

# أدنى ثقة لاعتماد المفصل في حساب الزاوية
_MIN_KEYPOINT_CONF = 0.3

# أدنى عدد عيّنات سرعة لاعتبار المسار كافياً لكشف الإرهاق
_MIN_FATIGUE_SAMPLES = 4
# نسبة الهبوط الملموس في السرعة (النصف الأخير أبطأ من الأول) لإطلاق الإرهاق
_FATIGUE_DROP_RATIO = 0.20
# أدنى مدة مراقبة (دقائق) قبل تقدير معدّل سبرنت/دقيقة — دون ذلك يكون المعدّل
# استنباطاً مضلّلاً من نافذة قصيرة (مثلاً سبرنت واحد في 4 ثوانٍ = 15/دقيقة وهماً).
_MIN_LOAD_OBSERVATION_MIN = 0.5   # 30 ثانية
# أدنى مدة مسار (ثوانٍ) قبل الحكم بالإرهاق — الإرهاق ظاهرة تمتدّ دقائق لا ثوانٍ.
_MIN_FATIGUE_DURATION_S = 60.0
# أقصى انحراف ركبة معقول (درجات)؛ ما فوقه غالباً هيكل وضعية خاطئ لا إصابة.
_MAX_PLAUSIBLE_KNEE_DEVIATION = 60.0


class InjuryRiskAssessor:
    """مقيّم مخاطر الإصابة: يحوّل مسار لاعب + مقاييسه إلى قائمة تنبيهات.

    رياضيات بايثون خالصة (بلا numpy). الزوايا تُحسب عبر ``math.acos`` من
    الجداء القياسي للمتّجهات. كل تنبيه dict يحمل حقل ``disclaimer`` يؤكّد
    الطبيعة المساعِدة غير التشخيصية.
    """

    def __init__(
        self,
        injury_config: dict | None = None,
        sprint_speed_mps: float = 7.0,
    ) -> None:
        injury_config = injury_config or {}
        # انحراف الركبة (فالغوس) عن الاصطفاف الطبيعي بالدرجات
        self.knee_valgus_deg = float(injury_config.get("knee_valgus_deg", 15.0) or 15.0)
        # كثافة السبرنت (لكل دقيقة) التي تشير لحمل زائد
        self.high_load_sprints_per_min = float(
            injury_config.get("high_load_sprints_per_min", 4) or 4
        )
        # عتبة السبرنت (m/s) — تأتي من قسم injury/analytics في الإعدادات
        self.sprint_speed_mps = float(sprint_speed_mps)

    # -- الواجهة العامة -----------------------------------------------------

    def assess(self, track: PlayerTrack, metrics: dict) -> list[dict]:
        """تقييم لاعب واحد وإرجاع قائمة تنبيهاته (قد تكون فارغة).

        الحالات الحديّة: مفاصل ناقصة/منخفضة الثقة تُتجاهَل بلا تنبيه؛ مسار
        قصير جداً لا يُطلق إرهاقاً؛ مدة مسار صفرية لا تسبّب قسمة على صفر.
        """
        metrics = metrics or {}
        alerts: list[dict] = []

        alerts.extend(self._check_knee_valgus(track))
        high_load = self._check_high_load(track, metrics)
        if high_load is not None:
            alerts.append(high_load)
        fatigue = self._check_fatigue(track)
        if fatigue is not None:
            alerts.append(fatigue)

        return alerts

    def assess_all(
        self,
        tracks: list[PlayerTrack],
        metrics_by_track: dict,
    ) -> list[dict]:
        """تجميع تنبيهات كل اللاعبين في قائمة واحدة جاهزة لـ SessionReport.alerts."""
        metrics_by_track = metrics_by_track or {}
        all_alerts: list[dict] = []
        for track in tracks:
            metrics = metrics_by_track.get(track.track_id, {})
            all_alerts.extend(self.assess(track, metrics))
        return all_alerts

    # -- بناء التنبيه -------------------------------------------------------

    def _alert(
        self,
        track_id: int,
        type_: str,
        severity: str,
        message: str,
        timestamp: float,
    ) -> dict:
        """تكوين dict تنبيه موحّد الشكل مع إخلاء المسؤولية الإلزامي."""
        return {
            "track_id": track_id,
            "type": type_,
            "severity": severity,
            "message": message,
            "timestamp": float(timestamp),
            "disclaimer": _DISCLAIMER,
        }

    # -- كاشف 1: زاوية الركبة الخطرة (knee valgus) --------------------------

    def _check_knee_valgus(self, track: PlayerTrack) -> list[dict]:
        """كشف انحراف زاوية ورك-ركبة-كاحل عن الاصطفاف الطبيعي (180°).

        نحسب لكل رجل (يسار 11-13-15، يمين 12-14-16) الزاوية عند الركبة؛
        الاصطفاف المستقيم = 180°، والانحراف = 180 − الزاوية. إن تجاوز
        الانحراف ``knee_valgus_deg`` في أي إطار → تنبيه warning. نتجاهل
        المفاصل الناقصة أو ضعيفة الثقة (لا تنبيه لها).
        """
        alerts: list[dict] = []
        n = min(len(track.detections), len(track.timestamps))
        # نطلق تنبيهاً واحداً لكل رجل (أسوأ إطار) تفادياً لإغراق القائمة
        worst: dict[str, tuple[float, float]] = {}  # side -> (deviation, timestamp)

        legs = (
            ("اليسرى", _LEFT_HIP_IDX, _LEFT_KNEE_IDX, _LEFT_ANKLE_IDX),
            ("اليمنى", _RIGHT_HIP_IDX, _RIGHT_KNEE_IDX, _RIGHT_ANKLE_IDX),
        )

        for i in range(n):
            det = track.detections[i]
            ts = track.timestamps[i]
            for side, hip_i, knee_i, ankle_i in legs:
                hip = _keypoint_at(det, hip_i)
                knee = _keypoint_at(det, knee_i)
                ankle = _keypoint_at(det, ankle_i)
                if hip is None or knee is None or ankle is None:
                    continue  # مفصل ناقص/ضعيف الثقة → لا تقييم لهذه الرجل هنا
                angle = _angle_at(
                    (knee.x, knee.y), (hip.x, hip.y), (ankle.x, ankle.y)
                )
                if angle is None:
                    continue  # متّجه صفري (مفاصل متطابقة) → غير قابل للقياس
                deviation = abs(180.0 - angle)
                # انحراف مفرط (> الحدّ المعقول) غالباً هيكل وضعية خاطئ لا فالغوس
                # حقيقي — نتجاهله لتفادي إنذارات كاذبة من كشف رديء.
                if self.knee_valgus_deg < deviation <= _MAX_PLAUSIBLE_KNEE_DEVIATION:
                    prev = worst.get(side)
                    if prev is None or deviation > prev[0]:
                        worst[side] = (deviation, ts)

        for side, (deviation, ts) in worst.items():
            message = (
                f"انحراف زاوية الركبة {side} بمقدار {deviation:.1f}° عن الاصطفاف "
                f"الطبيعي (يتجاوز عتبة {self.knee_valgus_deg:.0f}°) — نمط قد يرفع "
                "خطر إجهاد الرباط؛ يُنصح بمراجعة الطاقم الطبي."
            )
            alerts.append(
                self._alert(
                    track.track_id, "knee_valgus", "warning", message, ts
                )
            )
        return alerts

    # -- كاشف 2: الحمل الزائد (high load) -----------------------------------

    def _check_high_load(self, track: PlayerTrack, metrics: dict) -> dict | None:
        """كشف كثافة سبرنت عالية = خطر إرهاق عضلي.

        الكثافة = sprint_count ÷ مدة المسار بالدقائق. مدة المسار من فرق أوّل
        وآخر ختم زمني. مدة ≤ 0 → لا حساب (تفادي القسمة على صفر).
        """
        sprint_count = metrics.get("sprint_count")
        if not sprint_count:
            return None
        duration_min = self._duration_minutes(track)
        if duration_min <= 0:
            return None  # مسار بلا امتداد زمني → لا كثافة تُحسب
        if duration_min < _MIN_LOAD_OBSERVATION_MIN:
            # نافذة مراقبة أقصر من الحدّ: تقدير المعدّل لكل دقيقة منها استنباط
            # مضلّل (سبرنت واحد في ثوانٍ يتضخّم لعشرات/دقيقة) → لا تنبيه.
            return None
        density = sprint_count / duration_min
        if density <= self.high_load_sprints_per_min:
            return None
        ts = track.timestamps[-1] if track.timestamps else 0.0
        message = (
            f"كثافة سبرنت عالية: {density:.1f} سبرنت/دقيقة (تتجاوز عتبة "
            f"{self.high_load_sprints_per_min:.0f}) — حمل بدني مرتفع قد يرفع "
            "خطر الإرهاق العضلي؛ يُنصح بمراقبة اللاعب وإدارة الأحمال."
        )
        return self._alert(track.track_id, "high_load", "warning", message, ts)

    # -- كاشف 3: الإرهاق/تراجع الأداء (fatigue) -----------------------------

    def _check_fatigue(self, track: PlayerTrack) -> dict | None:
        """كشف اتجاه هبوطي واضح في السرعة عبر المسار.

        نحسب سرعات لحظية (بكسل/ث تكفي للاتجاه) ثم نقارن متوسّط النصف الأول
        بمتوسّط النصف الأخير؛ إن هبط النصف الأخير بنسبة ≥ ``_FATIGUE_DROP_RATIO``
        → تنبيه info. مسار قصير جداً (عيّنات أقل من الحدّ) → لا تنبيه.
        """
        speeds = self._instant_speeds(track)
        if len(speeds) < _MIN_FATIGUE_SAMPLES:
            return None  # عيّنات قليلة جداً: لا حكم على الاتجاه
        # الإرهاق ظاهرة تمتدّ دقائق؛ نافذة أقصر من الحدّ لا تكفي للحكم به.
        ts = track.timestamps
        if len(ts) < 2 or (ts[-1] - ts[0]) < _MIN_FATIGUE_DURATION_S:
            return None
        half = len(speeds) // 2
        first = speeds[:half]
        last = speeds[len(speeds) - half:]
        first_avg = sum(first) / len(first)
        last_avg = sum(last) / len(last)
        if first_avg <= 0:
            return None  # لا سرعة مرجعية للمقارنة
        drop = (first_avg - last_avg) / first_avg
        if drop < _FATIGUE_DROP_RATIO:
            return None
        ts = track.timestamps[-1] if track.timestamps else 0.0
        message = (
            f"تراجع ملحوظ في السرعة عبر المسار (هبوط ~{drop * 100:.0f}% بين النصف "
            "الأول والأخير) — قد يشير إلى إرهاق أو تراجع أداء؛ يُنصح بمتابعة حالة "
            "اللاعب."
        )
        return self._alert(track.track_id, "fatigue", "info", message, ts)

    # -- مساعدات ------------------------------------------------------------

    @staticmethod
    def _duration_minutes(track: PlayerTrack) -> float:
        """مدة المسار بالدقائق من فرق أوّل وآخر ختم زمني (0 إن تعذّر)."""
        ts = track.timestamps
        if len(ts) < 2:
            return 0.0
        seconds = ts[-1] - ts[0]
        return seconds / 60.0 if seconds > 0 else 0.0

    @staticmethod
    def _instant_speeds(track: PlayerTrack) -> list[float]:
        """سرعات لحظية (بكسل/ث) من مراكز الصناديق — للاتجاه لا للقياس المطلق."""
        centers = [det.bbox.center for det in track.detections]
        ts = track.timestamps
        speeds: list[float] = []
        n = min(len(centers), len(ts))
        for i in range(1, n):
            dt = ts[i] - ts[i - 1]
            if dt <= 0:
                continue  # أزمنة متساوية/رجوعية → تُتخطّى
            dist = _euclidean(centers[i - 1], centers[i])
            speeds.append(dist / dt)
        return speeds


# -- دوال حرة مساعدة --------------------------------------------------------


def _euclidean(a: tuple[float, float], b: tuple[float, float]) -> float:
    """المسافة الإقليدية بين نقطتين."""
    return math.hypot(a[0] - b[0], a[1] - b[1])


def _angle_at(
    vertex: tuple[float, float],
    p1: tuple[float, float],
    p2: tuple[float, float],
) -> float | None:
    """زاوية (بالدرجات) عند ``vertex`` بين المتّجهين نحو p1 وp2 عبر acos.

    تُرجع None إن كان أحد المتّجهين صفرياً (مفاصل متطابقة) فلا زاوية معرّفة.
    """
    v1 = (p1[0] - vertex[0], p1[1] - vertex[1])
    v2 = (p2[0] - vertex[0], p2[1] - vertex[1])
    mag1 = math.hypot(v1[0], v1[1])
    mag2 = math.hypot(v2[0], v2[1])
    if mag1 == 0 or mag2 == 0:
        return None
    dot = v1[0] * v2[0] + v1[1] * v2[1]
    cos_a = dot / (mag1 * mag2)
    # قصّ للنطاق [-1, 1] لتفادي أخطاء الفاصلة العائمة قبل acos
    cos_a = max(-1.0, min(1.0, cos_a))
    return math.degrees(math.acos(cos_a))


def _keypoint_at(detection: Detection, idx: int):
    """إرجاع مفصل الفهرس idx إن توفّر وثقته كافية، وإلا None."""
    kpts = detection.keypoints
    if not kpts or idx >= len(kpts):
        return None
    kp = kpts[idx]
    if kp.confidence < _MIN_KEYPOINT_CONF:
        return None
    return kp
