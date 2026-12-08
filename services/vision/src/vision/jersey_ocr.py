"""قراءة رقم القميص من صور اللاعبين (OCR اختياري).

المحرك الافتراضي RapidOCR (ONNX، بلا torch). يمكن حقن أي محرك في الاختبارات:
``engine(image) -> [(text, confidence), ...]``.

طريقة العمل:
  1. قصّ منطقة القميص (الجزء العلوي الأوسط من صندوق اللاعب) من الإطار.
  2. تشغيل OCR واستخراج الأرقام الصالحة (0–99).
  3. تجميع الأصوات عبر الإطارات وترجيحها بالثقة والاتفاق، فيُنتج رقم واحد
     لكل مسار مع ثقة نهائية. المدرب يؤكّد أو يصحّح في الواجهة.
"""
from __future__ import annotations

import logging
import re
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np

from src.common.types import BBox

logger = logging.getLogger(__name__)

# نسبة الجزء العلوي من صندوق اللاعب الذي يحتوي القميص عادةً.
_TORSO_TOP_RATIO = 0.10
_TORSO_BOTTOM_RATIO = 0.55
_TORSO_SIDE_MARGIN = 0.15

_MIN_CONFIDENCE = 0.5
_MIN_CROP_SIDE = 8

_DIGITS = re.compile(r"\d+")


@dataclass(frozen=True)
class JerseyReading:
    """قراءة واحدة: رقم قميص محتمل مع ثقتها."""

    number: int
    confidence: float


OcrEngine = Callable[[np.ndarray], list[tuple[str, float]]]


def torso_crop(image: np.ndarray, bbox: BBox) -> np.ndarray | None:
    """قصّ منطقة القميص من الإطار الكامل حسب صندوق اللاعب."""
    width = bbox.x2 - bbox.x1
    height = bbox.y2 - bbox.y1
    if width <= 2 or height <= 2:
        return None

    left = int(bbox.x1 + width * _TORSO_SIDE_MARGIN)
    right = int(bbox.x2 - width * _TORSO_SIDE_MARGIN)
    top = int(bbox.y1 + height * _TORSO_TOP_RATIO)
    bottom = int(bbox.y1 + height * _TORSO_BOTTOM_RATIO)

    frame_h, frame_w = image.shape[:2]
    left, right = max(0, left), min(frame_w, right)
    top, bottom = max(0, top), min(frame_h, bottom)
    if right - left < _MIN_CROP_SIDE or bottom - top < _MIN_CROP_SIDE:
        return None
    return image[top:bottom, left:right]


def parse_jersey_readings(
    lines: list[tuple[str, float]],
    *,
    min_confidence: float = _MIN_CONFIDENCE,
) -> list[JerseyReading]:
    """يحوّل مخرجات OCR إلى أرقام قمصان صالحة (0–99)."""
    readings: list[JerseyReading] = []
    for raw_text, raw_confidence in lines:
        text = str(raw_text).strip()
        # أخطاء شائعة على الأرقام: O/o بدل 0 وI/l بدل 1.
        cleaned = text.replace("O", "0").replace("o", "0").replace("I", "1").replace("l", "1")
        match = _DIGITS.search(cleaned)
        confidence = float(raw_confidence)
        if not match or confidence < min_confidence:
            continue
        digits = match.group(0)
        if len(digits) > 2:
            continue
        number = int(digits)
        if 0 <= number <= 99:
            readings.append(JerseyReading(number=number, confidence=confidence))
    return readings


class JerseyNumberReader:
    """يقرأ أرقام القمصان من الإطارات ويجمّع الأصوات لكل مسار."""

    def __init__(self, engine: OcrEngine | None = None) -> None:
        self._engine = engine
        self._engine_unavailable = False
        self._votes: dict[int, list[JerseyReading]] = {}

    def read_frame(self, image: np.ndarray, bbox: BBox) -> list[JerseyReading]:
        """قراءة واحدة من إطار لصندوق لاعب (تعيد [] عند تعذّر القصّ/المحرك)."""
        engine = self._ensure_engine()
        if engine is None:
            return []
        crop = torso_crop(image, bbox)
        if crop is None:
            return []
        try:
            lines = engine(crop)
        except Exception:  # noqa: BLE001 - فشل OCR لا يُسقط التحليل
            logger.warning("فشل OCR لرقم القميص", exc_info=True)
            return []
        return parse_jersey_readings(lines)

    def add_votes(self, track_id: int, readings: list[JerseyReading]) -> None:
        if readings:
            self._votes.setdefault(track_id, []).extend(readings)

    def best(self, track_id: int) -> JerseyReading | None:
        """الرقم الفائز بترجيح الثقة × الاتفاق عبر كل قراءات المسار."""
        votes = self._votes.get(track_id) or []
        if not votes:
            return None

        totals: dict[int, list[float]] = {}
        for vote in votes:
            entry = totals.setdefault(vote.number, [0.0, 0.0])
            entry[0] += vote.confidence
            entry[1] += 1

        number, (confidence_sum, count) = max(
            totals.items(), key=lambda item: (item[1][0], item[1][1])
        )
        agreement = count / len(votes)
        mean_confidence = confidence_sum / count
        return JerseyReading(
            number=number,
            confidence=round(min(1.0, mean_confidence * agreement), 3),
        )

    def results(self) -> dict[int, JerseyReading]:
        return {
            track_id: reading
            for track_id in self._votes
            if (reading := self.best(track_id)) is not None
        }

    def _ensure_engine(self) -> OcrEngine | None:
        if self._engine is not None:
            return self._engine
        if self._engine_unavailable:
            return None
        try:
            from rapidocr_onnxruntime import RapidOCR  # noqa: PLC0415
        except ImportError:
            logger.warning(
                "OCR غير متاح (ثبّت rapidocr-onnxruntime) — تخطّي قراءة أرقام القمصان."
            )
            self._engine_unavailable = True
            return None

        ocr = RapidOCR()

        def run(image: np.ndarray) -> list[tuple[str, float]]:
            raw, _elapsed = ocr(image)
            return [(item[1], float(item[2])) for item in (raw or [])]

        self._engine = run
        return run
