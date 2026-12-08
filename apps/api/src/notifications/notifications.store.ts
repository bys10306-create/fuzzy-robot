import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { QueryResultRow } from 'pg';
import { PgDatabase } from '../db/database';

export type NotificationKind =
  | 'injury_created'
  | 'injury_returned'
  | 'analysis_done'
  | 'player_created';

export interface NotificationRecord {
  id: string;
  academyId: string;
  playerId?: string;
  kind: NotificationKind;
  title: string;
  body?: string;
  /** رابط نسبي للانتقال من الإشعار (مثل /players/uuid). */
  link?: string;
  readAt?: string;
  createdAt: string;
}

export interface CreateNotificationInput {
  academyId: string;
  playerId?: string;
  kind: NotificationKind;
  title: string;
  body?: string;
  link?: string;
}

interface NotificationRow extends QueryResultRow {
  id: string;
  academy_id: string;
  player_id: string | null;
  kind: NotificationKind;
  title: string;
  body: string | null;
  link: string | null;
  read_at: Date | string | null;
  created_at: Date | string;
}

const COLUMNS = `
  id, academy_id, player_id, kind, title, body, link, read_at, created_at`;

@Injectable()
export class NotificationsStore {
  private readonly notifications = new Map<string, NotificationRecord>();

  constructor(@Inject(PgDatabase) private readonly db: PgDatabase) {}

  async create(input: CreateNotificationInput): Promise<NotificationRecord> {
    if (!this.db.enabled) {
      const record: NotificationRecord = {
        id: randomUUID(),
        ...input,
        createdAt: new Date().toISOString(),
      };
      this.notifications.set(record.id, record);
      return record;
    }

    const rows = await this.db.query<NotificationRow>(
      `INSERT INTO notification (id, academy_id, player_id, kind, title, body, link)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${COLUMNS}`,
      [
        randomUUID(),
        input.academyId,
        input.playerId ?? null,
        input.kind,
        input.title,
        input.body ?? null,
        input.link ?? null,
      ],
    );
    return toNotification(rows[0]);
  }

  async list(
    academyId?: string,
    options: { unreadOnly?: boolean } = {},
  ): Promise<NotificationRecord[]> {
    if (!this.db.enabled) {
      return [...this.notifications.values()]
        .reverse() // الأحدث إدخالًا أولًا عند تساوي الطابع الزمني
        .filter(
          (notification) =>
            (!academyId || notification.academyId === academyId) &&
            (!options.unreadOnly || !notification.readAt),
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    const conditions: string[] = [];
    const values: unknown[] = [];
    if (academyId) {
      values.push(academyId);
      conditions.push(`academy_id = $${values.length}`);
    }
    if (options.unreadOnly) {
      conditions.push('read_at IS NULL');
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = await this.db.query<NotificationRow>(
      `SELECT ${COLUMNS} FROM notification ${where} ORDER BY created_at DESC`,
      values,
    );
    return rows.map(toNotification);
  }

  async unreadCount(academyId?: string): Promise<number> {
    if (!this.db.enabled) {
      return (await this.list(academyId, { unreadOnly: true })).length;
    }
    const rows = academyId
      ? await this.db.query<{ count: string }>(
          'SELECT COUNT(*)::text AS count FROM notification WHERE academy_id = $1 AND read_at IS NULL',
          [academyId],
        )
      : await this.db.query<{ count: string }>(
          'SELECT COUNT(*)::text AS count FROM notification WHERE read_at IS NULL',
        );
    return Number(rows[0]?.count ?? 0);
  }

  async markRead(id: string, academyId?: string): Promise<NotificationRecord | undefined> {
    if (!this.db.enabled) {
      const notification = this.notifications.get(id);
      if (!notification || (academyId && notification.academyId !== academyId)) {
        return undefined;
      }
      const updated = { ...notification, readAt: new Date().toISOString() };
      this.notifications.set(id, updated);
      return updated;
    }

    const rows = academyId
      ? await this.db.query<NotificationRow>(
          `UPDATE notification SET read_at = COALESCE(read_at, NOW())
           WHERE id = $1 AND academy_id = $2 RETURNING ${COLUMNS}`,
          [id, academyId],
        )
      : await this.db.query<NotificationRow>(
          `UPDATE notification SET read_at = COALESCE(read_at, NOW())
           WHERE id = $1 RETURNING ${COLUMNS}`,
          [id],
        );
    return rows[0] ? toNotification(rows[0]) : undefined;
  }

  async markAllRead(academyId?: string): Promise<number> {
    if (!this.db.enabled) {
      let updated = 0;
      for (const [id, notification] of this.notifications) {
        if ((!academyId || notification.academyId === academyId) && !notification.readAt) {
          this.notifications.set(id, { ...notification, readAt: new Date().toISOString() });
          updated += 1;
        }
      }
      return updated;
    }

    const rows = academyId
      ? await this.db.query<{ id: string }>(
          'UPDATE notification SET read_at = NOW() WHERE academy_id = $1 AND read_at IS NULL RETURNING id',
          [academyId],
        )
      : await this.db.query<{ id: string }>(
          'UPDATE notification SET read_at = NOW() WHERE read_at IS NULL RETURNING id',
        );
    return rows.length;
  }
}

function toNotification(row: NotificationRow): NotificationRecord {
  return {
    id: row.id,
    academyId: row.academy_id,
    playerId: row.player_id ?? undefined,
    kind: row.kind,
    title: row.title,
    body: row.body ?? undefined,
    link: row.link ?? undefined,
    readAt: row.read_at ? new Date(row.read_at).toISOString() : undefined,
    createdAt: new Date(row.created_at).toISOString(),
  };
}
