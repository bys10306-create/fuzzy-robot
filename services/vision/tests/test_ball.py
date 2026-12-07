"""اختبارات تتبّع الكرة والحيازة دون ultralytics.

نفس نمط test_vision.py: نحقن مصنع نموذج وهمياً (FakeModel) يرجّع كشوفات
معروفة بدل YOLO، ونختبر التتبّع والحيازة باستقلال عن أي نموذج حقيقي.
"""
from __future__ import annotations

from src.common.types import BallDetection, BallTrack, BBox, Detection, Frame, PlayerTrack
from src.vision import BallDetector, BallTracker, assign_possession


class FakeModel:
    """بديل خفيف لنموذج YOLO: يرجّع كشوفات ثابتة مُعطاة له سلفاً."""

    def __init__(self, detections):
        self._detections = detections

    def predict(self, image):
        return self._detections


def _frame():
    """إطار وهمي (لا نحتاج numpy): صورة مجرّد كائن نميّزه."""
    return Frame(camera_id="cam-1", frame_index=0, timestamp=1000.0, image=["pixel"])


# -- (أ) كشف الكرة: تحويل المخرجات، تطبيق العتبة، اختيار الأعلى ثقة ---------


def test_ball_detector_parses_ball_detection():
    raw = [
        {"bbox": [40, 40, 60, 60], "confidence": 0.9, "class_id": 32},  # sports ball
    ]
    detector = BallDetector(
        {"confidence": 0.35},
        model_factory=lambda d, dev: FakeModel(raw),
    )
    det = detector.detect(_frame())

    assert isinstance(det, BallDetection)
    assert (det.bbox.x1, det.bbox.y1, det.bbox.x2, det.bbox.y2) == (40.0, 40.0, 60.0, 60.0)
    assert det.confidence == 0.9


def test_ball_detector_ignores_non_ball_classes():
    raw = [
        {"bbox": [0, 0, 10, 10], "confidence": 0.95, "class_id": 0},  # person
    ]
    detector = BallDetector(
        {"confidence": 0.35},
        model_factory=lambda d, dev: FakeModel(raw),
    )
    det = detector.detect(_frame())
    assert det is None


def test_ball_detector_applies_confidence_threshold():
    raw = [
        {"bbox": [0, 0, 10, 10], "confidence": 0.2, "class_id": 32},  # دون العتبة
    ]
    detector = BallDetector(
        {"confidence": 0.5},
        model_factory=lambda d, dev: FakeModel(raw),
    )
    det = detector.detect(_frame())
    assert det is None


def test_ball_detector_picks_highest_confidence_ball():
    raw = [
        {"bbox": [0, 0, 10, 10], "confidence": 0.5, "class_id": 32},
        {"bbox": [100, 100, 110, 110], "confidence": 0.88, "class_id": 32},
        {"bbox": [50, 50, 60, 60], "confidence": 0.6, "class_id": 32},
    ]
    detector = BallDetector(
        {"confidence": 0.35},
        model_factory=lambda d, dev: FakeModel(raw),
    )
    det = detector.detect(_frame())
    assert det.confidence == 0.88
    assert (det.bbox.x1, det.bbox.y1) == (100.0, 100.0)


# -- (ب) تتبّع الكرة عبر إطارات مع غياب مؤقت (occlusion) --------------------


def test_ball_tracker_accumulates_detections():
    tracker = BallTracker()
    d1 = BallDetection(bbox=BBox(0, 0, 10, 10), confidence=0.9)
    d2 = BallDetection(bbox=BBox(5, 5, 15, 15), confidence=0.8)

    track1 = tracker.update(d1, timestamp=1000.0)
    track2 = tracker.update(d2, timestamp=1000.04)

    assert isinstance(track2, BallTrack)
    assert track1 is track2  # نفس المسار المتراكم
    assert len(track2.detections) == 2
    assert track2.timestamps == [1000.0, 1000.04]


def test_ball_tracker_tolerates_missing_detection():
    tracker = BallTracker()
    d1 = BallDetection(bbox=BBox(0, 0, 10, 10), confidence=0.9)
    d2 = BallDetection(bbox=BBox(5, 5, 15, 15), confidence=0.8)

    tracker.update(d1, timestamp=1000.0)
    # الكرة غائبة (انسداد) — لا يجب أن يكسر أو يضيف شيئاً
    track_during_gap = tracker.update(None, timestamp=1000.04)
    assert len(track_during_gap.detections) == 1  # لم تُضَف قيمة خلال الغياب

    track_final = tracker.update(d2, timestamp=1000.08)
    assert len(track_final.detections) == 2
    assert track_final.timestamps == [1000.0, 1000.08]


# -- (ج) إسناد الحيازة لأقرب لاعب + حالة لا حائز ----------------------------


def _player(track_id, cx, cy, ts):
    """لاعب بمركز ثابت (cx, cy) عند طابع زمني واحد للتبسيط."""
    return PlayerTrack(
        track_id=track_id,
        detections=[Detection(bbox=BBox(cx - 5, cy - 5, cx + 5, cy + 5), confidence=0.9)],
        timestamps=[ts],
    )


def test_assign_possession_picks_closest_player():
    players = [
        _player(1, 0, 0, 1000.0),
        _player(2, 100, 100, 1000.0),
    ]
    ball_track = BallTrack(
        detections=[BallDetection(bbox=BBox(2, 2, 8, 8), confidence=0.9)],  # مركز قريب من اللاعب 1
        timestamps=[1000.0],
    )

    timeline = assign_possession(players, ball_track, max_distance_px=50.0)

    assert len(timeline) == 1
    assert timeline[0]["track_id"] == 1
    assert timeline[0]["timestamp"] == 1000.0
    assert timeline[0]["ball_center"] == (5.0, 5.0)


