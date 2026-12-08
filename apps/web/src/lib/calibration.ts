/**
 * مساعدة معايرة الملعب في الويب: تحويل نقرة على عنصر <video> إلى إحداثيات
 * بكسل في الفيديو الأصلي، والتحقق من اكتمال النقاط قبل إرسالها للتحليل.
 */

export interface VideoRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CalibrationPoint {
  x: number;
  y: number;
}

export interface PitchCalibrationInput {
  pointsPx: [number, number][];
  pitchLengthM: number;
  pitchWidthM: number;
}

/** ترتيب النقر المتوقع: دائري حول الملعب بدءًا من الزاوية الأولى. */
export const CALIBRATION_ORDER_HINT = [
  'الزاوية اليسرى القريبة (أسفل الصورة)',
  'الزاوية اليمنى القريبة',
  'الزاوية اليمنى البعيدة (أعلى الصورة)',
  'الزاوية اليسرى البعيدة',
] as const;

/**
 * يحوّل نقرة بالمتصفح إلى إحداثيات الفيديو الطبيعية (videoWidth/videoHeight)
 * مع تقييدها داخل أبعاد الفيديو.
 */
export function toVideoPoint(
  clientX: number,
  clientY: number,
  rect: VideoRect,
  videoWidth: number,
  videoHeight: number,
): CalibrationPoint {
  if (rect.width <= 0 || rect.height <= 0 || videoWidth <= 0 || videoHeight <= 0) {
    return { x: 0, y: 0 };
  }
  const x = ((clientX - rect.left) / rect.width) * videoWidth;
  const y = ((clientY - rect.top) / rect.height) * videoHeight;
  return {
    x: Math.round(Math.min(Math.max(x, 0), videoWidth) * 100) / 100,
    y: Math.round(Math.min(Math.max(y, 0), videoHeight) * 100) / 100,
  };
}

/** يبني مدخل المعايرة إن كانت النقاط مكتملة والأبعاد موجبة، وإلا undefined. */
export function buildCalibration(
  points: CalibrationPoint[],
  pitchLengthM: number,
  pitchWidthM: number,
): PitchCalibrationInput | undefined {
  if (points.length !== 4) return undefined;
  if (!Number.isFinite(pitchLengthM) || pitchLengthM <= 0) return undefined;
  if (!Number.isFinite(pitchWidthM) || pitchWidthM <= 0) return undefined;
  return {
    pointsPx: points.map((point) => [point.x, point.y]),
    pitchLengthM,
    pitchWidthM,
  };
}
