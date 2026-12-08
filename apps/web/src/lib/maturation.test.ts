import { describe, expect, it } from 'vitest';
import { ageInYears, maturityOffset } from '@faa/domain';
import type { MeasurementRecord } from './api';
import { buildMaturationView, ZONE_LABELS } from './maturation';

const REF = new Date('2026-12-08T00:00:00Z');
const PLAYER = { dob: '2010-06-01' };

function measurement(overrides: Partial<MeasurementRecord> = {}): MeasurementRecord {
  return {
    id: 'm1',
    playerId: 'p1',
    measuredAt: '2026-12-01',
    heightCm: 165,
    weightKg: 55,
    sittingHeightCm: 86,
    bmi: 20.2,
    ...overrides,
  };
}

describe('buildMaturationView', () => {
  it('returns null without enough measurement data', () => {
    expect(buildMaturationView(PLAYER, [], REF)).toBeNull();
    expect(
      buildMaturationView(PLAYER, [measurement({ sittingHeightCm: undefined })], REF),
    ).toBeNull();
    expect(
      buildMaturationView(PLAYER, [measurement({ weightKg: undefined })], REF),
    ).toBeNull();
    expect(buildMaturationView({ dob: 'bad' }, [measurement()], REF)).toBeNull();
  });

  it('computes the same maturity offset as the domain function', () => {
    const view = buildMaturationView(PLAYER, [measurement()], REF);
    expect(view).not.toBeNull();

    const age = ageInYears(new Date('2010-06-01T00:00:00Z'), REF);
    const expected = maturityOffset('male', age, 165, 86, 165 - 86, 55);

    expect(view!.offsetYears).toBeCloseTo(Number(expected.toFixed(2)), 2);
    expect(view!.loadPercent).toBeGreaterThan(0);
    expect(view!.zoneLabel).toBe(ZONE_LABELS[view!.zone]);
    expect(view!.measurement.id).toBe('m1');
  });

  it('uses the first (latest) measurement', () => {
    const view = buildMaturationView(
      PLAYER,
      [
        measurement({ id: 'new', measuredAt: '2026-12-01' }),
        measurement({ id: 'old', heightCm: 150 }),
      ],
      REF,
    );
    expect(view!.measurement.id).toBe('new');
  });
});
