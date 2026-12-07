"""اختبارات خط الأنابيب: تدفّق إطار عبر مكوّنات وهمية وتحديث الحالة."""
from src.common.types import (
    BallDetection,
    BallTrack,
    BBox,
    Detection,
    Frame,
    PlayerTrack,
    SessionReport,
)
from src.dashboard.state import LiveState
from src.pipeline import Pipeline


class _FakeDetector:
    """يرجّع كشفاً واحداً ثابتاً لكل إطار."""

    def detect(self, frame):
        return [Detection(bbox=BBox(0, 0, 10, 10), confidence=0.9)]


class _FakeTracker:
    """يجمع الكشوفات في مسار واحد ثابت المعرّف."""

    def __init__(self):
        self.track = PlayerTrack(track_id=1)

    def update(self, detections, timestamp):
        self.track.detections.extend(detections)
        self.track.timestamps.append(timestamp)
        return [self.track]


class _FakeAnalyzer:
    def analyze_all(self, tracks):
        return {t.track_id: {"sprint_count": 5, "max_speed_mps": 9.0} for t in tracks}


class _FakeAssessor:
    def assess_all(self, tracks, metrics_by_track):
        return [{"track_id": t.track_id, "type": "high_load"} for t in tracks]


def _frame(i):
    return Frame(camera_id="cam-1", frame_index=i, timestamp=float(i), image=None)


def test_process_frame_flows_and_pushes_alerts():
    state = LiveState()
    pipe = Pipeline(
        _FakeDetector(), _FakeTracker(), _FakeAnalyzer(), _FakeAssessor(),
        state, analyze_every=2,
    )

    # الإطار الأول: لا تحليل بعد (analyze_every=2)
    pipe.process_frame(_frame(0))
    assert state.recent_alerts() == []

    # الإطار الثاني: يُشغّل التحليل والتقييم فيُبثّ تنبيه
    tracks = pipe.process_frame(_frame(1))
    assert len(tracks) == 1
    alerts = state.recent_alerts()
    assert len(alerts) == 1
    assert alerts[0]["type"] == "high_load"


class _FakeBallDetector:
    """يرجّع كشف كرة ثابتاً لكل إطار."""

    def detect(self, frame):
        return BallDetection(bbox=BBox(5, 5, 7, 7), confidence=0.8)


class _FakeBallTracker:
    def __init__(self):
        self.track = BallTrack()

    def set_max_speed_from_ppm(self, ppm, max_mps=45.0):
        pass  # لا حاجة للبوّابة في الاختبار الوهمي

    def update(self, ball_detection, timestamp):
        if ball_detection is not None:
            self.track.detections.append(ball_detection)
            self.track.timestamps.append(timestamp)
        return self.track


class _FakeEventAnalyzer:
    """يتحقّق أنه يُستدعى بالمسارات ومسار الكرة وخط الحيازة، ويرجّع مقاييس أحداث."""

    def __init__(self):
        self.seen_team_by_track = "unset"

    def analyze(self, player_tracks, ball_track, possession_timeline, team_by_track=None):
        assert ball_track is not None
        self.seen_team_by_track = team_by_track
        return {t.track_id: {"passes": 2, "dribbles": 1, "headers": 0} for t in player_tracks}


class _FakeTeamClassifier:
    """يصنّف كل لاعب للفريق A (يكفي للتحقق من تدفّق التصنيف عبر الخط)."""

    def classify(self, colors_by_track):
        return {tid: "A" for tid in colors_by_track}


def test_event_metrics_merge_into_report():
    state = LiveState()
    pipe = Pipeline(
        _FakeDetector(), _FakeTracker(), _FakeAnalyzer(), _FakeAssessor(),
        state,
        ball_detector=_FakeBallDetector(),
        ball_tracker=_FakeBallTracker(),
        event_analyzer=_FakeEventAnalyzer(),
        analyze_every=100,
    )
    pipe.process_frame(_frame(0))
    pipe.process_frame(_frame(1))

    report = pipe.finalize("cam-1", 0.0, 10.0)
    # المقاييس الأساسية (من المحلّل) والأحداث المتقدّمة مدموجتان معاً
    assert report.metrics[1]["max_speed_mps"] == 9.0   # من _FakeAnalyzer
    assert report.metrics[1]["passes"] == 2            # من محلّل الأحداث
    assert report.metrics[1]["dribbles"] == 1


def test_team_classification_flows_and_tags_metrics():
    # frame.image=None هنا، فأخذ العيّنة اللونية يُتخطّى بأمان، لكن التصنيف
    # يعمل على القاموس المتراكم (الفارغ) والتقرير يبقى متماسكاً.
    state = LiveState()
    event_analyzer = _FakeEventAnalyzer()
    pipe = Pipeline(
        _FakeDetector(), _FakeTracker(), _FakeAnalyzer(), _FakeAssessor(),
        state,
        ball_detector=_FakeBallDetector(),
        ball_tracker=_FakeBallTracker(),
        event_analyzer=event_analyzer,
        team_classifier=_FakeTeamClassifier(),
        analyze_every=100,
    )
    pipe.process_frame(_frame(0))
    report = pipe.finalize("cam-1", 0.0, 10.0)

    # مُرِّر team_by_track (وليس "unset" ولا None) إلى محلّل الأحداث
    assert event_analyzer.seen_team_by_track is not None
    assert event_analyzer.seen_team_by_track != "unset"
    assert isinstance(report.metrics[1]["passes"], int)


def test_finalize_builds_report_and_sets_state():
    state = LiveState()
    pipe = Pipeline(
        _FakeDetector(), _FakeTracker(), _FakeAnalyzer(), _FakeAssessor(),
        state, analyze_every=100,  # لا تحليل دوري خلال المعالجة
    )
    pipe.process_frame(_frame(0))
    pipe.process_frame(_frame(1))

    report = pipe.finalize("cam-1", 0.0, 10.0)
    assert isinstance(report, SessionReport)
    assert report.camera_id == "cam-1"
    assert 1 in report.metrics

    # الحالة حُدّثت بتقرير قابل للـ API
    latest = state.latest_report()
    assert latest is not None
    assert latest["camera_id"] == "cam-1"
    assert latest["player_count"] == 1
