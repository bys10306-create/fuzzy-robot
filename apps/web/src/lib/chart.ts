/** تحويل سلاسل أرقام إلى نقاط SVG بسيطة (للخطوط الزمنية الصغيرة). */

export interface ScaledPoint {
  x: number;
  y: number;
}

/**
 * يوزّع القيم على عرض/ارتفاع معيّنين مع هامش، بحيث تكون الأعلى أعلى الشكل.
 * القيم المتساوية كلها ترسم في الوسط، ونقطة واحدة ترسم في المنتصف أفقيًا.
 */
export function scaleSeries(
  values: number[],
  width: number,
  height: number,
  padding = 2,
): ScaledPoint[] {
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const innerWidth = Math.max(0, width - padding * 2);
  const innerHeight = Math.max(0, height - padding * 2);

  return values.map((value, index) => ({
    x:
      values.length === 1
        ? width / 2
        : padding + (index / (values.length - 1)) * innerWidth,
    y:
      span === 0
        ? height / 2
        : padding + (1 - (value - min) / span) * innerHeight,
  }));
}

/** نقاط polyline جاهزة لسمة SVG. */
export function toPolyline(points: ScaledPoint[]): string {
  return points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
}
