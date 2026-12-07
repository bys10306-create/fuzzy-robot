import { describe, expect, it } from 'vitest';
import {
  rollingLoad,
  computeACWR,
  acwrRiskZone,
  computeMonotony,
  computeStrain,
  weeklyLoadSummary,
  injuryRiskScore,
} from './acwr';
import type { LoadEntry } from './types';

function day(offsetDays: number, load: number): LoadEntry {
  const d = new Date('2026-01-15T00:00:00Z');
  d.setDate(d.getDate() + offsetDays);
  return { playerId: 'p1', date: d.toISOString().slice(0, 10), load };
}

describe('rollingLoad', () => {
  it('sums loads in the window only', () => {
    const entries = [day(-5, 100), day(-3, 50), day(-40, 999)];
    const end = new Date('2026-01-15T00:00:00Z');
    expect(rollingLoad(entries, end, 7)).toBe(150);
  });

  it('aggregates multiple loads on same day', () => {
    const entries = [day(-1, 30), day(-1, 20), day(-10, 500)];
    const end = new Date('2026-01-15T00:00:00Z');
    expect(rollingLoad(entries, end, 7)).toBe(50);
  });
});

describe('computeACWR', () => {
  it('returns null when chronic window has no data', () => {
    // Entry is 40 days ago: outside both 7d and 28d windows
    expect(computeACWR([day(-40, 50)], new Date('2026-01-15T00:00:00Z'))).toBeNull();
  });

  it('steady load yields ACWR ~ 1.0 (sweet spot)', () => {
    // 28 days of 50/day -> acute avg = chronic avg = 50 -> 1.0
    const entries: LoadEntry[] = [];
    for (let i = -27; i <= 0; i++) entries.push(day(i, 50));
    const acwr = computeACWR(entries, new Date('2026-01-15T00:00:00Z'));
    expect(acwr).toBeCloseTo(1, 2);
  });

  it('recent spike drives ACWR above 1.3 (danger zone)', () => {
    // Prior 21 days @50, last 7 days @200 -> acute avg 200, chronic avg 87.5
    const entries: LoadEntry[] = [];
    for (let i = -27; i <= -7; i++) entries.push(day(i, 50));
    for (let i = -6; i <= 0; i++) entries.push(day(i, 200));
    const acwr = computeACWR(entries, new Date('2026-01-15T00:00:00Z'));
    // chronic = 21*50 + 7*200 = 2450; acute = 7*200 = 1400
    // ACWR = (1400/7) / (2450/28) = 200 / 87.5 = 2.286
    expect(acwr).toBeGreaterThan(1.3);
  });
});

describe('acwrRiskZone', () => {
  it('maps zones correctly', () => {
    expect(acwrRiskZone(0.5)).toBe('low');
    expect(acwrRiskZone(1.0)).toBe('moderate');
    expect(acwrRiskZone(1.4)).toBe('high');
    expect(acwrRiskZone(1.6)).toBe('critical');
  });
});

describe('computeMonotony', () => {
  it('returns 1 with <2 valid days', () => {
    expect(computeMonotony([0, 50, 0])).toBe(1);
  });

  it('zero variance (steady loads) is maximally monotonous', () => {
    expect(computeMonotony([100, 100, 100, 100, 100, 100, 100])).toBe(10);
  });

  it('higher variance yields lower monotony', () => {
    const erratic = computeMonotony([200, 50, 20, 300, 10, 180, 40]);
    expect(erratic).toBeGreaterThan(0);
    expect(erratic).toBeLessThan(10);
  });
});

describe('weeklyLoadSummary + injuryRiskScore', () => {
  it('builds summary and risk for a steady week', () => {
    const entries: LoadEntry[] = [];
    for (let i = -27; i <= 0; i++) entries.push(day(i, 80));
    const summary = weeklyLoadSummary(entries, 'p1', new Date('2026-01-15T00:00:00Z'));
    expect(summary.sessions).toBe(7);
    expect(summary.acwr).toBeCloseTo(1, 2);
    const risk = injuryRiskScore(summary);
    expect(risk.playerId).toBe('p1');
    expect(['low', 'moderate', 'high', 'critical']).toContain(risk.riskLevel);
  });

  it('flags spike ACWR as high risk', () => {
    const entries: LoadEntry[] = [];
    for (let i = -27; i <= -7; i++) entries.push(day(i, 50));
    for (let i = -6; i <= 0; i++) entries.push(day(i, 200));
    const summary = weeklyLoadSummary(entries, 'p1', new Date('2026-01-15T00:00:00Z'));
    expect(summary.acwr).toBeGreaterThan(1.5);
    const risk = injuryRiskScore(summary);
    expect(risk.riskScore).toBeGreaterThan(0.3);
  });
});
