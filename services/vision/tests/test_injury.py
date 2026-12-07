"""اختبارات طبقة الإصابات دون تبعيات ثقيلة.

نبني PlayerTrack صناعياً بزوايا ركبة ومقاييس معروفة ونتحقق من إطلاق/عدم
إطلاق التنبيهات، ومن وجود إخلاء المسؤولية (disclaimer) في كل تنبيه.
"""
from __future__ import annotations

from src.injury import InjuryRiskAssessor
from src.common.types import BBox, Detection, Keypoint, PlayerTrack

# إعدادات الإصابات القياسية المستعملة في الاختبارات
_CFG = {"knee_valgus_deg": 15.0, "high_load_sprints_per_min": 4}


def _kpts_leg(hip, knee, ankle, conf=0.9):
    """17 مفصلاً بثقة conf، مع ضبط رجل يسرى (11/13/15) على مواضع معطاة."""
    kps = [Keypoint(0.0, 0.0, conf) for _ in range(17)]
    kps[11] = Keypoint(float(hip[0]), float(hip[1]), conf)      # ورك يسار
    kps[13] = Keypoint(float(knee[0]), float(knee[1]), conf)    # ركبة يسار
    kps[15] = Keypoint(float(ankle[0]), float(ankle[1]), conf)  # كاحل يسار
    return kps


def _det(cx=0, cy=0, keypoints=None):
    return Detection(
        bbox=BBox(cx - 5, cy - 5, cx + 5, cy + 5),
        confidence=0.9,
        keypoints=keypoints or [],
    )


def _track(centers, timestamps, keypoints_list=None, track_id=1):
    dets = []
    for i, (cx, cy) in enumerate(centers):
        kps = keypoints_list[i] if keypoints_list else None
        dets.append(_det(cx, cy, kps))
    return PlayerTrack(track_id=track_id, detections=dets, timestamps=list(timestamps))


# -- (أ) زاوية الركبة: مثلث قائم (90°) → انحراف 90° يتجاوز العتبة ⇒ تنبيه ----


def test_knee_valgus_moderate_triggers():
    a = InjuryRiskAssessor(_CFG)
    # فالغوس معتدل واقعي: زاوية ~143° عند الركبة ⇒ انحراف ~37° (بين 15 و60)
    kps = _kpts_leg(hip=(0, -10), knee=(0, 0), ankle=(6, 8))
    track = _track([(0, 0)], [100.0], keypoints_list=[kps])
    alerts = a.assess(track, {})
    valgus = [x for x in alerts if x["type"] == "knee_valgus"]
    assert len(valgus) == 1
    assert valgus[0]["severity"] == "warning"
    assert valgus[0]["disclaimer"]  # إخلاء المسؤولية موجود


def test_implausible_knee_deviation_ignored():
    a = InjuryRiskAssessor(_CFG)
    # زاوية 90° ⇒ انحراف 90° يتجاوز الحدّ المعقول (60°) ⇒ يُعامَل كهيكل خاطئ
    kps = _kpts_leg(hip=(0, -10), knee=(0, 0), ankle=(10, 0))
    track = _track([(0, 0)], [100.0], keypoints_list=[kps])
    alerts = a.assess(track, {})
    assert [x for x in alerts if x["type"] == "knee_valgus"] == []


# -- (ب) رجل مستقيمة (180°) → لا انحراف ⇒ لا تنبيه --------------------------


def test_knee_straight_leg_no_alert():
    a = InjuryRiskAssessor(_CFG)
    # ورك-ركبة-كاحل على خط عمودي مستقيم ⇒ زاوية 180° (انحراف 0)
    kps = _kpts_leg(hip=(0, -10), knee=(0, 0), ankle=(0, 10))
    track = _track([(0, 0)], [100.0], keypoints_list=[kps])
    alerts = a.assess(track, {})
    assert [x for x in alerts if x["type"] == "knee_valgus"] == []


# -- (ج) مفاصل ضعيفة الثقة → تُتجاهل بلا تنبيه ------------------------------


def test_low_confidence_knee_ignored():
    a = InjuryRiskAssessor(_CFG)
    kps = _kpts_leg(hip=(0, -10), knee=(0, 0), ankle=(10, 0), conf=0.1)
    track = _track([(0, 0)], [100.0], keypoints_list=[kps])
    alerts = a.assess(track, {})
    assert [x for x in alerts if x["type"] == "knee_valgus"] == []


def test_missing_keypoints_no_alert():
    a = InjuryRiskAssessor(_CFG)
    track = _track([(0, 0), (10, 0)], [0.0, 1.0])  # بلا مفاصل
    alerts = a.assess(track, {"sprint_count": 0})
    assert alerts == []


# -- (د) الحمل الزائد: كثافة سبرنت عالية ⇒ تنبيه warning --------------------


