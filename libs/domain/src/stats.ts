// Player performance aggregation from raw match events
// Per-90 normalization + key metrics used across dashboards

import type { MatchEvent, PlayerMatchStats } from '@faa/contracts';

export interface MatchContext {
  matchId: string;
  playerId: string;
  minutesPlayed: number;
}

function isGoal(e: MatchEvent): boolean {
  return e.eventType === 'goal' || (e.eventType === 'shot' && e.outcome === 'goal');
}

/**
 * Aggregates raw events into per-match player statistics.
 * Events must already be filtered to a single match + player.
 */
export function aggregatePlayerMatch(
  events: MatchEvent[],
  ctx: MatchContext,
): PlayerMatchStats {
  const stats: PlayerMatchStats = {
    playerId: ctx.playerId,
    matchId: ctx.matchId,
    minutes: ctx.minutesPlayed,
    goals: 0,
    assists: 0,
    shots: 0,
    shotsOnTarget: 0,
    xg: 0,
    xa: 0,
    passesAttempted: 0,
    passesCompleted: 0,
    passAccuracy: 0,
    keyPasses: 0,
    tackles: 0,
    interceptions: 0,
    dribblesWon: 0,
    duelsWon: 0,
    aerialWon: 0,
    dispossessed: 0,
  };

  for (const e of events) {
    switch (e.eventType) {
      case 'pass': {
        stats.passesAttempted++;
        if (e.outcome === 'complete') stats.passesCompleted++;
        if (e.tags?.keyPass) stats.keyPasses++;
        if (e.xa) stats.xa += e.xa;
        break;
      }
      case 'shot':
        stats.shots++;
        if (e.outcome === 'on_target' || isGoal(e)) stats.shotsOnTarget++;
        if (e.xg) stats.xg += e.xg;
        if (isGoal(e)) stats.goals++;
        break;
      case 'goal':
        stats.goals++;
        break;
      case 'tackle':
        if (e.outcome === 'won') {
          stats.tackles++;
          stats.duelsWon++;
        }
        break;
      case 'interception':
        stats.interceptions++;
        break;
      case 'dribble':
        if (e.outcome === 'complete') {
          stats.dribblesWon++;
          stats.duelsWon++;
        }
        break;
      case 'aerial':
        if (e.outcome === 'won') {
          stats.aerialWon++;
          stats.duelsWon++;
        }
        break;
      case 'clearance':
        if (e.tags?.assist || e.tags?.keyPass) stats.assists++;
        break;
    }
  }

  stats.passAccuracy =
    stats.passesAttempted > 0
      ? Number(((stats.passesCompleted / stats.passesAttempted) * 100).toFixed(1))
      : 0;

  return stats;
}

/** Normalize any stat to per-90-minute rate. */
export function per90(value: number, minutes: number): number {
  if (!minutes) return 0;
  return Number(((value / minutes) * 90).toFixed(2));
}

/** Sum stats across matches to produce season aggregate. */
export function sumStats(matches: PlayerMatchStats[]): PlayerMatchStats {
  if (matches.length === 0) {
    throw new Error('sumStats requires at least one match');
  }
  const base = matches[0];
  const total: PlayerMatchStats = {
    ...base,
    minutes: matches.reduce((a, b) => a + b.minutes, 0),
    goals: matches.reduce((a, b) => a + b.goals, 0),
    assists: matches.reduce((a, b) => a + b.assists, 0),
    shots: matches.reduce((a, b) => a + b.shots, 0),
    shotsOnTarget: matches.reduce((a, b) => a + b.shotsOnTarget, 0),
    xg: matches.reduce((a, b) => a + b.xg, 0),
    xa: matches.reduce((a, b) => a + b.xa, 0),
    passesAttempted: matches.reduce((a, b) => a + b.passesAttempted, 0),
    passesCompleted: matches.reduce((a, b) => a + b.passesCompleted, 0),
    keyPasses: matches.reduce((a, b) => a + b.keyPasses, 0),
    tackles: matches.reduce((a, b) => a + b.tackles, 0),
    interceptions: matches.reduce((a, b) => a + b.interceptions, 0),
    dribblesWon: matches.reduce((a, b) => a + b.dribblesWon, 0),
    duelsWon: matches.reduce((a, b) => a + b.duelsWon, 0),
    aerialWon: matches.reduce((a, b) => a + b.aerialWon, 0),
    dispossessed: matches.reduce((a, b) => a + b.dispossessed, 0),
  };
  total.passAccuracy =
    total.passesAttempted > 0
      ? Number(((total.passesCompleted / total.passesAttempted) * 100).toFixed(1))
      : 0;
  return total;
}

/** Per-90 season view for dashboards. */
export function per90Summary(matches: PlayerMatchStats[]): Record<string, number> {
  const total = sumStats(matches);
  const m = total.minutes;
  return {
    minutes: m,
    goalsPer90: per90(total.goals, m),
    assistsPer90: per90(total.assists, m),
    shotsPer90: per90(total.shots, m),
    shotsOnTargetPer90: per90(total.shotsOnTarget, m),
    xgPer90: per90(total.xg, m),
    xaPer90: per90(total.xa, m),
    keyPassesPer90: per90(total.keyPasses, m),
    tacklesPer90: per90(total.tackles, m),
    interceptionsPer90: per90(total.interceptions, m),
    dribblesWonPer90: per90(total.dribblesWon, m),
    duelsWonPer90: per90(total.duelsWon, m),
    aerialWonPer90: per90(total.aerialWon, m),
    passAccuracy: total.passAccuracy,
  };
}
