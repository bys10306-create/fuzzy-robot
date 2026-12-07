import { describe, expect, it } from 'vitest';
import type { MatchEvent } from '@faa/contracts';
import {
  aggregatePlayerMatch,
  per90,
  per90Summary,
  sumStats,
} from './stats';

function ev(p: Partial<MatchEvent>): MatchEvent {
  return {
    time: '2026-01-01T00:00:00Z',
    id: Math.random().toString(),
    matchId: 'm1',
    playerId: 'p1',
    minute: 1,
    second: 0,
    period: 1,
    eventType: 'pass',
    outcome: 'complete',
    ...p,
  };
}

describe('aggregatePlayerMatch', () => {
  it('counts goals/shots/xg correctly', () => {
    const events = [
      ev({ eventType: 'shot', outcome: 'goal', xg: 0.5 }),
      ev({ eventType: 'shot', outcome: 'off_target', xg: 0.1 }),
      ev({ eventType: 'shot', outcome: 'on_target', xg: 0.2 }),
    ];
    const s = aggregatePlayerMatch(events, { matchId: 'm1', playerId: 'p1', minutesPlayed: 90 });
    expect(s.goals).toBe(1);
    expect(s.shots).toBe(3);
    expect(s.shotsOnTarget).toBe(2);
    expect(s.xg).toBeCloseTo(0.8, 5);
  });

  it('tracks passes and accuracy', () => {
    const events = [
      ev({ eventType: 'pass', outcome: 'complete' }),
      ev({ eventType: 'pass', outcome: 'complete' }),
      ev({ eventType: 'pass', outcome: 'incomplete' }),
    ];
    const s = aggregatePlayerMatch(events, { matchId: 'm1', playerId: 'p1', minutesPlayed: 90 });
    expect(s.passesAttempted).toBe(3);
    expect(s.passesCompleted).toBe(2);
    expect(s.passAccuracy).toBeCloseTo(66.7, 1);
  });

  it('counts defensive actions', () => {
    const events = [
      ev({ eventType: 'tackle', outcome: 'won' }),
      ev({ eventType: 'tackle', outcome: 'lost' }),
      ev({ eventType: 'interception', outcome: 'complete' }),
      ev({ eventType: 'aerial', outcome: 'won' }),
    ];
    const s = aggregatePlayerMatch(events, { matchId: 'm1', playerId: 'p1', minutesPlayed: 90 });
    expect(s.tackles).toBe(1);
    expect(s.interceptions).toBe(1);
    expect(s.aerialWon).toBe(1);
    expect(s.duelsWon).toBe(2);
  });
});

describe('per90 + sumStats', () => {
  it('normalizes to per 90 minutes', () => {
    expect(per90(2, 45)).toBeCloseTo(4, 2); // 2 goals in 45 min
    expect(per90(1, 90)).toBe(1);
  });

  it('sums multiple matches', () => {
    const m1 = aggregatePlayerMatch([ev({ eventType: 'shot', outcome: 'goal', xg: 0.4 })], {
      matchId: 'm1', playerId: 'p1', minutesPlayed: 90,
    });
    const m2 = aggregatePlayerMatch([ev({ eventType: 'shot', outcome: 'goal', xg: 0.6 })], {
      matchId: 'm2', playerId: 'p1', minutesPlayed: 45,
    });
    const total = sumStats([m1, m2]);
    expect(total.goals).toBe(2);
    expect(total.minutes).toBe(135);
  });

  it('per90Summary produces season rates', () => {
    const m1 = aggregatePlayerMatch(
      [ev({ eventType: 'shot', outcome: 'goal', xg: 0.4 }), ev({ eventType: 'pass', outcome: 'complete' })],
      { matchId: 'm1', playerId: 'p1', minutesPlayed: 90 },
    );
    const s = per90Summary([m1]);
    expect(s.goalsPer90).toBe(1);
    expect(s.xgPer90).toBeCloseTo(0.4, 2);
  });
});
