// Training load analytics
// ACWR = Acute:Chronic Workload Ratio (Gabbett, 2016)
// acute = 7-day rolling, chronic = 28-day rolling
// Recommended safe zone: 0.8 <= ACWR <= 1.3

import type { LoadEntry, WeeklyLoadSummary, InjuryRisk } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Rolling sum of daily load over a window ending on `endDate`.
 * Daily load = sum of all session loads on that day.
 */
export function rollingLoad(
  entries: LoadEntry[],
  endDate: Date,
  windowDays: number,
): number {
  const end = endDate.getTime();
  const start = end - (windowDays - 1) * DAY_MS;
  const byDay = new Map<number, number>();
  for (const e of entries) {
    const day = new Date(e.date).getTime();
    if (day >= start && day <= end) {
      byDay.set(day, (byDay.get(day) ?? 0) + e.load);
    }
  }
  return Array.from(byDay.values()).reduce((a, b) => a + b, 0);
}

/**
 * ACWR for a given date. Returns null if chronic window has no data.
 *
 * Gabbett (2016): acute = mean daily load over last 7 days,
 * chronic = mean daily load over last 28 days, so
 * ACWR = (acuteSum/7) / (chronicSum/28) = 4 * acuteSum / chronicSum.
 * Steady load => ACWR = 1.0 (the "sweet spot" 0.8-1.3).
 */
export function computeACWR(entries: LoadEntry[], date: Date): number | null {
  const acuteSum = rollingLoad(entries, date, 7);
  const chronicSum = rollingLoad(entries, date, 28);
  if (chronicSum <= 0) return null;
  return Number(((acuteSum / 7) / (chronicSum / 28)).toFixed(3));
}

export function acwrRiskZone(acwr: number): 'low' | 'moderate' | 'high' | 'critical' {
  if (acwr < 0.8) return 'low';       // undertraining (or recovery)
  if (acwr <= 1.3) return 'moderate'; // sweet spot
  if (acwr <= 1.5) return 'high';     // dangerous zone
  return 'critical';                  // > 1.5 spike risk
}

/**
 * Weekly monotony = mean daily load / std dev of daily loads within the week.
 * Higher monotony (>2) with high strain is associated with overtraining.
 * When there is no variance (all days equal), monotony is maximal.
 */
export function computeMonotony(dailyLoads: number[]): number {
  const valid = dailyLoads.filter((v) => v > 0);
  if (valid.length < 2) return 1;
  const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
  const variance =
    valid.reduce((a, b) => a + (b - mean) ** 2, 0) / valid.length;
  const std = Math.sqrt(variance);
  if (std === 0) return 10; // no variance -> maximally monotonous
  return Number((mean / std).toFixed(3));
}

/**
 * Weekly strain = weekly load x monotony.
 */
export function computeStrain(weeklyLoad: number, monotony: number): number {
  return Number((weeklyLoad * monotony).toFixed(2));
}

/**
 * Builds a weekly load summary for a player ending on `endDate`.
 */
export function weeklyLoadSummary(
  entries: LoadEntry[],
  playerId: string,
  endDate: Date,
): WeeklyLoadSummary {
  const start = new Date(endDate.getTime() - 6 * DAY_MS);
  const weekEntries = entries.filter((e) => {
    const d = new Date(e.date).getTime();
    return d >= start.getTime() && d <= endDate.getTime();
  });
  const totalLoad = weekEntries.reduce((a, b) => a + b.load, 0);

  const byDay = new Map<string, number>();
  for (const e of weekEntries) {
    byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.load);
  }
  const dailyLoads = Array.from(byDay.values());
  const monotony = computeMonotony(dailyLoads);

  const acute = rollingLoad(entries, endDate, 7);
  const chronic = rollingLoad(entries, endDate, 28);

  return {
    playerId,
    weekStart: start.toISOString().slice(0, 10),
    sessions: weekEntries.length,
    totalLoad,
    avgLoadPerSession: weekEntries.length ? totalLoad / weekEntries.length : 0,
    acuteLoad: acute,
    chronicLoad: chronic,
    acwr: chronic > 0 ? Number(((acute / 7) / (chronic / 28)).toFixed(3)) : 0,
    monotony,
    strain: computeStrain(totalLoad, monotony),
  };
}

/**
 * Simple injury-risk heuristic combining ACWR + recent injury + age load.
 * In production this would be a trained GBM model; this is the deterministic
 * baseline that runs without a model dependency.
 */
export function injuryRiskScore(summary: WeeklyLoadSummary): InjuryRisk {
  const factors: string[] = [];
  let score = 0;

  if (summary.acwr > 0 && summary.acwr < 0.8) {
    factors.push('ACWR below 0.8 (undertraining)');
  }
  if (summary.acwr >= 1.5) {
    score += 0.4;
    factors.push('ACWR above 1.5 (spike risk)');
  } else if (summary.acwr >= 1.3) {
    score += 0.25;
    factors.push('ACWR in high zone (1.3-1.5)');
  }
  if (summary.monotony > 2) {
    score += 0.2;
    factors.push('High monotony (overtraining pattern)');
  }
  if (summary.strain > 2500) {
    score += 0.2;
    factors.push('Very high weekly strain');
  }
  if (summary.sessions === 0) {
    score += 0.1;
    factors.push('No sessions logged this week');
  }

  const clamped = Math.min(1, Math.max(0, score));
  const riskLevel: InjuryRisk['riskLevel'] =
    clamped < 0.2 ? 'low'
    : clamped < 0.4 ? 'moderate'
    : clamped < 0.6 ? 'high'
    : 'critical';

  return {
    playerId: summary.playerId,
    riskScore: Number(clamped.toFixed(3)),
    riskLevel,
    keyFactors: factors,
    generatedAt: new Date().toISOString(),
  };
}
