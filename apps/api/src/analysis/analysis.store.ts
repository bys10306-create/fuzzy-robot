import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { VisionSessionResult } from '@faa/contracts';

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

@Injectable()
export class AnalysisStore {
  private readonly jobs = new Map<string, AnalysisJobRecord>();

  create(input: {
    id?: string;
    academyId: string;
    videoPath: string;
    cameraId?: string;
  }): AnalysisJobRecord {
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

  get(id: string): AnalysisJobRecord | undefined {
    return this.jobs.get(id);
  }

  list(academyId?: string): AnalysisJobRecord[] {
    const all = [...this.jobs.values()].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    return academyId ? all.filter((j) => j.academyId === academyId) : all;
  }

  update(id: string, patch: Partial<AnalysisJobRecord>): AnalysisJobRecord | undefined {
    const job = this.jobs.get(id);
    if (!job) return undefined;
    Object.assign(job, patch, { updatedAt: new Date().toISOString() });
    return job;
  }
}
