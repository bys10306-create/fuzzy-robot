// Individual Development Plans (IDP) with SMART goals.
// A plan is player-scoped for a season, with goals linked to radar axes.

import type { RadarAxis, RadarScore } from './radar';

export type GoalStatus = 'not_started' | 'in_progress' | 'achieved' | 'missed';

export interface DevelopmentGoal {
  id: string;
  axis: RadarAxis;
  /** SMART components */
  title: string;
  specific: string;   // what exactly
  measurable: string; // how to measure (KPI)
  achievable: string; // how it will be achieved (actions)
  relevant: string;   // why it matters (link to position/phase)
  timeBound: string;  // deadline
  targetValue: number; // target for the KPI
  startValue: number;  // baseline
  status: GoalStatus;
  progressPercent: number; // 0..100
  createdBy: string;
  createdAt: string;
}

export interface Idp {
  id: string;
  playerId: string;
  seasonId?: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  goals: DevelopmentGoal[];
  /** auto-suggestion sources: which axes are below the threshold */
  suggestedAxes: RadarAxis[];
}

/**
 * Suggests development focus axes from a radar score: the lowest axes are
 * the natural IDP starting points.
 */
export function suggestFocusAxes(radar: RadarScore, threshold = 0.6): RadarAxis[] {
  const entries = (Object.keys(radar.axes) as RadarAxis[])
    .map((axis) => ({ axis, score: radar.axes[axis] }))
    .filter((e) => e.score < threshold)
    .sort((a, b) => a.score - b.score);
  return entries.map((e) => e.axis);
}

/**
 * Builds a starter IDP from a radar score: one goal per weak axis, with
 * measurable targets that would bring the axis to a target score.
 */
export function createSuggestedIdp(
  playerId: string,
  radar: RadarScore,
  seasonId?: string,
  coachName = 'AI Coach',
): Idp {
  const axes = suggestFocusAxes(radar);
  const goals: DevelopmentGoal[] = axes.map((axis, i) => {
    const current = radar.axes[axis];
    const target = Math.min(1, current + 0.2);
    return {
      id: `goal-${Date.now()}-${i}`,
      axis,
      title: `تطوير المحور ${axis}`,
      specific: `رفع مستوى ${axis} عبر التدريبات المخصصة والتمارين المركّزة`,
      measurable: `رفع درجة ${axis} من ${current.toFixed(2)} إلى ${target.toFixed(2)}`,
      achievable: 'حصة تدريبية أسبوعية مركّزة + تمرين منزلي + تقييم ذاتي بعد كل مباراة',
      relevant: `تلبية متطلبات مركز اللاعب وتحسين ملفه الشامل`,
      timeBound: 'بنهاية الموسم الحالي (8 أسابيع)',
      targetValue: target,
      startValue: current,
      status: 'not_started',
      progressPercent: 0,
      createdBy: coachName,
      createdAt: new Date().toISOString(),
    };
  });

  return {
    id: `idp-${Date.now()}`,
    playerId,
    seasonId,
    title: 'خطة التطوير المقترحة (ذكية)',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    goals,
    suggestedAxes: axes,
  };
}

/**
 * Updates goal progress given a new radar score. If the axis score reached
 * the target, the goal is marked achieved; partial progress is proportional.
 */
export function updateGoalProgress(
  goal: DevelopmentGoal,
  currentScore: number,
): DevelopmentGoal {
  const span = goal.targetValue - goal.startValue;
  const progress = span > 0 ? (currentScore - goal.startValue) / span : 0;
  const percent = Math.min(100, Math.max(0, Math.round(progress * 100)));
  const status: GoalStatus =
    currentScore >= goal.targetValue ? 'achieved' : percent > 0 ? 'in_progress' : 'not_started';
  return { ...goal, progressPercent: percent, status };
}

/** Whether a SMART goal is fully specified (all parts present). */
export function isSmartComplete(goal: Omit<DevelopmentGoal, 'id'>): boolean {
  return Boolean(
    goal.specific?.trim() &&
    goal.measurable?.trim() &&
    goal.achievable?.trim() &&
    goal.relevant?.trim() &&
    goal.timeBound?.trim() &&
    goal.targetValue > goal.startValue,
  );
}
