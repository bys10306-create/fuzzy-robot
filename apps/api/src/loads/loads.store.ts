import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { QueryResultRow } from 'pg';
import { PgDatabase } from '../db/database';

export interface LoadRecord {
  id: string;
  academyId: string;
  playerId: string;
  /** تاريخ الجلسة (YYYY-MM-DD). */
  date: string;
  rpe: number;
  durationMin: number;
  /** الحمل = RPE × الدقائق. */
  load: number;
  createdAt: string;
}

export interface CreateLoadInput {
  academyId: string;
  playerId: string;
  date: string;
  rpe: number;
  durationMin: number;
}

interface LoadRow extends QueryResultRow {
  id: string;
  academy_id: string;
  player_id: string;
  load_date: string;
  rpe: number;
  duration_min: number;
  load: string | number;
  created_at: Date | string;
}

const LOAD_COLUMNS = `
  id, academy_id, player_id, to_char(load_date, 'YYYY-MM-DD') AS load_date,
  rpe, duration_min, load, created_at`;

@Injectable()
export class LoadsStore {
  private readonly loads = new Map<string, LoadRecord>();

  constructor(@Inject(PgDatabase) private readonly db: PgDatabase) {}

  async list(playerId: string, academyId?: string): Promise<LoadRecord[]> {
    if (!this.db.enabled) {
      return [...this.loads.values()]
        .filter(
          (entry) =>
            entry.playerId === playerId &&
            (!academyId || entry.academyId === academyId),
        )
        .sort(
          (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
        );
    }

    const rows = academyId
      ? await this.db.query<LoadRow>(
          `SELECT ${LOAD_COLUMNS} FROM player_load
           WHERE player_id = $1 AND academy_id = $2
           ORDER BY load_date DESC, created_at DESC`,
          [playerId, academyId],
        )
      : await this.db.query<LoadRow>(
          `SELECT ${LOAD_COLUMNS} FROM player_load
           WHERE player_id = $1 ORDER BY load_date DESC, created_at DESC`,
          [playerId],
        );
    return rows.map(toLoad);
  }

  async create(input: CreateLoadInput): Promise<LoadRecord> {
    const load = input.rpe * input.durationMin;

    if (!this.db.enabled) {
      const record: LoadRecord = {
        id: randomUUID(),
        ...input,
        load,
        createdAt: new Date().toISOString(),
      };
      this.loads.set(record.id, record);
      return record;
    }

    try {
      const rows = await this.db.query<LoadRow>(
        `INSERT INTO player_load
           (id, academy_id, player_id, load_date, rpe, duration_min, load)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING ${LOAD_COLUMNS}`,
        [
          randomUUID(),
          input.academyId,
          input.playerId,
          input.date,
          input.rpe,
          input.durationMin,
          load,
        ],
      );
      return toLoad(rows[0]);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === '23503') {
        throw new BadRequestException('اللاعب أو الأكاديمية غير موجودة.');
      }
      if (code === '22P02') {
        throw new BadRequestException('صيغة معرّف غير صالحة (UUID مطلوب).');
      }
      if (code === '23514') {
        throw new BadRequestException('قيمة حمل خارج النطاق المسموح (RPE 1–10، دقائق 1–600).');
      }
      throw error;
    }
  }
}

function toLoad(row: LoadRow): LoadRecord {
  return {
    id: row.id,
    academyId: row.academy_id,
    playerId: row.player_id,
    date: row.load_date,
    rpe: row.rpe,
    durationMin: row.duration_min,
    load: Number(row.load),
    createdAt: new Date(row.created_at).toISOString(),
  };
}
