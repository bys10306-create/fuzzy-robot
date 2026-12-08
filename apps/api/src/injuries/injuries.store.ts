import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { QueryResultRow } from 'pg';
import { PgDatabase } from '../db/database';

/** مراحل العودة للتدريب (0 = إصابة نشطة … 5 = جاهز). */
export const RTP_STAGES = {
  0: 'إصابة نشطة',
  1: 'علاج وتأهيل',
  2: 'جري خفيف',
  3: 'تدريب فردي',
  4: 'تدريب جماعي',
  5: 'جاهز للمباراة',
} as const;

export interface InjuryRecord {
  id: string;
  academyId: string;
  playerId: string;
  diagnosis: string;
  bodyLocation?: string;
  side?: string;
  mechanism?: string;
  severity?: string;
  onsetDate: string;
  expectedReturnDate?: string;
  returnDate?: string;
  daysLost?: number;
  rtpStage: number;
  isRecurrence: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateInjuryInput {
  academyId: string;
  playerId: string;
  diagnosis: string;
  bodyLocation?: string;
  side?: string;
  mechanism?: string;
  severity?: string;
  onsetDate: string;
  expectedReturnDate?: string;
  isRecurrence?: boolean;
  notes?: string;
}

export interface UpdateInjuryInput {
  rtpStage?: number;
  returnDate?: string;
  severity?: string;
  expectedReturnDate?: string;
  notes?: string;
}

interface InjuryRow extends QueryResultRow {
  id: string;
  academy_id: string;
  player_id: string;
  diagnosis: string;
  body_location: string | null;
  side: string | null;
  mechanism: string | null;
  severity: string | null;
  onset_date: string;
  expected_return_date: string | null;
  return_date: string | null;
  days_lost: number | null;
  rtp_stage: number;
  is_recurrence: boolean;
  notes: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const INJURY_COLUMNS = `
  id, academy_id, player_id, diagnosis, body_location, side, mechanism, severity,
  to_char(onset_date, 'YYYY-MM-DD') AS onset_date,
  to_char(expected_return_date, 'YYYY-MM-DD') AS expected_return_date,
  to_char(return_date, 'YYYY-MM-DD') AS return_date,
  days_lost, rtp_stage, is_recurrence, notes, created_at, updated_at`;

/** عدد الأيام بين تاريخين ISO (إلى الأمام فقط، بحد أدنى صفر). */
export function daysBetween(fromDate: string, toDate: string): number {
  const from = Date.parse(`${fromDate}T00:00:00Z`);
  const to = Date.parse(`${toDate}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return 0;
  return Math.max(0, Math.round((to - from) / 86_400_000));
}

@Injectable()
export class InjuriesStore {
  private readonly injuries = new Map<string, InjuryRecord>();

  constructor(@Inject(PgDatabase) private readonly db: PgDatabase) {}

  async list(playerId: string, academyId?: string): Promise<InjuryRecord[]> {
    if (!this.db.enabled) {
      return [...this.injuries.values()]
        .filter(
          (injury) =>
            injury.playerId === playerId &&
            (!academyId || injury.academyId === academyId),
        )
        .sort((a, b) => b.onsetDate.localeCompare(a.onsetDate));
    }

    const rows = academyId
      ? await this.db.query<InjuryRow>(
          `SELECT ${INJURY_COLUMNS} FROM injury
           WHERE player_id = $1 AND academy_id = $2
           ORDER BY onset_date DESC, created_at DESC`,
          [playerId, academyId],
        )
      : await this.db.query<InjuryRow>(
          `SELECT ${INJURY_COLUMNS} FROM injury
           WHERE player_id = $1 ORDER BY onset_date DESC, created_at DESC`,
          [playerId],
        );
    return rows.map(toInjury);
  }

  async create(input: CreateInjuryInput): Promise<InjuryRecord> {
    if (!this.db.enabled) {
      const now = new Date().toISOString();
      const record: InjuryRecord = {
        id: randomUUID(),
        ...input,
        isRecurrence: input.isRecurrence ?? false,
        rtpStage: 0,
        createdAt: now,
        updatedAt: now,
      };
      this.injuries.set(record.id, record);
      return record;
    }

    try {
      const rows = await this.db.query<InjuryRow>(
        `INSERT INTO injury
           (id, academy_id, player_id, diagnosis, body_location, side, mechanism,
            severity, onset_date, expected_return_date, is_recurrence, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING ${INJURY_COLUMNS}`,
        [
          randomUUID(),
          input.academyId,
          input.playerId,
          input.diagnosis,
          input.bodyLocation ?? null,
          input.side ?? null,
          input.mechanism ?? null,
          input.severity ?? null,
          input.onsetDate,
          input.expectedReturnDate ?? null,
          input.isRecurrence ?? false,
          input.notes ?? null,
        ],
      );
      return toInjury(rows[0]);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === '23503') {
        throw new BadRequestException('اللاعب أو الأكاديمية غير موجودة.');
      }
      if (code === '22P02') {
        throw new BadRequestException('صيغة معرّف غير صالحة (UUID مطلوب).');
      }
      throw error;
    }
  }

  async update(
    id: string,
    academyId: string | undefined,
    patch: UpdateInjuryInput,
  ): Promise<InjuryRecord | undefined> {
    if (!this.db.enabled) {
      const injury = this.injuries.get(id);
      if (!injury || (academyId && injury.academyId !== academyId)) {
        return undefined;
      }
      const rtpStage =
        patch.returnDate !== undefined && patch.rtpStage === undefined
          ? 5
          : (patch.rtpStage ?? injury.rtpStage);
      const updated: InjuryRecord = {
        ...injury,
        ...patch,
        rtpStage,
        daysLost:
          patch.returnDate !== undefined
            ? daysBetween(injury.onsetDate, patch.returnDate)
            : injury.daysLost,
        updatedAt: new Date().toISOString(),
      };
      this.injuries.set(id, updated);
      return updated;
    }

    const current = await this.getById(id);
    if (!current || (academyId && current.academyId !== academyId)) {
      return undefined;
    }

    const sets: string[] = ['updated_at = NOW()'];
    const values: unknown[] = [];
    const set = (column: string, value: unknown, cast = '') => {
      values.push(value);
      sets.push(`${column} = $${values.length}${cast}`);
    };

    if (patch.returnDate !== undefined) {
      set('return_date', patch.returnDate, '::date');
      set('days_lost', daysBetween(current.onsetDate, patch.returnDate));
      set('rtp_stage', patch.rtpStage ?? 5);
    } else if (patch.rtpStage !== undefined) {
      set('rtp_stage', patch.rtpStage);
    }
    if (patch.severity !== undefined) set('severity', patch.severity);
    if (patch.expectedReturnDate !== undefined) {
      set('expected_return_date', patch.expectedReturnDate, '::date');
    }
    if (patch.notes !== undefined) set('notes', patch.notes);
    values.push(id);

    const rows = await this.db.query<InjuryRow>(
      `UPDATE injury SET ${sets.join(', ')}
       WHERE id = $${values.length}
       RETURNING ${INJURY_COLUMNS}`,
      values,
    );
    return rows[0] ? toInjury(rows[0]) : undefined;
  }

  private async getById(id: string): Promise<InjuryRecord | undefined> {
    if (!this.db.enabled) {
      return this.injuries.get(id);
    }
    const rows = await this.db.query<InjuryRow>(
      `SELECT ${INJURY_COLUMNS} FROM injury WHERE id = $1`,
      [id],
    );
    return rows[0] ? toInjury(rows[0]) : undefined;
  }
}

function toInjury(row: InjuryRow): InjuryRecord {
  return {
    id: row.id,
    academyId: row.academy_id,
    playerId: row.player_id,
    diagnosis: row.diagnosis,
    bodyLocation: row.body_location ?? undefined,
    side: row.side ?? undefined,
    mechanism: row.mechanism ?? undefined,
    severity: row.severity ?? undefined,
    onsetDate: row.onset_date,
    expectedReturnDate: row.expected_return_date ?? undefined,
    returnDate: row.return_date ?? undefined,
    daysLost: row.days_lost ?? undefined,
    rtpStage: row.rtp_stage,
    isRecurrence: row.is_recurrence,
    notes: row.notes ?? undefined,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}
