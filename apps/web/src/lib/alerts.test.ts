import { describe, expect, it } from 'vitest';
import type { InjuryRecord, LoadRecord, MeasurementRecord, Player } from './api';
import { buildAcademyAlerts } from './alerts';

const TODAY = new Date('2026-12-08T00:00:00Z');

function player(overrides: Partial<Player> = {}): Player {
  return {
    id: 'player-1',
    academyId: 'acad-1',
    firstName: 'سالم',
    lastName: 'العتيبي',
    dob: '2012-12-08',
    jerseyNumber: 7,
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function load(date: string, value: number): LoadRecord {
  return {
    id: `${date}-${value}`,
    academyId: 'acad-1',
    playerId: 'player-1',
    date,
    rpe: 5,
    durationMin: value / 5,
    load: value,
    createdAt: `${date}T10:00:00Z`,
  };
}

/** 35 يومًا بحمل ثابت ثم قفزة في الأسبوع الأخير. */
function spikeLoads(): LoadRecord[] {
  const loads: LoadRecord[] = [];
  for (let day = 7; day < 42; day += 1) {
    loads.push(load(shift(day), 100));
  }
  for (let day = 0; day < 7; day += 1) {
    loads.push(load(shift(day), 900));
  }
  return loads;
}

function shift(daysAgo: number): string {
  return new Date(TODAY.getTime() - daysAgo * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function injury(overrides: Partial<InjuryRecord> = {}): InjuryRecord {
  return {
    id: 'injury-1',
    academyId: 'acad-1',
    playerId: 'player-1',
    diagnosis: 'شد عضلي',
    onsetDate: '2026-12-01',
    rtpStage: 2,
    isRecurrence: false,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

function measurement(overrides: Partial<MeasurementRecord> = {}): MeasurementRecord {
  return {
    id: 'm1',
    playerId: 'player-1',
    measuredAt: '2026-12-01',
    heightCm: 165,
    weightKg: 55,
    sittingHeightCm: 86,
    ...overrides,
  };
}

describe('buildAcademyAlerts', () => {
  it('returns no alerts without data', () => {
    expect(buildAcademyAlerts([], {}, TODAY)).toEqual([]);
    expect(
      buildAcademyAlerts(
        [player()],
        { 'player-1': { loads: [], injuries: [], measurements: [] } },
        TODAY,
      ),
    ).toEqual([]);
  });

  it('builds load, injury and PHV alerts sorted by severity', () => {
    const alerts = buildAcademyAlerts(
      [player()],
      {
        'player-1': {
          loads: spikeLoads(),
          injuries: [injury()],
          measurements: [measurement()],
        },
      },
      TODAY,
    );

    const kinds = alerts.map((alert) => alert.kind);
    expect(kinds).toContain('load_risk');
    expect(kinds).toContain('injury');
    expect(kinds).toContain('phv');
    expect(alerts[0].severity).toBe('critical');
    expect(alerts.at(-1)?.severity).toBe('warning');
  });

  it('ignores returned injuries and safe loads', () => {
    const loads: LoadRecord[] = [];
    for (let day = 0; day < 35; day += 1) loads.push(load(shift(day), 100));

    const alerts = buildAcademyAlerts(
      [player({ dob: '2005-01-01' })],
      {
        'player-1': {
          loads,
          injuries: [injury({ returnDate: '2026-12-05', daysLost: 4 })],
          measurements: [],
        },
      },
      TODAY,
    );

    expect(alerts).toEqual([]);
  });
});