def test_high_load_triggers():
    a = InjuryRiskAssessor(_CFG)
    # مسار 30 ثانية = 0.5 دقيقة، 5 سبرنتات ⇒ 10/دقيقة > 4
    track = _track([(0, 0), (0, 0)], [0.0, 30.0])
    alerts = a.assess(track, {"sprint_count": 5})
    load = [x for x in alerts if x["type"] == "high_load"]
    assert len(load) == 1
    assert load[0]["severity"] == "warning"
    assert load[0]["disclaimer"]


def test_high_load_below_threshold_no_alert():
    a = InjuryRiskAssessor(_CFG)
    # 2 سبرنت خلال دقيقة كاملة ⇒ 2/دقيقة < 4
    track = _track([(0, 0), (0, 0)], [0.0, 60.0])
    alerts = a.assess(track, {"sprint_count": 2})
    assert [x for x in alerts if x["type"] == "high_load"] == []


def test_high_load_zero_duration_no_division_by_zero():
    a = InjuryRiskAssessor(_CFG)
    track = _track([(0, 0), (0, 0)], [5.0, 5.0])  # مدة صفرية
    alerts = a.assess(track, {"sprint_count": 10})
    assert [x for x in alerts if x["type"] == "high_load"] == []


# -- (هـ) الإرهاق: هبوط واضح في السرعة عبر المسار ⇒ تنبيه info ---------------


def test_fatigue_speed_decline_triggers():
    a = InjuryRiskAssessor(_CFG)
    # مسافات كبيرة أولاً ثم صغيرة (سرعة تهبط)؛ مدة كافية (20s×6=120s)
    xs = [0, 100, 200, 300, 305, 310, 315]  # سرعات هابطة
    track = _track([(x, 0) for x in xs], [i * 20 for i in range(len(xs))])
    alerts = a.assess(track, {})
    fatigue = [x for x in alerts if x["type"] == "fatigue"]
    assert len(fatigue) == 1
    assert fatigue[0]["severity"] == "info"
    assert fatigue[0]["disclaimer"]


def test_fatigue_stable_speed_no_alert():
    a = InjuryRiskAssessor(_CFG)
    xs = [0, 100, 200, 300, 400, 500, 600]  # سرعة ثابتة
    track = _track([(x, 0) for x in xs], [i * 20 for i in range(len(xs))])
    alerts = a.assess(track, {})
    assert [x for x in alerts if x["type"] == "fatigue"] == []


def test_short_track_no_fatigue():
    a = InjuryRiskAssessor(_CFG)
    # عيّنتا سرعة فقط (أقل من الحدّ) ⇒ لا حكم على الاتجاه
    track = _track([(0, 0), (100, 0), (110, 0)], [0.0, 1.0, 2.0])
    alerts = a.assess(track, {})
    assert [x for x in alerts if x["type"] == "fatigue"] == []


# -- (ز) إصلاح الاستنباط من نافذة قصيرة: لا تنبيه على مقاطع بضع ثوانٍ --------


def test_high_load_short_window_no_extrapolation():
    a = InjuryRiskAssessor(_CFG)
    # 3 سبرنتات في 4 ثوانٍ = 45/دقيقة وهماً — يجب رفضها (نافذة أقصر من 30s)
    track = _track([(0, 0), (0, 0)], [80.0, 84.0])
    alerts = a.assess(track, {"sprint_count": 3})
    assert [x for x in alerts if x["type"] == "high_load"] == []


def test_fatigue_short_duration_no_alert():
    a = InjuryRiskAssessor(_CFG)
    # نمط هبوط واضح لكن على 6 ثوانٍ فقط — لا حكم بالإرهاق (مدة < 60s)
    xs = [0, 100, 200, 300, 305, 310, 315]
    track = _track([(x, 0) for x in xs], list(range(len(xs))))
    alerts = a.assess(track, {})
    assert [x for x in alerts if x["type"] == "fatigue"] == []


# -- (و) assess_all يجمع تنبيهات كل اللاعبين ومتوافق مع SessionReport.alerts -


def test_assess_all_aggregates_and_has_disclaimers():
    a = InjuryRiskAssessor(_CFG)
    kps = _kpts_leg(hip=(0, -10), knee=(0, 0), ankle=(6, 8))  # ~37° ⇒ فالغوس
    t1 = _track([(0, 0)], [100.0], keypoints_list=[kps], track_id=1)
    t2 = _track([(0, 0), (0, 0)], [0.0, 30.0], track_id=2)     # حمل زائد
    metrics = {1: {}, 2: {"sprint_count": 5}}
    alerts = a.assess_all([t1, t2], metrics)
    assert len(alerts) == 2
    ids = {x["track_id"] for x in alerts}
    assert ids == {1, 2}
    # إخلاء المسؤولية إلزامي في كل تنبيه
    assert all(x["disclaimer"] for x in alerts)
    # كل تنبيه يحمل الحقول المتعاقَد عليها
    for x in alerts:
        assert set(x) >= {
            "track_id", "type", "severity", "message", "timestamp", "disclaimer"
        }
