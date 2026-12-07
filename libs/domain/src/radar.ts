// Player radar chart scoring - 4-axis (Technical/Tactical/Physical/Mental)
// Combined from match stats + coach/self assessments, normalized 0..1 per axis.

import type { PlayerMatchStats } from '@faa/contracts';

export type RadarAxis = 'technical' | 'tactical' | 'physical' | 'mental';

export interface RadarScore {
  playerId: string;
  axes: Record<RadarAxis, number>; // 0..1
  metrics: Record<RadarAxis, Array<{ key: string; label: string; value: number; max: number }>>;
  updatedAt: string;
}

export interface AssessmentScore {
  technical: number; // 1..10
  tactical: number;
  physical: number;
  mental: number;
}

export interface MatchStatsBundle {
  per90: Record<string, number>;
  position: string;
}

// Per-axis metric extractors. Each returns a normalized 0..1 value and the raw pair.
interface MetricSpec {
  key: string;
  label: string;
  /** Extract normalized 0..1 from per-90 stats */
  extract: (p: Record<string, number>) => number;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

const TECHNICAL_METRICS: MetricSpec[] = [
  { key: 'passAccuracy', label: 'دقة التمرير', extract: (p) => clamp01((p.passAccuracy ?? 0) / 90) },
  { key: 'passesPer90', label: 'تمريرات/90', extract: (p) => clamp01((p.passesAttempted ?? 0) / 80) },
  { key: 'keyPassesPer90', label: 'تمريرات مفتاحية/90', extract: (p) => clamp01((p.keyPassesPer90 ?? 0) / 3) },
  { key: 'shotsOnTargetPer90', label: 'تسديدات على المرمى/90', extract: (p) => clamp01((p.shotsOnTargetPer90 ?? 0) / 3) },
];

const TACTICAL_METRICS: MetricSpec[] = [
  { key: 'interceptionsPer90', label: 'اعتراضات/90', extract: (p) => clamp01((p.interceptionsPer90 ?? 0) / 5) },
  { key: 'tacklesPer90', label: 'تدخلات/90', extract: (p) => clamp01((p.tacklesPer90 ?? 0) / 6) },
  { key: 'duelsWonPer90', label: 'مبارزات مكسب/90', extract: (p) => clamp01((p.duelsWonPer90 ?? 0) / 12) },
  { key: 'dribblesWonPer90', label: 'مراوغات ناجحة/90', extract: (p) => clamp01((p.dribblesWonPer90 ?? 0) / 5) },
];

const PHYSICAL_METRICS: MetricSpec[] = [
  { key: 'aerialWonPer90', label: 'كرات هوائية/90', extract: (p) => clamp01((p.aerialWonPer90 ?? 0) / 8) },
  { key: 'sprintM', label: 'سرعة قصوى', extract: () => 0.7 }, // filled from fitness tests when available
  { key: 'duelsWonPer90', label: 'قوة البدنية', extract: (p) => clamp01((p.duelsWonPer90 ?? 0) / 14) },
];

const MENTAL_METRICS: MetricSpec[] = [
  { key: 'consistency', label: 'ثبات الأداء', extract: () => 0.65 }, // from assessment/questionnaire
  { key: 'focus', label: 'التركيز', extract: () => 0.6 },
  { key: 'resilience', label: 'المرونة الذهنية', extract: () => 0.6 },
];

const METRICS_BY_AXIS: Record<RadarAxis, MetricSpec[]> = {
  technical: TECHNICAL_METRICS,
  tactical: TACTICAL_METRICS,
  physical: PHYSICAL_METRICS,
  mental: MENTAL_METRICS,
};

const DEFAULT_ASSESSMENT: AssessmentScore = { technical: 6, tactical: 6, physical: 6, mental: 6 };

/**
 * Combines objective match stats (per-90) with subjective assessment scores
 * (1..10) into a normalized 0..1 radar for the four axes.
 * 70% objective / 30% assessment weight.
 */
export function buildRadarScore(
  playerId: string,
  per90: Record<string, number>,
  assessment: AssessmentScore = DEFAULT_ASSESSMENT,
): RadarScore {
  const axes = {} as Record<RadarAxis, number>;
  const metrics = {} as RadarScore['metrics'];

  const objectiveWeight = 0.7;
  const subjectiveWeight = 0.3;

  for (const axis of Object.keys(METRICS_BY_AXIS) as RadarAxis[]) {
    const specs = METRICS_BY_AXIS[axis];
    const extracted = specs.map((s) => ({
      key: s.key,
      label: s.label,
      value: s.extract(per90),
      max: 1,
    }));
    // average of normalized objective metrics
    const objective =
      extracted.length > 0
        ? extracted.reduce((a, m) => a + m.value, 0) / extracted.length
        : 0.5;
    const subjective = assessment[axis] / 10;
    axes[axis] = Number(
      (objective * objectiveWeight + subjective * subjectiveWeight).toFixed(3),
    );
    metrics[axis] = extracted;
  }

  return {
    playerId,
    axes,
    metrics,
    updatedAt: new Date().toISOString(),
  };
}

/** Overall potential score (0..1) = weighted average of the four axes. */
export function overallScore(r: RadarScore): number {
  const w = { technical: 0.3, tactical: 0.3, physical: 0.2, mental: 0.2 };
  const sum = (Object.keys(w) as RadarAxis[]).reduce(
    (acc, axis) => acc + r.axes[axis] * w[axis],
    0,
  );
  return Number(sum.toFixed(3));
}

/** Radar radius for drawing the polygon. */
export function radarPolygon(r: RadarScore, size: number): Array<{ x: number; y: number }> {
  const axes = (Object.keys(r.axes) as RadarAxis[]).reverse();
  const n = axes.length;
  return axes.map((axis, i) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    const radius = r.axes[axis] * size;
    return {
      x: Number((size + radius * Math.cos(angle)).toFixed(2)),
      y: Number((size + radius * Math.sin(angle)).toFixed(2)),
    };
  });
}

/** Radial grid rings (0.25, 0.5, 0.75, 1.0) for background. */
export function radarGrid(size: number, levels: number[] = [0.25, 0.5, 0.75, 1]): Array<Array<{ x: number; y: number }>> {
  const axes = ['technical', 'tactical', 'physical', 'mental'].reverse();
  return levels.map((lvl) =>
    axes.map((_, i) => {
      const angle = (Math.PI * 2 * i) / axes.length - Math.PI / 2;
      const radius = lvl * size;
      return {
        x: Number((size + radius * Math.cos(angle)).toFixed(2)),
        y: Number((size + radius * Math.sin(angle)).toFixed(2)),
      };
    }),
  );
}
