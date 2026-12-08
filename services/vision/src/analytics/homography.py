"""معايرة أرضية الملعب عبر Homography من أربع نقاط.

الفكرة: بدل تقدير ``pixels_per_meter`` واحد لكل الفيديو من طول اللاعب (يتأثّر
بالمنظور: اللاعب البعيد يبدو أقصر فيصبح المقياس خاطئًا)، نطلب من المدرب تحديد
أربع نقاط على أرضية الملعب (زوايا مستطيل معروف الأبعاد) في الإطار، فنحسب
مصفوفة تحويل 3×3 تحوّل أي نقطة أرضية بالبكسل إلى إحداثيات الملعب بالأمتار.

ثم تُحسب السرعة والمسافة بتحويل الموضعين إلى إحداثيات الملعب وأخذ المسافة
بينهما — فتصبح دقيقة حتى مع منظور كاميرا مائل.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

Point = tuple[float, float]

_DEFAULT_PITCH_LENGTH_M = 105.0
_DEFAULT_PITCH_WIDTH_M = 68.0


def compute_homography(src: list[Point], dst: list[Point]) -> np.ndarray:
    """مصفوفة تحويل 3×3 (DLT) تنقل نقاط ``src`` إلى ``dst``.

    تتطلب أربع نقاط غير متدهورة (ليست ثلاث منها على استقامة واحدة).
    """
    if len(src) != 4 or len(dst) != 4:
        raise ValueError("homography تتطلب 4 نقاط في كل جانب")

    a = np.zeros((8, 8), dtype=float)
    b = np.zeros(8, dtype=float)
    for i, ((x, y), (u, v)) in enumerate(zip(src, dst)):
        a[2 * i] = [x, y, 1, 0, 0, 0, -u * x, -u * y]
        a[2 * i + 1] = [0, 0, 0, x, y, 1, -v * x, -v * y]
        b[2 * i] = u
        b[2 * i + 1] = v

    try:
        h = np.linalg.solve(a, b)
    except np.linalg.LinAlgError as exc:
        raise ValueError("نقاط المعايرة متدهورة (ثلاث نقاط على استقامة واحدة؟)") from exc
    return np.append(h, 1.0).reshape(3, 3)


@dataclass(frozen=True)
class PitchCalibration:
    """تحويل بكسل→متر على أرضية الملعب، مع مسافة ومقياس محلي في أي موضع."""

    homography: np.ndarray

    @classmethod
    def from_corners(
        cls,
        corners_px: list[Point],
        *,
        pitch_length_m: float = _DEFAULT_PITCH_LENGTH_M,
        pitch_width_m: float = _DEFAULT_PITCH_WIDTH_M,
    ) -> "PitchCalibration":
        """من أربع زوايا أرضية (بأي ترتيب دائري ثابت) إلى مستطيل الملعب.

        الترتيب المتوقع: الزاوية الأولى تقابل (0,0) ثم بالتتابع حول الملعب
        (مثلًا: يسار-قريب، يمين-قريب، يمين-بعيد، يسار-بعيد).
        """
        if pitch_length_m <= 0 or pitch_width_m <= 0:
            raise ValueError("أبعاد الملعب يجب أن تكون موجبة")
        dst = [
            (0.0, 0.0),
            (float(pitch_length_m), 0.0),
            (float(pitch_length_m), float(pitch_width_m)),
            (0.0, float(pitch_width_m)),
        ]
        return cls(compute_homography(list(corners_px), dst))

    @property
    def method(self) -> str:
        return "homography"

    def pixel_to_pitch(self, point: Point) -> Point:
        """تحويل نقطة بكسل أرضية إلى (x, y) بالأمتار داخل الملعب."""
        h = self.homography
        x, y = float(point[0]), float(point[1])
        w = h[2, 0] * x + h[2, 1] * y + h[2, 2]
        if abs(w) < 1e-12:
            raise ValueError("النقطة خارج مجال التحويل")
        return (
            (h[0, 0] * x + h[0, 1] * y + h[0, 2]) / w,
            (h[1, 0] * x + h[1, 1] * y + h[1, 2]) / w,
        )

    def distance_m(self, a: Point, b: Point) -> float:
        """المسافة الحقيقية بالأمتار بين نقطتين بكسل على أرضية الملعب."""
        pa = self.pixel_to_pitch(a)
        pb = self.pixel_to_pitch(b)
        return float(np.hypot(pa[0] - pb[0], pa[1] - pb[1]))

    def pixels_per_meter_at(self, point: Point) -> float:
        """المقياس المحلي حول نقطة: كم بكسل يقابل مترًا واحدًا."""
        x, y = float(point[0]), float(point[1])
        origin = self.pixel_to_pitch((x, y))
        dx = self.pixel_to_pitch((x + 1.0, y))
        dy = self.pixel_to_pitch((x, y + 1.0))
        meters_per_px = max(
            float(np.hypot(dx[0] - origin[0], dx[1] - origin[1])),
            float(np.hypot(dy[0] - origin[0], dy[1] - origin[1])),
        )
        return 1.0 / meters_per_px if meters_per_px > 0 else 0.0

    def representative_pixels_per_meter(self) -> float:
        """مقياس تقريبي عند منتصف الملعب (لعرضه في التقرير)."""
        center = np.array([0.0, 0.0, 1.0])
        inverse = np.linalg.inv(self.homography)
        center_px = inverse @ center
        if abs(center_px[2]) < 1e-12:
            return 0.0
        point = (center_px[0] / center_px[2], center_px[1] / center_px[2])
        return self.pixels_per_meter_at(point)
