// Player comparison - side-by-side radar overlay + stat bars.
// Uses radar scores and raw per-90 stats to produce comparison rows.

import type { RadarScore } from './radar';
import { overallScore } from './radar';

export interface ComparisonRow {
  key: string;
  label: string;
  /** playerA raw value */
  a: number;
  /** playerB raw value */
  b: number;
  /** 0..1 normalized for bar length */
  aNorm: number;
  bNorm: number;
}

export interface PlayerComparison {
  playerA: { id: string; name: string };
  playerB: { id: string; name: string };
  radarA: RadarScore;
  radarB: RadarScore;
  rows: ComparisonRow[];
  overallA: number;
  overallB: number;
  /** list of keys where A is clearly ahead (delta >= 0.1) */
  aheadA: string[];
  aheadB: string[];
}

const STAT_LABELS: Record<string, string> = {
  goalsPer90: 'أهداف/90',
  assistsPer90: 'صناعة/90',
  xgPer90: 'xG/90',
  xaPer90: 'xA/90',
  shotsPer90: 'تسديدات/90',
  shotsOnTargetPer90: 'على المرمى/90',
  keyPassesPer90: 'تمريرات مفتاحية/90',
  passAccuracy: 'دقة التمرير %',
  tacklesPer90: 'تدخلات/90',
  interceptionsPer90: 'اعتراضات/90',
  dribblesWonPer90: 'مراوغات ناجحة/90',
  duelsWonPer90: 'مبارزات مكسب/90',
  aerialWonPer90: 'كرات هوائية/90',
};

/** Stats to show as bars in the comparison. */
const COMPARISON_KEYS = [
  'goalsPer90',
  'assistsPer90',
  'xgPer90',
  'xaPer90',
  'shotsOnTargetPer90',
  'keyPassesPer90',
  'passAccuracy',
  'tacklesPer90',
  'interceptionsPer90',
  'dribblesWonPer90',
  'aerialWonPer90',
];

/**
 * Builds a comparison between two players from their per-90 bundles and radar
 * scores. Stats with a value of 0 for both are excluded.
 */
export function comparePlayers(
  playerA: { id: string; name: string },
  playerB: { id: string; name: string },
  per90A: Record<string, number>,
  per90B: Record<string, number>,
  radarA: RadarScore,
  radarB: RadarScore,
): PlayerComparison {
  const rows: ComparisonRow[] = [];

  for (const key of COMPARISON_KEYS) {
    const a = per90A[key] ?? 0;
    const b = per90B[key] ?? 0;
    if (a === 0 && b === 0) continue;
    const label = STAT_LABELS[key] ?? key;
    // Normalize by the max of the pair (or a sensible default for accuracy %)
    const max = key === 'passAccuracy' ? 100 : Math.max(a, b, 1);
    rows.push({
      key,
      label,
      a,
      b,
      aNorm: a / max,
      bNorm: b / max,
    });
  }

  // Sort rows by average importance (highest first)
  rows.sort(
    (x, y) =>
      Math.max(x.aNorm, x.bNorm) - Math.max(y.aNorm, y.bNorm),
  );

  const overallA = overallScore(radarA);
  const overallB = overallScore(radarB);

  const aheadA: string[] = [];
  const aheadB: string[] = [];
  for (const axis of Object.keys(radarA.axes) as Array<keyof typeof radarA.axes>) {
    const diff = radarA.axes[axis] - radarB.axes[axis];
    if (diff >= 0.1) aheadA.push(axis);
    else if (diff <= -0.1) aheadB.push(axis);
  }

  return {
    playerA,
    playerB,
    radarA,
    radarB,
    rows,
    overallA,
    overallB,
    aheadA,
    aheadB,
  };
}

/** Axes translation for display. */
export const AXIS_LABELS: Record<string, string> = {
  technical: 'تقني',
  tactical: 'تكتيكي',
  physical: 'بدني',
  mental: 'ذهني',
};
