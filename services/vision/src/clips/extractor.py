"""قصّ لقطات الفيديو حول الأحداث المرشّحة (Recorded-first MVP).

لا نستخدم ffmpeg هنا حتى لا نضيف اعتمادية خارجية في هذه المرحلة؛ OpenCV
يكفي لتوليد مقاطع MP4 قابلة للمشاهدة. الترميز النهائي (H.264) يُضاف لاحقًا.
"""
from __future__ import annotations

import logging
import re
from pathlib import Path
from typing import Any, Callable

import cv2

logger = logging.getLogger(__name__)

_SAFE = re.compile(r"[^a-zA-Z0-9_-]+")


def _safe(value: str) -> str:
    return _SAFE.sub("-", value).strip("-") or "event"


def _video_meta(cap: cv2.VideoCapture) -> tuple[float, float, int, int]:
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    frame_count = float(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    return fps, frame_count, width, height


def extract_clips(
    video_path: str | Path,
    events: list[dict[str, Any]],
    out_dir: str | Path,
    *,
    pre_sec: float = 5.0,
    post_sec: float = 5.0,
    max_clips: int = 12,
    min_gap_sec: float = 2.0,
    progress_cb: Callable[[str], None] | None = None,
) -> list[dict[str, Any]]:
    """قصّ مقطع لكل حدث حول ``timestamp`` مع هامش قبل/بعد.

    يُرجع قائمة ``ClipInfo``-compatible dicts جاهزة لـ ``VisionSessionResult``.
    الأحداث المتقاربة جدًا تُدمج لتجنّب مقاطع متكرّرة.
    """
    video_path = Path(video_path)
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError(f"تعذّر فتح الفيديو لقصّ اللقطات: {video_path}")

    fps, frame_count, width, height = _video_meta(cap)
    duration = frame_count / fps if frame_count and fps else 0.0
    if width <= 0 or height <= 0:
        cap.release()
        raise RuntimeError("أبعاد الفيديو غير صالحة")

    # ترتيب الأحداث زمنيًا وتجاهل غير الصالح، ثم دمج المتقارب.
    candidates: list[dict[str, Any]] = []
    for event in sorted(events, key=lambda e: float(e.get("timestamp", 0))):
        ts = float(event.get("timestamp", -1))
        if ts < 0 or (duration and ts > duration):
            continue
        if candidates and abs(ts - candidates[-1]["timestamp"]) < min_gap_sec:
            # احتفظ بالأعلى ثقة/الأهم
            if float(event.get("confidence", 0)) > float(candidates[-1].get("confidence", 0)):
                candidates[-1] = event
            continue
        candidates.append(event)

    clips: list[dict[str, Any]] = []
    for event in candidates[:max_clips]:
        ts = float(event.get("timestamp", 0))
        start = max(0.0, ts - pre_sec)
        end = min(duration, ts + post_sec) if duration else ts + post_sec
        if end - start < 0.5:
            continue

        track_id = event.get("trackId", event.get("track_id"))
        event_type = str(event.get("type", "event"))
        name = f"track-{track_id if track_id is not None else 'x'}-{_safe(event_type)}-{int(ts * 1000)}"
        clip_path = out_dir / f"{name}.mp4"
        thumb_path = out_dir / f"{name}.jpg"

        writer = cv2.VideoWriter(
            str(clip_path),
            cv2.VideoWriter_fourcc(*"mp4v"),
            fps,
            (width, height),
        )
        if not writer.isOpened():
            cap.release()
            raise RuntimeError("تعذّر إنشاء كاتب الفيديو (codec mp4v)")

        cap.set(cv2.CAP_PROP_POS_MSEC, start * 1000.0)
        frame_idx = 0
        saved_thumb = False
        thumb_at = int((end - start) * fps / 2)
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            pos_sec = start + frame_idx / fps
            if pos_sec > end:
                break
            writer.write(frame)
            if not saved_thumb and frame_idx >= thumb_at:
                ok_thumb, buf = cv2.imencode(".jpg", frame)
                if ok_thumb:
                    thumb_path.write_bytes(buf.tobytes())
                    saved_thumb = True
            frame_idx += 1
        writer.release()

        if not saved_thumb:
            logger.warning("لم تُحفظ صورة مصغّرة للقطة %s", name)

        if frame_idx == 0:
            clip_path.unlink(missing_ok=True)
            thumb_path.unlink(missing_ok=True)
            continue

        clips.append(
            {
                "key": str(clip_path),
                "trackId": track_id,
                "eventType": event_type,
                "startSec": round(start, 3),
                "endSec": round(end, 3),
                "durationSec": round(end - start, 3),
                "thumbnailKey": str(thumb_path),
                "confidence": float(event.get("confidence", 0.5)),
            }
        )
        if progress_cb:
            progress_cb(f"قُصّت لقطة {len(clips)}/{min(len(candidates), max_clips)}")

    cap.release()
    logger.info("تم توليد %d لقطة في %s", len(clips), out_dir)
    return clips
