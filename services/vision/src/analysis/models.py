"""طلبات تحليل الفيديو المسجّل ونموذج المهمة."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class TrackAssignment(BaseModel):
    """تعيين مسار (track_id) إلى لاعب حقيقي."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    player_id: str | None = None
    jersey_number: int | None = Field(default=None, ge=0, le=99)
    jersey_confidence: float | None = Field(default=None, ge=0, le=1)


class PitchCalibrationInput(BaseModel):
    """معايرة أرضية الملعب: أربع نقاط بكسل تقابل مستطيل الملعب بالأمتار."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    points_px: list[tuple[float, float]] = Field(min_length=4, max_length=4)
    pitch_length_m: float = Field(default=105.0, gt=0)
    pitch_width_m: float = Field(default=68.0, gt=0)


class AnalysisRequest(BaseModel):
    """طلب تحليل ملف فيديو مسجّل.

    ``videoPath`` مسار محلي على خادم الرؤية (أو ملف رُفع مسبقًا إلى MinIO
    وتم تنزيله محليًا). لا يدعم هذا الإصدار روابط RTSP بعد.
    """

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    job_id: str = Field(min_length=1, pattern=r"^[A-Za-z0-9._-]+$")
    academy_id: str = Field(min_length=1)
    video_path: str = Field(min_length=1)
    camera_id: str | None = None
    recorded_at: datetime | None = None

    # معالجة: اترك max_frames فارغًا لتحليل الفيديو كاملًا.
    max_frames: int | None = Field(default=None, ge=1)
    stride: int = Field(default=3, ge=1, le=10)

    assignments: dict[str, TrackAssignment] = Field(default_factory=dict)

    # معايرة اختيارية لأرضية الملعب (homography) — تتقدّم على تقدير طول اللاعب.
    calibration: PitchCalibrationInput | None = None

    # قراءة أرقام القمصان بالـOCR (أبطأ) — تحتاج محرك OCR في بيئة التشغيل.
    jersey_ocr: bool = False

    extract_clips: bool = True
    clip_pre_sec: float = Field(default=5.0, ge=0, le=30)
    clip_post_sec: float = Field(default=5.0, ge=0, le=30)
    max_clips: int = Field(default=12, ge=0, le=100)

    metadata: dict[str, Any] = Field(default_factory=dict)
