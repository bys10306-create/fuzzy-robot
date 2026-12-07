"""اختبارات طبقة الأحداث المتقدّمة (MatchEventAnalyzer) دون تبعيات ثقيلة.

نبني خط حيازة ومسارات لاعبين/كرة صناعية بأحداث معروفة سلفاً، ونتحقق من
كل مقياس من الستّة على حدة، إضافة إلى الحالات الحديّة.
"""
from __future__ import annotations

from src.analytics import MatchEventAnalyzer
from src.common.types import (
    BallDetection,
    BallTrack,
    BBox,
    Detection,
    Keypoint,
    PlayerTrack,
)


def _det(cx, cy, keypoints=None):
    return Detection(
        bbox=BBox(cx - 5, cy - 5, cx + 5, cy + 5),
        confidence=0.9,
        keypoints=keypoints or [],
    )


def _track(track_id, centers, timestamps, keypoints_list=None):
    dets = []
    for i, (cx, cy) in enumerate(centers):
        kps = keypoints_list[i] if keypoints_list else None
        dets.append(_det(cx, cy, kps))
    return PlayerTrack(track_id=track_id, detections=dets, timestamps=list(timestamps))


def _moment(ts, track_id, ball_center):
    return {"timestamp": ts, "track_id": track_id, "ball_center": ball_center}


# -- (١) التمرير: انتقال حيازة من A إلى B خلال فجوة قصيرة -------------------


def test_pass_counted_on_possession_change_within_gap():
    players = [
        _track(1, [(0, 0)], [0.0]),
        _track(2, [(50, 0)], [1.0]),
    ]
    ball_track = BallTrack(
        detections=[BallDetection(BBox(-5, -5, 5, 5), 0.9), BallDetection(BBox(45, -5, 55, 5), 0.9)],
        timestamps=[0.0, 1.0],
    )
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(1.0, 2, (50, 0)),
    ]
    analyzer = MatchEventAnalyzer(pixels_per_meter=10, pass_max_gap_s=3.0)
    result = analyzer.analyze(players, ball_track, timeline)

    assert result[1]["passes"] == 1
    assert result[2]["passes_received"] == 1


def test_no_pass_when_gap_exceeds_threshold():
    players = [
        _track(1, [(0, 0)], [0.0]),
        _track(2, [(50, 0)], [10.0]),
    ]
    ball_track = BallTrack(detections=[], timestamps=[])
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(10.0, 2, (50, 0)),
    ]
    analyzer = MatchEventAnalyzer(pixels_per_meter=10, pass_max_gap_s=3.0)
    result = analyzer.analyze(players, ball_track, timeline)

    assert result[1]["passes"] == 0
    assert result[2]["passes_received"] == 0
    # لكن الاستعادة يجب أن تُحتسب لأي انتقال حيازة نحو لاعب
    assert result[2]["recoveries"] == 1


# -- (١ب) الترقية بمعلومات الفريق: تمرير داخل الفريق مقابل استيلاء بينهما ----


def test_pass_within_same_team_when_team_info_available():
    players = [
        _track(1, [(0, 0)], [0.0]),
        _track(2, [(50, 0)], [1.0]),
    ]
    ball_track = BallTrack(detections=[], timestamps=[])
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(1.0, 2, (50, 0)),
    ]
    analyzer = MatchEventAnalyzer(pixels_per_meter=10, pass_max_gap_s=3.0)
    result = analyzer.analyze(
        players, ball_track, timeline, team_by_track={1: "A", 2: "A"}
    )

    assert result[1]["passes"] == 1
    assert result[2]["passes_received"] == 1
    assert result[2]["challenges_won"] == 0


def test_turnover_between_different_teams_not_counted_as_pass():
    players = [
        _track(1, [(0, 0)], [0.0]),
        _track(2, [(50, 0)], [1.0]),
    ]
    ball_track = BallTrack(detections=[], timestamps=[])
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(1.0, 2, (50, 0)),
    ]
    analyzer = MatchEventAnalyzer(pixels_per_meter=10, pass_max_gap_s=3.0)
    result = analyzer.analyze(
        players, ball_track, timeline, team_by_track={1: "A", 2: "B"}
    )

    assert result[1]["passes"] == 0
    assert result[2]["passes_received"] == 0
    assert result[2]["challenges_won"] == 1


