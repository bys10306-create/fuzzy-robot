"""اختبارات طبقة الرؤية دون ultralytics/opencv.

نحقن مصنع نموذج وهمياً (fake) يرجّع كشوفات معروفة بدل YOLO، فلا حاجة
لتثبيت ultralytics. ونختبر التتبّع باستقلال عن أي نموذج.
"""
from __future__ import annotations

from src.common.types import BBox, Detection, Frame
from src.vision import PlayerDetector, PlayerTracker


class FakeModel:
    """بديل خفيف لنموذج YOLO: يرجّع كشوفات ثابتة مُعطاة له سلفاً."""

    def __init__(self, detections):
        self._detections = detections

    def predict(self, image):
        return self._detections


def _frame():
    """إطار وهمي (لا نحتاج numpy): صورة مجرّد كائن نميّزه."""
    return Frame(camera_id="cam-1", frame_index=0, timestamp=1000.0, image=["pixel"])


def _det(cx, cy, conf=0.9):
    """كشف Detection بمركز (cx, cy) للاختبارات المستقلة عن النموذج."""
    return Detection(bbox=BBox(cx - 5, cy - 5, cx + 5, cy + 5), confidence=conf)


# -- (أ) تحويل مخرجات النموذج إلى Detection مع keypoints وعتبة الثقة --------


def test_detector_parses_detections_with_keypoints():
    kpts = [[float(i), float(i), 0.8] for i in range(17)]  # 17 نقطة
    raw = [
        {"bbox": [10, 20, 30, 60], "confidence": 0.9, "class_id": 0, "keypoints": kpts},
    ]
    detector = PlayerDetector(
        {"confidence": 0.35},
        model_factory=lambda d, p, dev: FakeModel(raw),
    )
    dets = detector.detect(_frame())

    assert len(dets) == 1
    det = dets[0]
    assert isinstance(det, Detection)
    assert (det.bbox.x1, det.bbox.y1, det.bbox.x2, det.bbox.y2) == (10.0, 20.0, 30.0, 60.0)
    assert det.confidence == 0.9
    assert len(det.keypoints) == 17
    assert det.keypoints[0].confidence == 0.8


def test_detector_applies_confidence_threshold():
    raw = [
        {"bbox": [0, 0, 10, 10], "confidence": 0.9, "class_id": 0, "keypoints": None},
        {"bbox": [0, 0, 10, 10], "confidence": 0.2, "class_id": 0, "keypoints": None},  # دون العتبة
    ]
    detector = PlayerDetector(
        {"confidence": 0.5},
        model_factory=lambda d, p, dev: FakeModel(raw),
    )
    dets = detector.detect(_frame())
    assert len(dets) == 1
    assert dets[0].confidence == 0.9


def test_detector_keeps_only_person_class():
    raw = [
        {"bbox": [0, 0, 10, 10], "confidence": 0.9, "class_id": 0, "keypoints": None},   # person
        {"bbox": [0, 0, 10, 10], "confidence": 0.9, "class_id": 32, "keypoints": None},  # كرة مثلاً
    ]
    detector = PlayerDetector(
        {"confidence": 0.35},
        model_factory=lambda d, p, dev: FakeModel(raw),
    )
    dets = detector.detect(_frame())
    assert len(dets) == 1


# -- (ب) ثبات track_id لنفس اللاعب عبر إطارين متتاليين ----------------------


def test_tracker_keeps_stable_id_for_same_player():
    tracker = PlayerTracker(max_distance=50.0)
    # لاعب واحد يتحرّك قليلاً بين الإطارين
    t1 = tracker.update([_det(100, 100)], timestamp=1000.0)
    t2 = tracker.update([_det(110, 105)], timestamp=1000.04)

    assert len(t1) == 1 and len(t2) == 1
    assert t1[0].track_id == t2[0].track_id
    # المسار راكم كشفين وختمين زمنيين
    assert len(t2[0].detections) == 2
    assert t2[0].timestamps == [1000.0, 1000.04]


# -- (ج) إسناد track_id جديد للاعب جديد بعيد --------------------------------


def test_tracker_assigns_new_id_for_distant_player():
    tracker = PlayerTracker(max_distance=50.0)
    tracker.update([_det(100, 100)], timestamp=1000.0)
    # كشف بعيد جداً: يفوق المسافة القصوى فيُفتح له مسار جديد
    tracks = tracker.update([_det(400, 400)], timestamp=1000.04)

    ids = {t.track_id for t in tracks}
    assert len(ids) == 2  # مساران مختلفان


def test_tracker_two_players_keep_distinct_ids():
    tracker = PlayerTracker(max_distance=50.0)
    t1 = tracker.update([_det(100, 100), _det(300, 300)], timestamp=1000.0)
    t2 = tracker.update([_det(105, 102), _det(305, 298)], timestamp=1000.04)

    assert {t.track_id for t in t1} == {t.track_id for t in t2}
    assert len({t.track_id for t in t2}) == 2


def test_tracker_relinks_across_gap_with_motion_prediction():
    # الترقية (ByteTrack-lite): لاعب سريع تغيب رؤيته إطاراً ثم يظهر بعيداً؛
    # تنبّؤ الحركة يعيد ربط نفس الهوية بدل فتح واحدة جديدة (كان المتتبّع القديم
    # يفشل لأن المسافة الساكنة تفوق max_distance).
    tracker = PlayerTracker(max_distance=50.0)
    first_id = tracker.update([_det(0, 0)], timestamp=0.0)[0].track_id
    tracker.update([_det(40, 0)], timestamp=1.0)     # سرعة ~40 بكسل/ث
    tracker.update([], timestamp=2.0)                # فجوة كشف (مسار مفقود مؤقتاً)
    tracks = tracker.update([_det(120, 0)], timestamp=3.0)  # المتوقَّع 40+40×2=120

    same = [t for t in tracks if t.track_id == first_id]
    assert len(same) == 1                # نفس الهوية حُفظت
    assert len(same[0].detections) == 3  # ربط الكشف الجديد بالمسار ذاته
