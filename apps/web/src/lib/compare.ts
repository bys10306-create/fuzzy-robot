/**
 * منطق مقارنة لاعبين من ملخّصَي الجلسات (بيانات حقيقية من API فقط):
 * كل مقياس موجود عند الطرفين يظهر بصفّين متقابلين مع تطبيع 0..1 لطول الأشرطة.
 */
import type { PlayerSummary } from './api';

export interface CompareMetric {
  key: string;
  label: string;
  unit: string;
  a: number;
  b: number;
  /** 0..1 نسبة للقيمة الأكبر بين اللاعبين */
  aNorm: number;
  bNorm: number;
}

interface MetricSpec {
  key: string;
  label: string;
  unit: string;
  value: (summary: PlayerSummary) => number | undefined;
}

const SPECS: MetricSpec[] = [
  { key: 'distanceM', label: 'إجمالي المسافة', unit: 'م', value: (s) => s.totals?.distanceM },
  { key: 'sprints', label: 'السبرنتات', unit: '', value: (s) => s.totals?.sprints },
  { key: 'passes', label: 'التمريرات', unit: '', value: (s) => s.totals?.passes },
  { key: 'shots', label: 'التسديدات', unit: '', value: (s) => s.totals?.shots },
  { key: 'kicks', label: 'الركلات/اللمسات', unit: '', value: (s) => s.totals?.kicks },
  { key: 'avgSpeed', label: 'متوسط السرعة', unit: 'م/ث', value: (s) => s.averages?.avgSpeedMps },
  { key: 'maxSpeed', label: 'أقصى سرعة', unit: 'م/ث', value: (s) => s.peaks?.maxSpeedMps },
  { key: 'possession', label: 'الاستحواذ', unit: '%', value: (s) => s.averages?.possessionPct },
];

/** صفوف المقارنة بين ملخّصين (أو [] إن غاب أحدهما/لا توجد جلسات). */
export function buildSummaryComparison(
  a: PlayerSummary | null,
  b: PlayerSummary | null,
): CompareMetric[] {
  if (!a || !b) return [];
  const rows: CompareMetric[] = [];
  for (const spec of SPECS) {
    const av = spec.value(a);
    const bv = spec.value(b);
    if (av === undefined || bv === undefined) continue;
    if (av === 0 && bv === 0) continue;
    const max = Math.max(av, bv) || 1;
    rows.push({
      key: spec.key,
      label: spec.label,
      unit: spec.unit,
      a: av,
      b: bv,
      aNorm: av / max,
      bNorm: bv / max,
    });
  }
  return rows;
}

/** عدد المقاييس التي يتقدّم فيها كل لاعب. */
export function countAhead(rows: CompareMetric[]): { a: number; b: number } {
  let a = 0;
  let b = 0;
  for (const row of rows) {
    if (row.a > row.b) a += 1;
    else if (row.b > row.a) b += 1;
  }
  return { a, b };
}
