import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { PgDatabase } from '../db/database';
import { PlayersStore } from '../players/players.store';
import { LoadsController } from './loads.controller';
import { LoadsStore } from './loads.store';

// اختبارات وحدة: نجبر وضع الذاكرة بغض النظر عن بيئة التشغيل.
delete process.env.DATABASE_URL;

function build() {
  const players = new PlayersStore(new PgDatabase());
  const loads = new LoadsStore(new PgDatabase());
  return { controller: new LoadsController(loads, players), players };
}

async function addPlayer(players: PlayersStore) {
  return players.create({
    academyId: 'acad-1',
    firstName: 'سالم',
    lastName: 'العتيبي',
    dob: '2010-01-01',
    jerseyNumber: 7,
  });
}

describe('LoadsController', () => {
  it('creates a load as RPE × minutes and lists newest first', async () => {
    const { controller, players } = build();
    const player = await addPlayer(players);

    const first = await controller.create(player.id, {
      date: '2026-12-01',
      rpe: 5,
      durationMin: 60,
    });
    expect(first.load).toMatchObject({
      playerId: player.id,
      academyId: 'acad-1',
      load: 300,
    });

    await controller.create(player.id, {
      date: '2026-12-03',
      rpe: 8,
      durationMin: 45,
    });

    const { loads } = await controller.list(player.id, 'acad-1');
    expect(loads.map((entry) => entry.date)).toEqual([
      '2026-12-03',
      '2026-12-01',
    ]);
    expect(loads[0].load).toBe(360);
  });

  it('validates input ranges and academy match', async () => {
    const { controller, players } = build();
    const player = await addPlayer(players);

    await expect(
      controller.create(player.id, { date: '2026-12-01', rpe: 11, durationMin: 60 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.create(player.id, { date: 'bad-date', rpe: 5, durationMin: 60 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.create(player.id, { date: '2026-12-01', rpe: 5, durationMin: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.create(player.id, {
        academyId: 'acad-2',
        date: '2026-12-01',
        rpe: 5,
        durationMin: 60,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns 404 for an unknown player', async () => {
    const { controller } = build();

    await expect(controller.list('missing', 'acad-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
