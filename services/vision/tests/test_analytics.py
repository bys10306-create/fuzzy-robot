"""اختبارات طبقة التحليل دون تبعيات ثقيلة.

نبني PlayerTrack صناعياً بمواضع وأوقات معروفة ونتحقق من صحة السرعة
والمسافة وعدّ السبرنت وكشف الركلة (heuristic من حركة الكاحل).
"""
from __future__ import annotations

from src.analytics import PerformanceAnalyzer
from src.common.types import BBox, Detection, Keypoint, PlayerTrack


def _det(cx, cy, keypoints=None):
    """كشف بمركز (cx, cy) ومفاصل اختيارية."""
    return Detection(
        bbox=BBox(cx - 5, cy - 5, cx + 5, cy + 5),
        confidence=0.9,
        keypoints=keypoints or [],
    )


def _track(centers, timestamps, keypoints_list=None):
    """بناء PlayerTrack من قائمة مراكز وأزمنة معروفة."""
    dets = []
    for i, (cx, cy) in enumerate(centers):
        kps = keypoints_list[i] if keypoints_list else None
        dets.append(_det(cx, cy, kps))
    return PlayerTrack(track_id=1, detections=dets, timestamps=list(timestamps))


# -- (أ) السرعة: 10م في 1ث بمعايرة معروفة → 10 m/s -------------------------


def test_speed_ten_meters_per_second():
    # ppm=10 → 100 بكسل = 10 م؛ خلال 1ث ⇒ 10 m/s
    analyzer = PerformanceAnalyzer(pixels_per_meter=10, sprint_speed_mps=7.0)
    track = _track([(0, 0), (100, 0)], [1000.0, 1001.0])
    m = analyzer.analyze(track)
    assert m["current_speed_mps"] == 10.0
    assert m["avg_speed_mps"] == 10.0
    assert m["max_speed_mps"] == 10.0


# -- (ب) المسافة الكلية بالمتر --------------------------------------------


def test_total_distance():
    analyzer = PerformanceAnalyzer(pixels_per_meter=10)
    # 100 بكسل ثم 100 بكسل = 200 بكسل = 20 م
    track = _track([(0, 0), (100, 0), (100, 100)], [0.0, 1.0, 2.0])
    m = analyzer.analyze(track)
    assert m["total_distance_m"] == 20.0


# -- (ج) عدّ السبرنت: عبور صاعد واحد للعتبة يُحتسب مرّة ---------------------


def test_sprint_count_counts_upward_crossings():
    analyzer = PerformanceAnalyzer(pixels_per_meter=10, sprint_speed_mps=7.0)
    # سرعات: 5 (دون) ثم 10 (فوق) ثم 10 (فوق) ثم 3 (دون) ثم 8 (فوق)
    # مسافات بكسل مقابلة (ppm=10, dt=1): 50,100,100,30,80
    xs = [0, 50, 150, 250, 280, 360]
    track = _track([(x, 0) for x in xs], [0, 1, 2, 3, 4, 5])
    m = analyzer.analyze(track)
    # بلا تنعيم: عبوران صاعدان (عند 10 ثم عند 8)
    assert m["sprint_count"] == 2


# -- (د) حالة حديّة: إطار واحد → كل السرعات والمسافة صفر --------------------


def test_peak_speed_timestamp_points_to_fastest_gap():
    analyzer = PerformanceAnalyzer(pixels_per_meter=10)
    # ppm=10: 5 m/s عند t=1، ثم 10 m/s عند t=2، ثم 1 m/s عند t=3
    track = _track([(0, 0), (50, 0), (150, 0), (160, 0)], [0.0, 1.0, 2.0, 3.0])
    m = analyzer.analyze(track)
    assert m["peak_speed_timestamp"] == 2.0


def test_single_frame_yields_zeros():
    analyzer = PerformanceAnalyzer(pixels_per_meter=10)
    track = _track([(5, 5)], [1000.0])
    m = analyzer.analyze(track)
    assert m["current_speed_mps"] == 0.0
    assert m["avg_speed_mps"] == 0.0
    assert m["max_speed_mps"] == 0.0
    assert m["total_distance_m"] == 0.0
    assert m["sprint_count"] == 0
    assert m["kick_events"] == []


