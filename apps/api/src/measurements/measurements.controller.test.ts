import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { PgDatabase } from '../db/database';
import { PlayersStore } from '../players/players.store';
import { MeasurementsController } from './measurements.controller';
import { MeasurementsStore, computeBmi } from './measurements.store';

// اختبارات وحدة: نجبر وضع الذاكرة بغض النظر عن بيئة التشغيل.
delete process.env.DATABASE_URL;

function build() {
  const players = new PlayersStore(new PgDatabase());
  const measurements = new MeasurementsStore(new PgDatabase());
  return {
    controller: new MeasurementsController(measurements, players),
    players,
  };
}

async function addPlayer(players: PlayersStore) {
  return players.create({
    academyId: 'acad-1',
    firstName: 'سالم',
    lastName: 'العتيبي',
    dob: '2010-03-03',
    jerseyNumber: 7,
  });
}

describe('MeasurementsController', () => {
  it('stores growth measurements newest first with a computed BMI', async () => {
    const { controller, players } = build();
    const player = await addPlayer(players);

    const first = await controller.create(player.id, {
      measuredAt: '2026-10-01',
      heightCm: 165,
      weightKg: 55,
      sittingHeightCm: 84,
    });
    expect(first.measurement.bmi).toBe(20.2);

    await controller.create(player.id, {
      measuredAt: '2026-12-01',
      heightCm: 168,
      weightKg: 57,
    });

    const { measurements } = await controller.list(player.id);
    expect(measurements.map((entry) => entry.measuredAt)).toEqual([
      '2026-12-01',
      '2026-10-01',
    ]);
  });

  it('rejects a duplicate date and invalid values', async () => {
    const { controller, players } = build();
    const player = await addPlayer(players);
    await controller.create(player.id, { measuredAt: '2026-12-01', heightCm: 165 });

    await expect(
      controller.create(player.id, { measuredAt: '2026-12-01', heightCm: 166 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.create(player.id, { measuredAt: 'bad', heightCm: 165 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.create(player.id, { measuredAt: '2026-12-02', heightCm: 500 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.create(player.id, { measuredAt: '2026-12-02' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns 404 for an unknown player', async () => {
    const { controller } = build();
    await expect(controller.list('missing')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('computeBmi', () => {
  it('needs both height and weight', () => {
    expect(computeBmi(170, 60)).toBe(20.8);
    expect(computeBmi(undefined, 60)).toBeUndefined();
    expect(computeBmi(170, undefined)).toBeUndefined();
    expect(computeBmi(0, 60)).toBeUndefined();
  });
});
