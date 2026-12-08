import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { QueryResultRow } from 'pg';
import { PgDatabase } from '../db/database';

export interface PlayerRecord {
  id: string;
  academyId: string;
  firstName: string;
  lastName: string;
  /** تاريخ الميلاد ISO (YYYY-MM-DD) — مطلوب في مخطط قاعدة البيانات. */
  dob: string;
  jerseyNumber: number;
  team?: string;
  position?: string;
  createdAt: string;
}

export interface CreatePlayerInput {
  academyId: string;
  firstName: string;
  lastName: string;
  dob: string;
  jerseyNumber: number;
  team?: string;
  position?: string;
}

interface PlayerRow extends QueryResultRow {
  id: string;
  academy_id: string;
  first_name: string;
  last_name: string;
  dob: string;
  jersey_number: number | null;
  position_primary: string | null;
  meta_jsonb: Record<string, unknown> | null;
  created_at: Date | string;
}

const PLAYER_COLUMNS = `
  id, academy_id, first_name, last_name,
  to_char(dob, 'YYYY-MM-DD') AS dob,
  jersey_number, position_primary, meta_jsonb, created_at`;

@Injectable()
export class PlayersStore {
  private readonly players = new Map<string, PlayerRecord>();

  constructor(@Inject(PgDatabase) private readonly db: PgDatabase) {}

  async list(academyId?: string): Promise<PlayerRecord[]> {
    if (!this.db.enabled) {
      const all = [...this.players.values()].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
      return academyId ? all.filter((p) => p.academyId === academyId) : all;
    }

    const rows = academyId
      ? await this.db.query<PlayerRow>(
          `SELECT ${PLAYER_COLUMNS} FROM player WHERE academy_id = $1 ORDER BY created_at DESC`,
          [academyId],
        )
      : await this.db.query<PlayerRow>(
          `SELECT ${PLAYER_COLUMNS} FROM player ORDER BY created_at DESC`,
        );
    return rows.map(toPlayer);
  }

  async get(id: string): Promise<PlayerRecord> {
    if (!this.db.enabled) {
      const player = this.players.get(id);
      if (!player) {
        throw new NotFoundException(`اللاعب غير موجود: ${id}`);
      }
      return player;
    }

    const rows = await this.db.query<PlayerRow>(
      `SELECT ${PLAYER_COLUMNS} FROM player WHERE id = $1`,
      [id],
    );
    if (!rows[0]) {
      throw new NotFoundException(`اللاعب غير موجود: ${id}`);
    }
    return toPlayer(rows[0]);
  }

  async findByJersey(
    academyId: string,
    jerseyNumber: number,
  ): Promise<PlayerRecord | undefined> {
    if (!this.db.enabled) {
      const all = await this.list(academyId);
      return all.find((p) => p.jerseyNumber === jerseyNumber);
    }

    const rows = await this.db.query<PlayerRow>(
      `SELECT ${PLAYER_COLUMNS} FROM player
       WHERE academy_id = $1 AND jersey_number = $2
       ORDER BY created_at DESC LIMIT 1`,
      [academyId, jerseyNumber],
    );
    return rows[0] ? toPlayer(rows[0]) : undefined;
  }

  async create(input: CreatePlayerInput): Promise<PlayerRecord> {
    if (!this.db.enabled) {
      const player: PlayerRecord = {
        id: randomUUID(),
        ...input,
        createdAt: new Date().toISOString(),
      };
      this.players.set(player.id, player);
      return player;
    }

    const id = randomUUID();
    try {
      const rows = await this.db.query<PlayerRow>(
        `INSERT INTO player
           (id, academy_id, first_name, last_name, dob, jersey_number, position_primary, meta_jsonb)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING ${PLAYER_COLUMNS}`,
        [
          id,
          input.academyId,
          input.firstName,
          input.lastName,
          input.dob,
          input.jerseyNumber,
          input.position ?? null,
          JSON.stringify(input.team ? { team: input.team } : {}),
        ],
      );
      return toPlayer(rows[0]);
    } catch (error) {
      throw translateDbError(error);
    }
  }
}

function toPlayer(row: PlayerRow): PlayerRecord {
  const team = row.meta_jsonb?.team;
  return {
    id: row.id,
    academyId: row.academy_id,
    firstName: row.first_name,
    lastName: row.last_name,
    dob: row.dob,
    jerseyNumber: row.jersey_number ?? 0,
    team: typeof team === 'string' ? team : undefined,
    position: row.position_primary ?? undefined,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/** أخطاء Postgres الشائعة → استجابة API مفهومة بدل 500. */
export function translateDbError(error: unknown): unknown {
  const code = (error as { code?: string } | null)?.code;
  if (code === '23503') {
    return new BadRequestException(
      'المعرّف المرجعي غير موجود (تحقق من معرّف الأكاديمية UUID).',
    );
  }
  if (code === '22P02') {
    return new BadRequestException('صيغة أحد المعرّفات غير صالحة (UUID مطلوب).');
  }
  return error;
}