# -- (٢) المراوغة: احتفاظ + مسافة + تغيّر اتجاه -------------------------------


def test_dribble_detected_on_sustained_possession_with_direction_change():
    players = [_track(1, [(0, 0)], [0.0])]
    ball_track = BallTrack(detections=[], timestamps=[])
    # الكرة تقطع مسافة كبيرة مع تغيّر اتجاه واضح (زاوية قائمة) بينما نفس الحائز
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(1.0, 1, (300, 0)),   # 300 بكسل = 30م بـ ppm=10
        _moment(2.0, 1, (300, 300)),  # تغيّر اتجاه 90 درجة
    ]
    analyzer = MatchEventAnalyzer(
        pixels_per_meter=10, dribble_min_distance_m=2.0, dribble_min_direction_change_deg=25.0
    )
    result = analyzer.analyze(players, ball_track, timeline)

    assert result[1]["dribbles"] == 1


def test_no_dribble_when_moving_in_straight_line():
    players = [_track(1, [(0, 0)], [0.0])]
    ball_track = BallTrack(detections=[], timestamps=[])
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(1.0, 1, (100, 0)),
        _moment(2.0, 1, (300, 0)),  # نفس الاتجاه، بلا تغيّر زاوية
    ]
    analyzer = MatchEventAnalyzer(pixels_per_meter=10)
    result = analyzer.analyze(players, ball_track, timeline)

    assert result[1]["dribbles"] == 0


def test_no_dribble_when_distance_too_small():
    players = [_track(1, [(0, 0)], [0.0])]
    ball_track = BallTrack(detections=[], timestamps=[])
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(1.0, 1, (5, 0)),
        _moment(2.0, 1, (5, 5)),
    ]
    analyzer = MatchEventAnalyzer(pixels_per_meter=10, dribble_min_distance_m=2.0)
    result = analyzer.analyze(players, ball_track, timeline)

    assert result[1]["dribbles"] == 0


# -- (٣) الالتحام: تقارب + انتقال حيازة --------------------------------------


def test_challenge_won_when_players_close_at_transition():
    players = [
        _track(1, [(0, 0)], [1.0]),
        _track(2, [(10, 0)], [1.0]),  # قريب جداً من اللاعب 1
    ]
    ball_track = BallTrack(detections=[], timestamps=[])
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(1.0, 2, (10, 0)),
    ]
    analyzer = MatchEventAnalyzer(pixels_per_meter=10, challenge_proximity_px=60.0)
    result = analyzer.analyze(players, ball_track, timeline)

    assert result[2]["challenges_won"] == 1


def test_no_challenge_when_players_far_apart():
    players = [
        _track(1, [(0, 0)], [1.0]),
        _track(2, [(500, 500)], [1.0]),
    ]
    ball_track = BallTrack(detections=[], timestamps=[])
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(1.0, 2, (500, 500)),
    ]
    analyzer = MatchEventAnalyzer(pixels_per_meter=10, challenge_proximity_px=60.0)
    result = analyzer.analyze(players, ball_track, timeline)

    assert result[2]["challenges_won"] == 0


# -- (٤) الاستعادة: من None إلى لاعب ------------------------------------------


def test_recovery_counted_from_no_holder_to_player():
    players = [_track(1, [(0, 0)], [0.0])]
    ball_track = BallTrack(detections=[], timestamps=[])
    timeline = [
        _moment(0.0, None, (0, 0)),
        _moment(1.0, 1, (0, 0)),
    ]
    analyzer = MatchEventAnalyzer(pixels_per_meter=10)
    result = analyzer.analyze(players, ball_track, timeline)

    assert result[1]["recoveries"] == 1


# -- (٥) القفز: هبوط ثم ارتفاع في y ثم عودة -----------------------------------


