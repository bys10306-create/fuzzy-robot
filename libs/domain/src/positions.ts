// Position profiling - comparing a player's stats against a benchmark profile
// per position. Benchmarks are normalized per-90 values with importance weights.

import type { PositionCode } from '@faa/contracts';
import type { PlayerMatchStats } from './types';

export interface PositionProfile {
  code: PositionCode;
  name: string;
  nameAr: string;
  /** Stat -> relative importance (0..1) for this position */
  weights: Record<keyof PlayerMatchStats, number>;
  /** Baseline per-90 benchmark values (seasonal averages for the position) */
  benchmark: Record<keyof PlayerMatchStats, number>;
}

/**
 * Benchmarks are illustrative defaults; production uses computed age-band
 * percentiles from the academy's own historical data (see init-sql).
 */
const DEFAULT_BENCHMARK: PositionProfile['benchmark'] = {
  playerId: 0, matchId: 0, minutes: 0,
  goals: 0, assists: 0, shots: 0, shotsOnTarget: 0,
  xg: 0, xa: 0, passesAttempted: 0, passesCompleted: 0, passAccuracy: 70,
  keyPasses: 1.5, tackles: 2, interceptions: 1.5, dribblesWon: 1,
  duelsWon: 4, aerialWon: 1.5, dispossessed: 1,
};

function profile(code: PositionCode, name: string, nameAr: string, weights: Partial<Record<keyof PlayerMatchStats, number>>): PositionProfile {
  const w = { ...DEFAULT_BENCHMARK };
  for (const k of Object.keys(weights) as Array<keyof PlayerMatchStats>) {
    w[k] = weights[k]!;
  }
  return { code, name, nameAr, weights: w, benchmark: DEFAULT_BENCHMARK };
}

export const POSITION_PROFILES: Record<PositionCode, PositionProfile> = {
  GK: profile('GK', 'Goalkeeper', 'حارس مرمى', { saves: 0 } as never),
  CB: profile('CB', 'Centre Back', 'قلب دفاع', {
    tackles: 0.9, interceptions: 0.9, aerialWon: 0.8, duelsWon: 0.8,
    passesCompleted: 0.5, passAccuracy: 0.6,
  } as never),
  LB: profile('LB', 'Left Back', 'ظهير أيسر', {
    tackles: 0.8, interceptions: 0.6, dribblesWon: 0.5,
    keyPasses: 0.5, passesCompleted: 0.5,
  } as never),
  RB: profile('RB', 'Right Back', 'ظهير أيمن', {
    tackles: 0.8, interceptions: 0.6, dribblesWon: 0.5,
    keyPasses: 0.5, passesCompleted: 0.5,
  } as never),
  DM: profile('DM', 'Defensive Midfielder', 'وسط دفاعي', {
    passesCompleted: 0.9, passAccuracy: 0.9, tackles: 0.8,
    interceptions: 0.8, duelsWon: 0.6,
  } as never),
  CM: profile('CM', 'Central Midfielder', 'وسط ميدان', {
    passesCompleted: 0.9, passAccuracy: 0.8, keyPasses: 0.6,
    tackles: 0.5, xa: 0.6,
  } as never),
  AM: profile('AM', 'Attacking Midfielder', 'وسط هجومي', {
    keyPasses: 0.9, xa: 0.9, assists: 0.8, shots: 0.6,
    xg: 0.6, dribblesWon: 0.6,
  } as never),
  LW: profile('LW', 'Left Winger', 'جناح أيسر', {
    dribblesWon: 0.9, keyPasses: 0.8, xa: 0.8, shots: 0.7,
    xg: 0.7, assists: 0.6,
  } as never),
  RW: profile('RW', 'Right Winger', 'جناح أيمن', {
    dribblesWon: 0.9, keyPasses: 0.8, xa: 0.8, shots: 0.7,
    xg: 0.7, assists: 0.6,
  } as never),
  ST: profile('ST', 'Striker', 'مهاجم صريح', {
    goals: 1, xg: 1, shots: 0.9, shotsOnTarget: 0.9,
    xa: 0.4, duelsWon: 0.4,
  } as never),
};

/**
 * Weighted "fit score" (0..1) of a player's per-90 stats against a position
 * benchmark. Uses only stats with non-zero weight.
 */
export function positionFitScore(
  playerStats: Record<keyof PlayerMatchStats, number>,
  profile_: PositionProfile,
): number {
  const keys = Object.keys(profile_.weights) as Array<keyof PlayerMatchStats>;
  let weightedSum = 0;
  let weightTotal = 0;

  for (const key of keys) {
    const w = profile_.weights[key] as number;
    const benchmark = profile_.benchmark[key] as number;
    if (w <= 0 || benchmark <= 0) continue;
    const actual = playerStats[key] ?? 0;
    const ratio = Math.min(1, actual / benchmark);
    weightedSum += ratio * w;
    weightTotal += w;
  }

  return weightTotal > 0 ? Number((weightedSum / weightTotal).toFixed(3)) : 0;
}

/**
 * Compares a player's stats against the ideal profile for their primary
 * position, returning strengths and weaknesses (keys below 70% of benchmark).
 */
export function analyzePositionFit(
  playerStats: Record<keyof PlayerMatchStats, number>,
  position: PositionCode,
): { score: number; strengths: string[]; weaknesses: string[] } {
  const p = POSITION_PROFILES[position];
  const keys = Object.keys(p.weights) as Array<keyof PlayerMatchStats>;
  const strengths: string[] = [];
  const weaknesses: string[] = [];

  for (const key of keys) {
    const w = p.weights[key] as number;
    const benchmark = p.benchmark[key] as number;
    if (w <= 0 || benchmark <= 0) continue;
    const actual = playerStats[key] ?? 0;
    const ratio = actual / benchmark;
    if (ratio >= 1.1) strengths.push(key);
    else if (ratio < 0.7) weaknesses.push(key);
  }

  return { score: positionFitScore(playerStats, p), strengths, weaknesses };
}
