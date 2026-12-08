import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { QueryResultRow } from 'pg';
import type { VisionSessionResult } from '@faa/contracts';
import { PgDatabase } from '../db/database';

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface AnalysisJobRecord {
  id: string;
  academyId: string;
  videoPath: string;
  cameraId?: string;
  status: JobStatus;
  progress: number;
  error?: string;
  result?: VisionSessionResult;
  createdAt: string;
  updatedAt: string;
}

interface AnalysisJobRow extends QueryResultRow {
  id: string;
  academy_id: string;
  camera_id: string | null;
  video_key: string;
  status: JobStatus;
  progress: number;
  error: string | null;
  result_jsonb: VisionSessionResult | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const JOB_COLUMNS = `
  id, academy_id, camera_id, video_key, status, progress, error,
  result_jsonb, created_at, updated_at`;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class AnalysisStore {
  private readonly jobs = new Map<string, AnalysisJobRecord>();

  constructor(@Inject(PgDatabase) private readonly db: PgDatabase) {}

  async create(input: {
    id?: string;
    academyId: string;
    videoPath: string;
    cameraId?: string;
  }): Promise<AnalysisJobRecord> {
    if (!this.db.enabled) {
      const now = new Date().toISOString();
      const job: AnalysisJobRecord = {
        id: input.id ?? randomUUID(),
        academyId: input.academyId,
        videoPath: input.videoPath,
        cameraId: input.cameraId,
        status: 'queued',
        progress: 0,
        createdAt: now,
        updatedAt: now,
      };
      this.jobs.set(job.id, job);
      return job;
    }

    try {
      const rows = await this.db.query<AnalysisJobRow>(
        `INSERT INTO analysis_job (id, academy_id, camera_id, video_key, status, progress)
         VALUES ($1, $2, $3, $4, 'queued', 0)
         RETURNING ${JOB_COLUMNS}`,
        [
          input.id ?? randomUUID(),
          input.academyId,
          asUuidOrNull(input.cameraId),
          input.videoPath,
        ],
      );
      return toJob(rows[0]);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === '23503') {
        throw new BadRequestException(
          'الأكاديمية غير موجودة (تحقق من معرّف الأكاديمية UUID).',
        );
      }
      if (code === '22P02') {
        throw new BadRequestException('صيغة أحد المعرّفات غير صالحة (UUID مطلوب).');
      }
      throw error;
    }
  }

  async get(id: string): Promise<AnalysisJobRecord | undefined> {
    if (!this.db.enabled) {
      return this.jobs.get(id);
    }
    const rows = await this.db.query<AnalysisJobRow>(
      `SELECT ${JOB_COLUMNS} FROM analysis_job WHERE id = $1`,
      [id],
    );
    return rows[0] ? toJob(rows[0]) : undefined;
  }

  async list(academyId?: string): Promise<AnalysisJobRecord[]> {
    if (!this.db.enabled) {
      const all = [...this.jobs.values()].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
      return academyId ? all.filter((j) => j.academyId === academyId) : all;
    }

    const rows = academyId
      ? await this.db.query<AnalysisJobRow>(
          `SELECT ${JOB_COLUMNS} FROM analysis_job
           WHERE academy_id = $1 ORDER BY created_at DESC`,
          [academyId],
        )
      : await this.db.query<AnalysisJobRow>(
          `SELECT ${JOB_COLUMNS} FROM analysis_job ORDER BY created_at DESC`,
        );
    return rows.map(toJob);
  }

  async update(
    id: string,
    patch: Partial<AnalysisJobRecord>,
  ): Promise<AnalysisJobRecord | undefined> {
    if (!this.db.enabled) {
      const job = this.jobs.get(id);
      if (!job) return undefined;
      Object.assign(job, patch, { updatedAt: new Date().toISOString() });
      return job;
    }

    const sets: string[] = [];
    const values: unknown[] = [];
    const set = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };

    if (patch.status !== undefined) {
      set('status', patch.status);
      if (patch.status === 'running') {
        sets.push('started_at = COALESCE(started_at, NOW())');
      }
      if (['done', 'failed', 'cancelled'].includes(patch.status)) {
        sets.push('finished_at = COALESCE(finished_at, NOW())');
      }
    }
    if (patch.progress !== undefined) set('progress', patch.progress);
    if (patch.error !== undefined) set('error', patch.error);
    if (patch.result !== undefined) {
      set('result_jsonb', JSON.stringify(patch.result));
    }
    sets.push('updated_at = NOW()');
    values.push(id);

    const rows = await this.db.query<AnalysisJobRow>(
      `UPDATE analysis_job SET ${sets.join(', ')}
       WHERE id = $${values.length}
       RETURNING ${JOB_COLUMNS}`,
      values,
    );
    return rows[0] ? toJob(rows[0]) : undefined;
  }
}

function toJob(row: AnalysisJobRow): AnalysisJobRecord {
  return {
    id: row.id,
    academyId: row.academy_id,
    videoPath: row.video_key,
    cameraId: row.camera_id ?? undefined,
    status: row.status,
    progress: row.progress,
    error: row.error ?? undefined,
    result: row.result_jsonb ?? undefined,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function asUuidOrNull(value: string | undefined): string | null {
  return value && UUID_PATTERN.test(value) ? value : null;
}