def _kpts_with_ankles(y):
    kps = [Keypoint(0.0, 0.0, 0.9) for _ in range(17)]
    kps[15] = Keypoint(0.0, float(y), 0.9)
    kps[16] = Keypoint(0.0, float(y), 0.9)
    return kps


def test_jump_detected_on_vertical_rise_and_fall():
    # y الكاحل: 100 (أرض) -> 60 (ارتفاع 40px = 4م بـ ppm=10) -> 100 (هبوط)
    ys = [100, 100, 60, 100, 100]
    kpl = [_kpts_with_ankles(y) for y in ys]
    track = _track(1, [(0, 0)] * 5, [0.0, 1.0, 2.0, 3.0, 4.0], keypoints_list=kpl)
    ball_track = BallTrack(detections=[], timestamps=[])
    analyzer = MatchEventAnalyzer(pixels_per_meter=10, jump_min_height_m=2.0)
    result = analyzer.analyze([track], ball_track, [])

    assert result[1]["jumps"] == 1


def test_no_jump_without_sufficient_height():
    ys = [100, 98, 96, 100]  # تذبذب بسيط دون العتبة
    kpl = [_kpts_with_ankles(y) for y in ys]
    track = _track(1, [(0, 0)] * 4, [0.0, 1.0, 2.0, 3.0], keypoints_list=kpl)
    ball_track = BallTrack(detections=[], timestamps=[])
    analyzer = MatchEventAnalyzer(pixels_per_meter=10, jump_min_height_m=2.0)
    result = analyzer.analyze([track], ball_track, [])

    assert result[1]["jumps"] == 0


# -- (٦) الرأسية: قرب الكرة من الرأس -------------------------------------------


def _kpts_with_nose(x, y):
    kps = [Keypoint(0.0, 0.0, 0.9) for _ in range(17)]
    kps[0] = Keypoint(float(x), float(y), 0.9)  # الأنف
    return kps


def test_header_detected_when_ball_near_head():
    kpl = [_kpts_with_nose(100, 50)]
    track = _track(1, [(100, 100)], [0.0], keypoints_list=kpl)
    ball_track = BallTrack(
        detections=[BallDetection(BBox(95, 45, 105, 55), 0.9)],  # مركز قريب من الأنف (100,50)
        timestamps=[0.0],
    )
    analyzer = MatchEventAnalyzer(pixels_per_meter=10, header_proximity_px=45.0)
    result = analyzer.analyze([track], ball_track, [])

    assert result[1]["headers"] == 1


def test_no_header_when_ball_far_from_head():
    kpl = [_kpts_with_nose(100, 50)]
    track = _track(1, [(100, 100)], [0.0], keypoints_list=kpl)
    ball_track = BallTrack(
        detections=[BallDetection(BBox(495, 495, 505, 505), 0.9)],  # بعيد جداً
        timestamps=[0.0],
    )
    analyzer = MatchEventAnalyzer(pixels_per_meter=10, header_proximity_px=45.0)
    result = analyzer.analyze([track], ball_track, [])

    assert result[1]["headers"] == 0


# -- (٧) نسبة الحيازة ----------------------------------------------------------


def test_possession_pct_computed_correctly():
    players = [_track(1, [(0, 0)], [0.0]), _track(2, [(0, 0)], [0.0])]
    ball_track = BallTrack(detections=[], timestamps=[])
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(1.0, 1, (0, 0)),
        _moment(2.0, 2, (0, 0)),
        _moment(3.0, None, (0, 0)),
    ]
    analyzer = MatchEventAnalyzer(pixels_per_meter=10)
    result = analyzer.analyze(players, ball_track, timeline)

    assert result[1]["possession_pct"] == 50.0
    assert result[2]["possession_pct"] == 25.0


# -- (٨) حالات حديّة ------------------------------------------------------------


