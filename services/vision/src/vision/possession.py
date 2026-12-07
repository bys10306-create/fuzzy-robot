"""طبقة الرؤية — الحيازة: إسناد كل لحظة من مسار الكرة لأقرب لاعب.

تستهلك list[PlayerTrack] و BallTrack (src.common.types) وتنتج خطاً زمنياً
(list[dict]) للحيازة — الأساس الذي تُبنى عليه مقاييس التمرير والمراوغة
والاستحواذ لاحقاً. بايثون خالص بلا numpy، مطابقةً لنمط الطبقة.
"""
from __future__ import annotations

import logging

from src.common.types import BallTrack, PlayerTrack

logger = logging.getLogger(__name__)


def _player_center_at(track: PlayerTrack, timestamp: float) -> tuple[float, float] | None:
    """مركز صندوق اللاعب عند أقرب طابع زمني مطابق تماماً، أو أقرب سابق له.

    عند تساوي الأزمنة نأخذ التطابق المباشر. إن لم يوجد كشف بنفس الزمن
    (لاعب غاب مؤقتاً) نستخدم آخر كشف معروف قبل هذه اللحظة، وإن لم يوجد
    نرجع None (اللاعب لم يظهر بعد).
    """
    if not track.timestamps:
        return None

    best_index: int | None = None
    for i, ts in enumerate(track.timestamps):
        if ts == timestamp:
            best_index = i
            break
        if ts < timestamp:
            best_index = i  # آخر كشف قبل هذه اللحظة (يُستبدَل كلما تقدّمنا)

    if best_index is None:
        return None
    return track.detections[best_index].bbox.center


def assign_possession(
    player_tracks: list[PlayerTrack],
    ball_track: BallTrack,
    *,
    max_distance_px: float,
) -> list[dict]:
    """بناء خط زمني للحيازة: لكل لحظة في ball_track، أقرب لاعب ضمن المسافة القصوى.

    يرجع قائمة دicts بالشكل التالي (قابلة للاستهلاك مباشرة من مقاييس لاحقة)::

        {"timestamp": float, "track_id": int | None, "ball_center": (x, y)}

    ``track_id`` يكون None إن لم يوجد أي لاعب ضمن ``max_distance_px`` من
    مركز الكرة في تلك اللحظة (لا حائز — مثلاً كرة في الهواء أو بين لاعبين).
    """
    timeline: list[dict] = []

    for detection, timestamp in zip(ball_track.detections, ball_track.timestamps):
        ball_center = detection.bbox.center

        closest_track_id: int | None = None
        closest_distance = float("inf")

        for track in player_tracks:
            center = _player_center_at(track, timestamp)
            if center is None:
                continue
            dist = ((center[0] - ball_center[0]) ** 2 + (center[1] - ball_center[1]) ** 2) ** 0.5
            if dist <= max_distance_px and dist < closest_distance:
                closest_distance = dist
                closest_track_id = track.track_id

        timeline.append(
            {
                "timestamp": timestamp,
                "track_id": closest_track_id,
                "ball_center": ball_center,
            }
        )

    return timeline
