import { NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { PgDatabase } from '../db/database';
import { NotificationsController } from './notifications.controller';
import { NotificationsStore } from './notifications.store';

// اختبارات وحدة: نجبر وضع الذاكرة بغض النظر عن بيئة التشغيل.
delete process.env.DATABASE_URL;

describe('NotificationsController', () => {
  it('lists newest first, filters unread, and marks read', async () => {
    const store = new NotificationsStore(new PgDatabase());
    const controller = new NotificationsController(store);
    const first = await store.create({
      academyId: 'acad-1',
      kind: 'injury_created',
      title: 'أ',
    });
    const second = await store.create({
      academyId: 'acad-1',
      kind: 'analysis_done',
      title: 'ب',
    });
    await store.create({ academyId: 'acad-2', kind: 'injury_created', title: 'ج' });

    let listed = await controller.list('acad-1');
    expect(listed.notifications.map((n) => n.id)).toEqual([second.id, first.id]);
    expect(listed.unreadCount).toBe(2);

    await controller.markRead(first.id, { academyId: 'acad-1' });
    listed = await controller.list('acad-1');
    expect(listed.unreadCount).toBe(1);

    const unread = await controller.list('acad-1', 'true');
    expect(unread.notifications.map((n) => n.id)).toEqual([second.id]);

    expect((await controller.markAllRead({ academyId: 'acad-1' })).updated).toBe(1);
    expect((await controller.list('acad-1')).unreadCount).toBe(0);
  });

  it('returns 404 for an unknown notification', async () => {
    const controller = new NotificationsController(
      new NotificationsStore(new PgDatabase()),
    );
    await expect(controller.markRead('missing', {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('does not mark a notification from another academy', async () => {
    const store = new NotificationsStore(new PgDatabase());
    const controller = new NotificationsController(store);
    const created = await store.create({
      academyId: 'acad-1',
      kind: 'injury_created',
      title: 'أ',
    });

    await expect(
      controller.markRead(created.id, { academyId: 'acad-2' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
