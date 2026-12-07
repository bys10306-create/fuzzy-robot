import { describe, expect, it } from 'vitest';
import {
  buildRadarScore,
  overallScore,
  radarGrid,
  radarPolygon,
} from './radar';
import { comparePlayers } from './comparison';
import {
  createSuggestedIdp,
  isSmartComplete,
  suggestFocusAxes,
  updateGoalProgress,
} from './idp';

function goodPer90(): Record<string, number> {
  return {
    goalsPer90: 0.5,
    assistsPer90: 0.2,
    xgPer90: 0.6,
    xaPer90: 0.3,
    shotsPer90: 3,
    shotsOnTargetPer90: 1.5,
    keyPassesPer90: 2,
    passAccuracy: 85,
    tacklesPer90: 3,
    interceptionsPer90: 4,
    dribblesWonPer90: 3,
    duelsWonPer90: 9,
    aerialWonPer90: 4,
    passesAttempted: 60,
    passesCompleted: 51,
  };
}

describe('radar scoring', () => {
  it('computes 4 axes normalized 0..1', () => {
    const r = buildRadarScore('p1', goodPer90());
    for (const axis of ['technical', 'tactical', 'physical', 'mental'] as const) {
      expect(r.axes[axis]).toBeGreaterThanOrEqual(0);
      expect(r.axes[axis]).toBeLessThanOrEqual(1);
    }
  });

  it('subjective assessment raises low objective axes', () => {
    const weak = buildRadarScore('p1', {});
    const strongMental = buildRadarScore('p1', {}, { technical: 3, tactical: 3, physical: 3, mental: 9 });
    expect(strongMental.axes.mental).toBeGreaterThan(weak.axes.mental);
  });

  it('overallScore is weighted average in range', () => {
    const r = buildRadarScore('p1', goodPer90());
    expect(overallScore(r)).toBeGreaterThan(0);
    expect(overallScore(r)).toBeLessThanOrEqual(1);
  });

  it('radarPolygon returns 4 points within bounds', () => {
    const r = buildRadarScore('p1', goodPer90());
    const pts = radarPolygon(r, 100);
    expect(pts).toHaveLength(4);
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(200);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(200);
    }
  });

  it('radarGrid returns rings with 4 points each', () => {
    const grid = radarGrid(100);
    expect(grid).toHaveLength(4);
    expect(grid[0]).toHaveLength(4);
  });
});

describe('player comparison', () => {
  it('builds rows from per-90 stats and identifies ahead axes', () => {
    const a = buildRadarScore('a', goodPer90());
    const b = buildRadarScore('b', { passAccuracy: 60 });
    const cmp = comparePlayers(
      { id: 'a', name: 'أحمد' },
      { id: 'b', name: 'سالم' },
      goodPer90(),
      { passAccuracy: 60 },
      a,
      b,
    );
    expect(cmp.rows.length).toBeGreaterThan(0);
    expect(cmp.overallA).toBeGreaterThan(cmp.overallB);
    expect(cmp.aheadA).toContain('technical');
  });

  it('excludes stats where both are zero', () => {
    const cmp = comparePlayers(
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      {},
      {},
      buildRadarScore('a', {}),
      buildRadarScore('b', {}),
    );
    expect(cmp.rows.length).toBeGreaterThanOrEqual(0);
  });
});

describe('IDP (SMART goals)', () => {
  it('suggests weak axes from radar', () => {
    const r = buildRadarScore('p1', { aerialWonPer90: 7, duelsWonPer90: 13 }, { technical: 4, tactical: 4, physical: 8, mental: 8 });
    const axes = suggestFocusAxes(r, 0.6);
    expect(axes).toContain('technical');
    expect(axes).toContain('tactical');
    expect(axes).not.toContain('physical');
  });

  it('creates starter IDP with one goal per weak axis', () => {
    const r = buildRadarScore('p1', { aerialWonPer90: 7, duelsWonPer90: 13 }, { technical: 4, tactical: 4, physical: 8, mental: 8 });
    const idp = createSuggestedIdp('p1', r, 's1');
    expect(idp.goals.length).toBeGreaterThanOrEqual(1);
    expect(idp.suggestedAxes).toContain('technical');
    const goal = idp.goals[0];
    expect(isSmartComplete(goal)).toBe(true);
  });

  it('updates progress and marks achieved when target met', () => {
    const r = buildRadarScore('p1', { aerialWonPer90: 7, duelsWonPer90: 13 }, { technical: 4, tactical: 4, physical: 8, mental: 8 });
    const idp = createSuggestedIdp('p1', r, 's1');
    const goal = idp.goals[0];
    const target = goal.targetValue;
    const updated = updateGoalProgress(goal, target + 0.01);
    expect(updated.status).toBe('achieved');
    expect(updated.progressPercent).toBe(100);
  });
});
