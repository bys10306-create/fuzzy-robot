"""العقود المشتركة بين كل الطبقات (Data Contracts).

تدفّق البيانات: Frame → list[Detection] → list[PlayerTrack] → SessionReport
كل طبقة تستهلك النوع الذي تنتجه الطبقة السابقة، ما يسمح ببنائها باستقلال.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    import numpy as np


@dataclass
class Frame:
    """إطار خام ملتقط من كاميرا، مع ختم زمني لحساب السرعة."""
    camera_id: str
    frame_index: int
    timestamp: float           # ثوانٍ (epoch) — أساس حسابات السرعة
    image: "np.ndarray"        # BGR كما يعطيها OpenCV


@dataclass
class BBox:
    x1: float
    y1: float
    x2: float
    y2: float

    @property
    def center(self) -> tuple[float, float]:
        return ((self.x1 + self.x2) / 2.0, (self.y1 + self.y2) / 2.0)


@dataclass
class Keypoint:
    """نقطة مفصل واحدة من نموذج الوضعية (بكسل + ثقة)."""
    x: float
    y: float
    confidence: float


@dataclass
class Detection:
    """لاعب مكتشَف في إطار واحد قبل ربطه بمسار زمني."""
    bbox: BBox
    confidence: float
    keypoints: list[Keypoint] = field(default_factory=list)


@dataclass
class PlayerTrack:
    """لاعب متتبَّع عبر الزمن — الوحدة التي تبني عليها طبقتا التحليل والإصابات."""
    track_id: int
    detections: list[Detection] = field(default_factory=list)
    timestamps: list[float] = field(default_factory=list)
    # تصنيف الفريق ("A"/"B") من لون الزيّ — None قبل التصنيف أو عند تعذّره
    team: str | None = None


@dataclass
class BallDetection:
    """الكرة مكتشَفة في إطار واحد (صنف sports ball في COCO)."""
    bbox: BBox
    confidence: float


@dataclass
class BallTrack:
    """الكرة متتبَّعة عبر الزمن — أساس حساب الحيازة والتمرير والمراوغة والراسيات."""
    detections: list[BallDetection] = field(default_factory=list)
    timestamps: list[float] = field(default_factory=list)


@dataclass
class SessionReport:
    """المخرَج النهائي بعد الجلسة: مقاييس + تنبيهات لكل لاعب."""
    camera_id: str
    started_at: float
    ended_at: float
    metrics: dict = field(default_factory=dict)   # track_id -> {speed, distance, ...}
    alerts: list = field(default_factory=list)     # تنبيهات الإصابات