# -- (هـ) حالة حديّة: أزمنة متساوية لا تسبّب قسمة على صفر -------------------


def test_equal_timestamps_no_division_by_zero():
    analyzer = PerformanceAnalyzer(pixels_per_meter=10)
    track = _track([(0, 0), (100, 0)], [5.0, 5.0])  # dt = 0
    m = analyzer.analyze(track)
    # لا سرعة محسوبة للفجوة الوحيدة ⇒ أصفار، لكن المسافة تُحسب هندسياً
    assert m["current_speed_mps"] == 0.0
    assert m["max_speed_mps"] == 0.0
    assert m["total_distance_m"] == 10.0


# -- (و) التنعيم يقلّل السرعة القصوى مقارنةً بالخام ------------------------


def test_smoothing_reduces_peak():
    cfg = {"smoothing_window": 3}
    analyzer = PerformanceAnalyzer(pixels_per_meter=10, analytics_config=cfg)
    # قفزة مفاجئة وسط سرعات منخفضة
    xs = [0, 10, 210, 220]  # سرعات خام: 1, 20, 1
    track = _track([(x, 0) for x in xs], [0, 1, 2, 3])
    m = analyzer.analyze(track)
    # القمّة الخام 20؛ بعد التنعيم بنافذة 3 يجب أن تنخفض القصوى
    assert m["max_speed_mps"] < 20.0


# -- (ز) كشف الركلة heuristic من طفرة سرعة الكاحل --------------------------


def _kpts_with_ankle(ankle_x, ankle_y):
    """17 مفصلاً بثقة عالية، مع ضبط الكاحل الأيسر (15) على موضع معطى."""
    kps = [Keypoint(0.0, 0.0, 0.9) for _ in range(17)]
    kps[15] = Keypoint(float(ankle_x), float(ankle_y), 0.9)
    kps[16] = Keypoint(float(ankle_x), float(ankle_y), 0.9)
    return kps


def test_kick_event_detected_on_ankle_spike():
    analyzer = PerformanceAnalyzer(pixels_per_meter=10)
    # الجسم يكاد يكون ثابتاً؛ الكاحل ثابت ثم يطفر فجأة عند الإطار الأخير
    ankle_positions = [(0, 0), (2, 0), (4, 0), (400, 0)]
    kpl = [_kpts_with_ankle(x, y) for (x, y) in ankle_positions]
    track = _track([(0, 0)] * 4, [0.0, 1.0, 2.0, 3.0], keypoints_list=kpl)
    m = analyzer.analyze(track)
    assert m["kick_events"] == [3.0]


def test_no_kick_without_keypoints():
    analyzer = PerformanceAnalyzer(pixels_per_meter=10)
    track = _track([(0, 0), (100, 0)], [0.0, 1.0])  # بلا مفاصل
    m = analyzer.analyze(track)
    assert m["kick_events"] == []


def test_low_confidence_ankle_ignored():
    analyzer = PerformanceAnalyzer(pixels_per_meter=10)
    kps_a = [Keypoint(0.0, 0.0, 0.1) for _ in range(17)]  # ثقة منخفضة
    kps_b = [Keypoint(400.0, 0.0, 0.1) for _ in range(17)]
    track = _track([(0, 0), (0, 0)], [0.0, 1.0], keypoints_list=[kps_a, kps_b])
    m = analyzer.analyze(track)
    assert m["kick_events"] == []


# -- (ح) analyze_all يرجّع {track_id: metrics} متوافقاً مع SessionReport ----


def test_analyze_all_keys_by_track_id():
    analyzer = PerformanceAnalyzer(pixels_per_meter=10)
    t1 = PlayerTrack(track_id=7, detections=[_det(0, 0), _det(100, 0)],
                     timestamps=[0.0, 1.0])
    t2 = PlayerTrack(track_id=9, detections=[_det(0, 0)], timestamps=[0.0])
    result = analyzer.analyze_all([t1, t2])
    assert set(result.keys()) == {7, 9}
    assert result[7]["current_speed_mps"] == 10.0
    assert result[9]["current_speed_mps"] == 0.0
