import { describe, expect, it } from 'vitest';
import type { LoadRecord } from './api';
import { buildLoadRisk, toLoadEntries } from './loads';

const END = new Date('2026-12-08T00:00:00Z');

function load(date: string, value: number): LoadRecord {
  return {
    id: `${date}-${value}`,
    academyId: 'acad-1',
    playerId: 'player-1',
    date,
    rpe: 5,
    durationMin: value / 5,
    load: value,
    createdAt: `${date}T10:00:00.000Z`,
  };
}

/** حمل يومي ثابت لكل أيام آخر 35 يومًا (يغطي نافذة 28 يومًا كاملة). */
function steady(value: number): LoadRecord[] {
  const loads: LoadRecord[] = [];
  for (let day = 0; day < 35; day += 1) {
    const date = new Date(END.getTime() - day * 86_400_000).toISOString().slice(0, 10);
    loads.push(load(date, value));
  }
  return loads;
}

describe('toLoadEntries', () => {
  it('maps API loads to domain entries', () => {
    expect(toLoadEntries([load('2026-12-01', 300)])).toEqual([
      { playerId: 'player-1', date: '2026-12-01', load: 300 },
    ]);
  });
});

describe('buildLoadRisk', () => {
  it('returns null without loads', () => {
    expect(buildLoadRisk([], 'player-1', END)).toBeNull();
  });

  it('keeps steady load in the safe zone', () => {
    const view = buildLoadRisk(steady(100), 'player-1', END);
    expect(view?.acwr).toBeCloseTo(1, 3);
    expect(view?.zone).toBe('moderate');
  });

  it('flags a load spike as high risk', () => {
    const loads = [
      ...steady(100).filter((entry) => entry.date < '2026-12-02'),
      ...['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'].map(
        (date) => load(date, 900),
      ),
    ];
    const view = buildLoadRisk(loads, 'player-1', END);
    expect(view!.acwr!).toBeGreaterThan(1.3);
    expect(['high', 'critical']).toContain(view!.zone);
    expect(view!.factors.length).toBeGreaterThan(0);
  });

  it('flags undertraining after a long break', () => {
    const loads = steady(100).filter((entry) => entry.date < '2026-12-02');
    const view = buildLoadRisk(loads, 'player-1', END);
    expect(view!.acwr!).toBeLessThan(0.8);
    expect(view!.zone).toBe('low');
  });
});
