"""تشغيل تحليل فيديو مسجّل وإنتاج ``VisionSessionResult``.

هذا هو الجسر بين خط الأنابيب الحالي (``analyze_video.analyze``) والعقد
الموحّد. لا يعرف شيئًا عن FastAPI أو قاعدة البيانات، لذا يمكن اختباره مباشرة.
"""
from __future__ import annotations

import logging
from pathlib import Path
from typing import Any, Callable

import cv2

from src.analysis.models import AnalysisRequest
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


def _kick_events(report: dict[str, Any]) -> list[dict[str, Any]]:
    """تحويل ``kick_events`` (timestamps) إلى أحداث مرشّحة للقصّ."""
    events: list[dict[str, Any]] = []
    for track_id, metrics in (report.get("players") or {}).items():
        if not isinstance(metrics, dict):
            continue
        for ts in metrics.get("kick_events") or []:
            try:
                timestamp = float(ts)
            except (TypeError, ValueError):
                continue
            events.append(
                {
                    "trackId": int(track_id),
                    "type": "kick",
                    "timestamp": timestamp,
                    "confidence": 0.5,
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

    if analyze_fn is None:
        from analyze_video import _params, analyze as _analyze  # noqa: PLC0415

        params = _params(
            video=str(video),
            max_frames=max_frames,
            stride=request.stride,
        )
        report = _analyze(params, progress_cb=lambda msg: emit(40, msg))
    else:
        report = analyze_fn(video=video, max_frames=max_frames, stride=request.stride)

    emit(75, "اكتمل التحليل، تجهيز العقد واللقطات")

    events = _kick_events(report)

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
    if not ppm:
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
            "method": "player_height" if ppm else "fallback",
        },
        warnings=warnings,
        model_versions={"detector": "yolov8n.pt", "pose": "yolov8n-pose.pt"},
    )

    emit(95, "تم بناء نتيجة الجلسة")
    return result
