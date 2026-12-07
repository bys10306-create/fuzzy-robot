// Shared domain types & enums used across logic modules

import type {
  PlayerMatchStats,
  WeeklyLoadSummary,
  InjuryRisk,
} from '@faa/contracts';

export interface LoadEntry {
  playerId: string;
  date: string; // ISO date (YYYY-MM-DD)
  load: number;
}

export interface DateRange {
  start: Date;
  end: Date;
}

export { PlayerMatchStats, WeeklyLoadSummary, InjuryRisk };