def test_empty_possession_timeline_yields_zero_metrics():
    players = [_track(1, [(0, 0)], [0.0])]
    ball_track = BallTrack(detections=[], timestamps=[])
    analyzer = MatchEventAnalyzer(pixels_per_meter=10)
    result = analyzer.analyze(players, ball_track, [])

    assert result[1] == {
        "passes": 0,
        "passes_received": 0,
        "dribbles": 0,
        "challenges_won": 0,
        "recoveries": 0,
        "jumps": 0,
        "headers": 0,
        "possession_pct": 0.0,
        "shots": 0,
        "max_shot_speed_mps": 0.0,
    }


def test_single_player_no_pass_or_challenge():
    players = [_track(1, [(0, 0)], [0.0])]
    ball_track = BallTrack(detections=[], timestamps=[])
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(1.0, 1, (0, 0)),
    ]
    analyzer = MatchEventAnalyzer(pixels_per_meter=10)
    result = analyzer.analyze(players, ball_track, timeline)

    assert result[1]["passes"] == 0
    assert result[1]["challenges_won"] == 0
    assert result[1]["possession_pct"] == 100.0


# -- (٩) التسديدة/الكرة المُرسَلة بسرعة عالية (سرعة كرة حقيقية) ----------------


def test_shot_detected_when_ball_fast_after_possession_lost():
    # لاعب 1 يفقد الحيازة عند t=1.0؛ الكرة بعدها تقطع 100px بين t=1.0 وt=1.1
    # بـ ppm=10 => 10م / 0.1ث = 100 m/s >> shot_min_speed_mps=8.0
    players = [_track(1, [(0, 0)], [0.0])]
    ball_track = BallTrack(
        detections=[
            BallDetection(BBox(-5, -5, 5, 5), 0.9),
            BallDetection(BBox(95, -5, 105, 5), 0.9),
        ],
        timestamps=[1.0, 1.1],
    )
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(1.0, None, (0, 0)),  # مغادرة اللاعب 1
    ]
    analyzer = MatchEventAnalyzer(
        pixels_per_meter=10, shot_min_speed_mps=8.0, shot_window_frames=5
    )
    result = analyzer.analyze(players, ball_track, timeline)

    assert result[1]["shots"] == 1
    # المسافة: 100px / 10 ppm = 10م؛ الزمن: 0.1ث => 100.0 m/s بالضبط
    assert result[1]["max_shot_speed_mps"] == 100.0


def test_no_shot_when_ball_slow_after_possession_lost():
    # الكرة تتحرك ببطء بعد المغادرة: 10px بين t=1.0 وt=1.0+1.0
    # بـ ppm=10 => 1م / 1ث = 1 m/s << shot_min_speed_mps=8.0
    players = [_track(1, [(0, 0)], [0.0])]
    ball_track = BallTrack(
        detections=[
            BallDetection(BBox(-5, -5, 5, 5), 0.9),
            BallDetection(BBox(5, -5, 15, 5), 0.9),
        ],
        timestamps=[1.0, 2.0],
    )
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(1.0, None, (0, 0)),
    ]
    analyzer = MatchEventAnalyzer(pixels_per_meter=10, shot_min_speed_mps=8.0)
    result = analyzer.analyze(players, ball_track, timeline)

    assert result[1]["shots"] == 0
    assert result[1]["max_shot_speed_mps"] == 0.0


def test_no_shot_metrics_when_ball_track_empty():
    players = [_track(1, [(0, 0)], [0.0])]
    ball_track = BallTrack(detections=[], timestamps=[])
    timeline = [
        _moment(0.0, 1, (0, 0)),
        _moment(1.0, None, (0, 0)),
    ]
    analyzer = MatchEventAnalyzer(pixels_per_meter=10)
    result = analyzer.analyze(players, ball_track, timeline)

    assert result[1]["shots"] == 0
    assert result[1]["max_shot_speed_mps"] == 0.0


def test_no_ball_track_does_not_crash():
    players = [_track(1, [(0, 0)], [0.0])]
    ball_track = BallTrack()
    analyzer = MatchEventAnalyzer(pixels_per_meter=10)
    result = analyzer.analyze(players, ball_track, [])

    assert result[1]["headers"] == 0
