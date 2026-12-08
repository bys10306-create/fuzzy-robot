"""تشغيل تحليل فيديو مسجّل وإنتاج ``VisionSessionResult``.

هذا هو الجسر بين خط الأنابيب الحالي (``analyze_video.analyze``) والعقد
الموحّد. لا يعرف شيئًا عن FastAPI أو قاعدة البيانات، لذا يمكن اختباره مباشرة.
"""
from __future__ import annotations

import logging
import re
from pathlib import Path
from typing import Any, Callable

import cv2

from src.analysis.models import AnalysisRequest
from src.analytics.homography import PitchCalibration
from src.clips import extract_clips
from src.contracts import SourceInfo, VisionSessionResult, build_session_result

logger = logging.getLogger(__name__)

ProgressCallback = Callable[[int, str], None]


def _video_meta(path: Path) -> tuple[float | None, int | None, float | None]:
    """إرجاع (المدة بالثواني، عدد الإطارات، FPS) أو Nones عند الفشل."""
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        return None, None, None
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 0) or None
    frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    cap.release()
    duration = (frames / fps) if (fps and frames) else None
    return duration, frames or None, fps


_SPRINT_HIGHLIGHT_MIN_MPS = 3.0


def _candidate_events(report: dict[str, Any]) -> list[dict[str, Any]]:
    """أحداث مرشّحة للقصّ: ركلات + ذروة سرعة كل لاعب.

    الركلات تعتمد على طفرة سرعة الكاحل وقد لا تظهر في كل اللقطات (كاميرا
    واسعة/pose ضعيف). لذلك نضيف ذروة سرعة اللاعب كمرشّح "سبرنت" حتى لا تخرج
    الجلسة بلا أي لقطة قابلة للمراجعة.
    """
    events: list[dict[str, Any]] = []
    for track_id, metrics in (report.get("players") or {}).items():
        if not isinstance(metrics, dict):
            continue
        try:
            tid = int(track_id)
        except (TypeError, ValueError):
            continue

        for ts in metrics.get("kick_events") or []:
            try:
                timestamp = float(ts)
            except (TypeError, ValueError):
                continue
            events.append(
                {"trackId": tid, "type": "kick", "timestamp": timestamp, "confidence": 0.5}
            )

        peak = metrics.get("peak_speed_timestamp")
        max_speed = float(metrics.get("max_speed_mps") or 0.0)
        if peak is not None and max_speed >= _SPRINT_HIGHLIGHT_MIN_MPS:
            try:
                peak_ts = float(peak)
            except (TypeError, ValueError):
                continue
            events.append(
                {
                    "trackId": tid,
                    "type": "sprint",
                    "timestamp": peak_ts,
                    "confidence": round(min(1.0, max_speed / 9.0), 2),
                }
            )
    return events


def run_analysis(
    request: AnalysisRequest,
    *,
    analyze_fn: Callable[..., dict[str, Any]] | None = None,
    clip_fn: Callable[..., list[dict[str, Any]]] | None = None,
    progress_cb: ProgressCallback | None = None,
) -> VisionSessionResult:
    """تحليل ملف فيديو مسجّل وإرجاع العقد الموحّد.

    ``analyze_fn`` و``clip_fn`` قابلان للحقن في الاختبارات (بدون YOLO/GPU).
    """
    def emit(percent: int, message: str) -> None:
        if progress_cb:
            progress_cb(percent, message)

    video = Path(request.video_path)
    if not video.exists():
        raise FileNotFoundError(f"ملف الفيديو غير موجود: {video}")

    duration, frame_count, fps = _video_meta(video)
    max_frames = request.max_frames or frame_count or 10**9

    emit(10, f"فتح الفيديو: {video.name}")

    progress_re = re.compile(r"(\d+)\s*/\s*(\d+)")

    def analyze_progress(message: str) -> None:
        """تحويل رسائل "عولج X/Y إطاراً" إلى نسبة 10–70%."""
        match = progress_re.search(message)
        if match:
            done, total = int(match.group(1)), int(match.group(2))
            if total > 0:
                emit(10 + int(60 * min(1.0, done / total)), message)
                return
        emit(10, message)

    if analyze_fn is None:
        from analyze_video import _params, analyze as _analyze  # noqa: PLC0415

        params = _params(
            video=str(video),
            max_frames=max_frames,
            stride=request.stride,
            jersey_ocr=request.jersey_ocr,
            pitch_calibration=(
                PitchCalibration.from_corners(
                    request.calibration.points_px,
                    pitch_length_m=request.calibration.pitch_length_m,
                    pitch_width_m=request.calibration.pitch_width_m,
                )
                if request.calibration
                else None
            ),
        )
        report = _analyze(params, progress_cb=analyze_progress)
    else:
        report = analyze_fn(video=video, max_frames=max_frames, stride=request.stride)

    emit(75, "اكتمل التحليل، تجهيز العقد واللقطات")

    events = _candidate_events(report)

    assignments: dict[int, dict[str, Any]] = {}
    for key, assignment in request.assignments.items():
        try:
            track_id = int(key)
        except (TypeError, ValueError):
            continue
        assignments[track_id] = assignment.model_dump(by_alias=True)

    clips: list[dict[str, Any]] = []
    if request.extract_clips and request.max_clips > 0 and events:
        clip_impl = clip_fn or extract_clips
        try:
            clips = clip_impl(
                video,
                events,
                Path("data") / "clips" / request.job_id,
                pre_sec=request.clip_pre_sec,
                post_sec=request.clip_post_sec,
                max_clips=request.max_clips,
                progress_cb=lambda msg: emit(85, msg),
            )
        except Exception as exc:  # noqa: BLE001 - فشل القص لا يُسقط التحليل
            logger.warning("تعذّر قصّ اللقطات: %s", exc)
            clips = []

    warnings: list[str] = []
    if not assignments:
        warnings.append("لم يتم تعيين أي مسار إلى لاعب؛ النتائج بالمعرّفات فقط.")
    ppm = report.get("_ppm")
    method = report.get("_calibration_method") or (
        "player_height" if ppm else "fallback"
    )
    if method == "fallback":
        warnings.append("المعايرة احتياطية (طول اللاعب)؛ الدقة قد تنخفض.")
    if events and not clips:
        warnings.append("لم تُنتج لقطات رغم وجود أحداث مرشّحة.")

    result = build_session_result(
        report,
        job_id=request.job_id,
        academy_id=request.academy_id,
        camera_id=request.camera_id,
        source=SourceInfo(
            kind="local",
            url=str(video),
            filename=video.name,
            duration_sec=float(report.get("duration_seconds") or duration or 0),
            fps=fps,
        ),
        recorded_at=request.recorded_at,
        assignments=assignments,
        events=events,
        clips=clips,
        calibration={
            "pixelsPerMeter": float(ppm) if ppm else None,
            "method": method,
        },
        warnings=warnings,
        model_versions={"detector": "yolov8n.pt", "pose": "yolov8n-pose.pt"},
    )

    emit(95, "تم بناء نتيجة الجلسة")
    return result
