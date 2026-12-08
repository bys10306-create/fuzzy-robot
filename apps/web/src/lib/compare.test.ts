import { describe, expect, it } from 'vitest';
import type { PlayerSummary } from './api';
import { buildSummaryComparison, countAhead } from './compare';

function summary(overrides: Partial<PlayerSummary> = {}): PlayerSummary {
  return {
    playerId: 'p1',
    sessionCount: 2,
    totals: {
      distanceM: 100,
      sprints: 4,
      passes: 10,
      passesReceived: 5,
      shots: 2,
      dribbles: 1,
      recoveries: 3,
      challengesWon: 1,
      headers: 0,
      jumps: 0,
      kicks: 6,
    },
    averages: { avgSpeedMps: 2, possessionPct: 10 },
    peaks: { maxSpeedMps: 7, maxShotSpeedMps: 20 },
    lastSessionAt: null,
    trend: null,
    ...overrides,
  };
}

describe('buildSummaryComparison', () => {
  it('returns [] when a summary is missing', () => {
    expect(buildSummaryComparison(null, summary())).toEqual([]);
    expect(buildSummaryComparison(summary(), null)).toEqual([]);
  });

  it('normalizes each metric against the larger player', () => {
    const rows = buildSummaryComparison(
      summary(),
      summary({ totals: { ...summary().totals!, distanceM: 50 } }),
    );
    const distance = rows.find((row) => row.key === 'distanceM');
    expect(distance).toMatchObject({ a: 100, b: 50, aNorm: 1, bNorm: 0.5 });
  });

  it('skips missing sections and metrics that are zero for both', () => {
    const rows = buildSummaryComparison(
      summary({ averages: null, totals: { ...summary().totals!, shots: 0 } }),
      summary({ averages: null, totals: { ...summary().totals!, shots: 0 } }),
    );
    expect(rows.find((row) => row.key === 'avgSpeed')).toBeUndefined();
    expect(rows.find((row) => row.key === 'possession')).toBeUndefined();
    expect(rows.find((row) => row.key === 'shots')).toBeUndefined();
  });

  it('counts who is ahead per metric', () => {
    const rows = buildSummaryComparison(
      summary(),
      summary({ totals: { ...summary().totals!, distanceM: 200, sprints: 1 } }),
    );
    const ahead = countAhead(rows);
    expect(ahead.a).toBeGreaterThanOrEqual(1); // السبرنتات
    expect(ahead.b).toBeGreaterThanOrEqual(1); // المسافة
  });
});
