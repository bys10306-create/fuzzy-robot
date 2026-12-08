import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { QueryResultRow } from 'pg';
import { PgDatabase } from '../db/database';

/** قياس نمو واحد (يُستخدم لحساب النضج البيولوجي PHV). */
export interface MeasurementRecord {
  id: string;
  playerId: string;
  measuredAt: string;
  heightCm?: number;
  weightKg?: number;
  sittingHeightCm?: number;
  armSpanCm?: number;
  bmi?: number;
  notes?: string;
}

export interface CreateMeasurementInput {
  playerId: string;
  measuredAt: string;
  heightCm?: number;
  weightKg?: number;
  sittingHeightCm?: number;
  armSpanCm?: number;
  notes?: string;
}

interface MeasurementRow extends QueryResultRow {
  id: string;
  player_id: string;
  measured_at: string;
  height_cm: string | number | null;
  weight_kg: string | number | null;
  sitting_height_cm: string | number | null;
  arm_span_cm: string | number | null;
  bmi: string | number | null;
  notes: string | null;
}

const MEASUREMENT_COLUMNS = `
  id, player_id, to_char(measured_at, 'YYYY-MM-DD') AS measured_at,
  height_cm, weight_kg, sitting_height_cm, arm_span_cm, bmi, notes`;

/** BMI = الوزن / (الطول بالمتر)²، بمنزلة عشرية واحدة. */
export function computeBmi(
  heightCm?: number,
  weightKg?: number,
): number | undefined {
  if (!heightCm || !weightKg || heightCm <= 0) return undefined;
  const meters = heightCm / 100;
  return Number((weightKg / (meters * meters)).toFixed(1));
}

@Injectable()
export class MeasurementsStore {
  private readonly measurements = new Map<string, MeasurementRecord>();

  constructor(@Inject(PgDatabase) private readonly db: PgDatabase) {}

  async list(playerId: string): Promise<MeasurementRecord[]> {
    if (!this.db.enabled) {
      return [...this.measurements.values()]
        .filter((measurement) => measurement.playerId === playerId)
        .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt));
    }

    const rows = await this.db.query<MeasurementRow>(
      `SELECT ${MEASUREMENT_COLUMNS} FROM player_measurement
       WHERE player_id = $1 ORDER BY measured_at DESC`,
      [playerId],
    );
    return rows.map(toMeasurement);
  }

  async create(input: CreateMeasurementInput): Promise<MeasurementRecord> {
    const bmi = computeBmi(input.heightCm, input.weightKg);

    if (!this.db.enabled) {
      const duplicate = [...this.measurements.values()].some(
        (measurement) =>
          measurement.playerId === input.playerId &&
          measurement.measuredAt === input.measuredAt,
      );
      if (duplicate) {
        throw new BadRequestException('يوجد قياس مسجّل بنفس التاريخ لهذا اللاعب.');
      }
      const record: MeasurementRecord = { id: randomUUID(), ...input, bmi };
      this.measurements.set(record.id, record);
      return record;
    }

    try {
      const rows = await this.db.query<MeasurementRow>(
        `INSERT INTO player_measurement
           (id, player_id, measured_at, height_cm, weight_kg, sitting_height_cm,
            arm_span_cm, bmi, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING ${MEASUREMENT_COLUMNS}`,
        [
          randomUUID(),
          input.playerId,
          input.measuredAt,
          input.heightCm ?? null,
          input.weightKg ?? null,
          input.sittingHeightCm ?? null,
          input.armSpanCm ?? null,
          bmi ?? null,
          input.notes ?? null,
        ],
      );
      return toMeasurement(rows[0]);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === '23505') {
        throw new BadRequestException('يوجد قياس مسجّل بنفس التاريخ لهذا اللاعب.');
      }
      if (code === '23503') {
        throw new BadRequestException('اللاعب غير موجود.');
      }
      if (code === '22P02') {
        throw new BadRequestException('صيغة معرّف غير صالحة (UUID مطلوب).');
      }
      throw error;
    }
  }
}

function toMeasurement(row: MeasurementRow): MeasurementRecord {
  return {
    id: row.id,
    playerId: row.player_id,
    measuredAt: row.measured_at,
    heightCm: row.height_cm === null ? undefined : Number(row.height_cm),
    weightKg: row.weight_kg === null ? undefined : Number(row.weight_kg),
    sittingHeightCm:
      row.sitting_height_cm === null ? undefined : Number(row.sitting_height_cm),
    armSpanCm: row.arm_span_cm === null ? undefined : Number(row.arm_span_cm),
    bmi: row.bmi === null ? undefined : Number(row.bmi),
    notes: row.notes ?? undefined,
  };
}
