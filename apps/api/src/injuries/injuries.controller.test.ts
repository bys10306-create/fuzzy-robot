import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { PgDatabase } from '../db/database';
import { NotificationsStore } from '../notifications/notifications.store';
import { PlayersStore } from '../players/players.store';
import { InjuriesController } from './injuries.controller';
import { InjuriesStore, daysBetween } from './injuries.store';

// اختبارات وحدة: نجبر وضع الذاكرة بغض النظر عن بيئة التشغيل.
delete process.env.DATABASE_URL;

function build() {
  const players = new PlayersStore(new PgDatabase());
  const injuries = new InjuriesStore(new PgDatabase());
  const notifications = new NotificationsStore(new PgDatabase());
  return {
    controller: new InjuriesController(injuries, players, notifications),
    players,
    notifications,
  };
}

async function addPlayer(players: PlayersStore) {
  return players.create({
    academyId: 'acad-1',
    firstName: 'فهد',
    lastName: 'القحطاني',
    dob: '2010-01-01',
    jerseyNumber: 10,
  });
}

describe('InjuriesController', () => {
  it('creates an injury and advances RTP until return', async () => {
    const { controller, players } = build();
    const player = await addPlayer(players);

    const created = await controller.create(player.id, {
      diagnosis: 'شد عضلي',
      onsetDate: '2026-11-20',
      severity: 'moderate',
      expectedReturnDate: '2026-12-05',
      side: 'right',
      mechanism: 'non_contact',
      isRecurrence: true,
      notes: 'إصابة سابقة في نفس العضلة',
    });
    expect(created.injury.rtpStage).toBe(0);
    expect(created.injury.expectedReturnDate).toBe('2026-12-05');
    expect(created.injury).toMatchObject({
      side: 'right',
      mechanism: 'non_contact',
      isRecurrence: true,
      notes: 'إصابة سابقة في نفس العضلة',
    });

    const rehab = await controller.update(player.id, created.injury.id, {
      rtpStage: 3,
    });
    expect(rehab.injury.rtpStage).toBe(3);

    const returned = await controller.update(player.id, created.injury.id, {
      rtpStage: 5,
      returnDate: '2026-12-04',
    });
    expect(returned.injury.daysLost).toBe(14);

    const { injuries } = await controller.list(player.id, 'acad-1');
    expect(injuries[0].returnDate).toBe('2026-12-04');
  });

  it('validates input', async () => {
    const { controller, players } = build();
    const player = await addPlayer(players);

    await expect(
      controller.create(player.id, { diagnosis: '  ', onsetDate: '2026-11-20' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.create(player.id, { diagnosis: 'x', onsetDate: 'bad' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.create(player.id, {
        diagnosis: 'x',
        onsetDate: '2026-11-20',
        severity: 'unknown',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.create(player.id, {
        academyId: 'acad-2',
        diagnosis: 'x',
        onsetDate: '2026-11-20',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const created = await controller.create(player.id, {
      diagnosis: 'x',
      onsetDate: '2026-11-20',
    });
    await expect(
      controller.update(player.id, created.injury.id, { rtpStage: 9 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.create(player.id, {
        diagnosis: 'x',
        onsetDate: '2026-11-20',
        side: 'middle',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.create(player.id, {
        diagnosis: 'x',
        onsetDate: '2026-11-20',
        mechanism: 'magic',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('marks the injury ready automatically when a return date is recorded', async () => {
    const { controller, players } = build();
    const player = await addPlayer(players);
    const created = await controller.create(player.id, {
      diagnosis: 'x',
      onsetDate: '2026-11-20',
    });

    const returned = await controller.update(player.id, created.injury.id, {
      returnDate: '2026-11-30',
    });

    expect(returned.injury.rtpStage).toBe(5);
    expect(returned.injury.daysLost).toBe(10);
  });

  it('returns 404 for an unknown injury', async () => {
    const { controller, players } = build();
    const player = await addPlayer(players);

    await expect(
      controller.update(player.id, 'missing-id', { rtpStage: 1 }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('creates in-app notifications for new injuries and returns', async () => {
    const { controller, players, notifications } = build();
    const player = await addPlayer(players);

    const created = await controller.create(player.id, {
      diagnosis: 'شد عضلي',
      onsetDate: '2026-11-20',
    });
    let list = await notifications.list('acad-1');
    expect(list[0]).toMatchObject({
      kind: 'injury_created',
      playerId: player.id,
      link: `/players/${player.id}`,
    });

    await controller.update(player.id, created.injury.id, {
      returnDate: '2026-11-30',
    });
    list = await notifications.list('acad-1');
    expect(list[0].kind).toBe('injury_returned');
  });

  it('does not update an injury from another academy', async () => {
    const { controller, players } = build();
    const player = await addPlayer(players);
    const created = await controller.create(player.id, {
      diagnosis: 'x',
      onsetDate: '2026-11-20',
    });

    const store = new InjuriesStore(new PgDatabase());
    expect(await store.update(created.injury.id, 'acad-2', { rtpStage: 2 })).toBeUndefined();
  });
});

describe('daysBetween', () => {
  it('counts whole days and clamps invalid or negative ranges', () => {
    expect(daysBetween('2026-11-20', '2026-12-04')).toBe(14);
    expect(daysBetween('2026-12-04', '2026-11-20')).toBe(0);
    expect(daysBetween('bad', '2026-12-04')).toBe(0);
  });
});