def test_assign_possession_returns_none_when_no_player_within_range():
    players = [_player(1, 0, 0, 1000.0)]
    ball_track = BallTrack(
        detections=[BallDetection(bbox=BBox(500, 500, 510, 510), confidence=0.9)],
        timestamps=[1000.0],
    )

    timeline = assign_possession(players, ball_track, max_distance_px=50.0)

    assert timeline[0]["track_id"] is None


def test_assign_possession_handles_empty_ball_track():
    players = [_player(1, 0, 0, 1000.0)]
    empty_track = BallTrack()

    timeline = assign_possession(players, empty_track, max_distance_px=50.0)

    assert timeline == []


# -- (د) بوّابة سرعة الكرة: رفض القفزات المستحيلة فيزيائياً ------------------


def test_ball_tracker_without_threshold_accepts_any_jump():
    # بلا عتبة (None، الافتراضي): السلوك القديم — يُقبل كل شيء دوماً
    tracker = BallTracker()
    d1 = BallDetection(bbox=BBox(0, 0, 10, 10), confidence=0.9)
    d2 = BallDetection(bbox=BBox(1000, 1000, 1010, 1010), confidence=0.8)  # قفزة هائلة

    tracker.update(d1, timestamp=1000.0)
    track = tracker.update(d2, timestamp=1000.04)  # dt صغير جداً ⇒ سرعة ضخمة

    assert len(track.detections) == 2  # لا رفض بلا عتبة


def test_ball_tracker_rejects_impossible_speed_jump():
    # عتبة صغيرة: أي قفزة كبيرة خلال dt قصير تُرفض
    tracker = BallTracker(max_ball_speed_px_per_s=1000.0)
    d1 = BallDetection(bbox=BBox(0, 0, 10, 10), confidence=0.9)  # مركز (5,5)
    d2 = BallDetection(bbox=BBox(1000, 1000, 1010, 1010), confidence=0.8)  # مركز بعيد جداً

    track1 = tracker.update(d1, timestamp=1000.0)
    assert len(track1.detections) == 1  # أول كشف يُقبل دائماً

    track2 = tracker.update(d2, timestamp=1000.04)  # سرعة ضخمة جداً > العتبة
    assert len(track2.detections) == 1  # رُفض، لم يُضَف
    assert track2 is track1


def test_ball_tracker_accepts_speed_within_threshold():
    # سرعة معقولة ضمن العتبة تُقبل بشكل طبيعي
    tracker = BallTracker(max_ball_speed_px_per_s=1000.0)
    d1 = BallDetection(bbox=BBox(0, 0, 10, 10), confidence=0.9)  # مركز (5,5)
    d2 = BallDetection(bbox=BBox(15, 5, 25, 15), confidence=0.8)  # مركز (20,10), مسافة ~11.2px

    tracker.update(d1, timestamp=1000.0)
    track = tracker.update(d2, timestamp=1000.5)  # سرعة ~22.4 px/s << 1000

    assert len(track.detections) == 2
    assert track.detections[-1] is d2


def test_ball_tracker_rejection_then_later_acceptance():
    # كشف مرفوض لا يُحدّث "آخر كشف مقبول"؛ القفزة تُقاس دوماً من آخر مقبول
    tracker = BallTracker(max_ball_speed_px_per_s=1000.0)
    d1 = BallDetection(bbox=BBox(0, 0, 10, 10), confidence=0.9)
    bad = BallDetection(bbox=BBox(1000, 1000, 1010, 1010), confidence=0.8)
    d2 = BallDetection(bbox=BBox(15, 5, 25, 15), confidence=0.8)  # قريبة من d1 فعلياً

    tracker.update(d1, timestamp=1000.0)
    tracker.update(bad, timestamp=1000.04)  # يُرفض
    track = tracker.update(d2, timestamp=1000.5)  # يُقاس من d1 (آخر مقبول) لا من bad

    assert len(track.detections) == 2
    assert track.detections[-1] is d2


def test_set_max_speed_from_ppm_updates_threshold():
    tracker = BallTracker()
    assert tracker.max_ball_speed_px_per_s is None

    tracker.set_max_speed_from_ppm(pixels_per_meter=100.0, max_mps=45.0)
    assert tracker.max_ball_speed_px_per_s == 4500.0


def test_set_max_speed_from_ppm_ignores_invalid_ppm():
    tracker = BallTracker(max_ball_speed_px_per_s=500.0)
    tracker.set_max_speed_from_ppm(pixels_per_meter=None)
    assert tracker.max_ball_speed_px_per_s == 500.0
    tracker.set_max_speed_from_ppm(pixels_per_meter=-1.0)
    assert tracker.max_ball_speed_px_per_s == 500.0


def test_assign_possession_across_multiple_timestamps_with_equal_times():
    # لاعبان يتبادلان القرب من الكرة عبر لحظتين، بينهما زمن متساوٍ ضمنياً للاعب الثابت
    players = [
        _player(1, 0, 0, 1000.0),
        _player(2, 200, 200, 1000.0),
    ]
    ball_track = BallTrack(
        detections=[
            BallDetection(bbox=BBox(-3, -3, 3, 3), confidence=0.9),      # قريب من اللاعب 1
            BallDetection(bbox=BBox(197, 197, 203, 203), confidence=0.9),  # قريب من اللاعب 2
        ],
        timestamps=[1000.0, 1000.04],
    )

    timeline = assign_possession(players, ball_track, max_distance_px=30.0)

    assert timeline[0]["track_id"] == 1
    assert timeline[1]["track_id"] == 2
