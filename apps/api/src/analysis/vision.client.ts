import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { VisionSessionResult } from '@faa/contracts';

export interface VisionJobStatus {
  jobId: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress: number;
  error?: string | null;
}

export interface StartVisionJobInput {
  jobId: string;
  academyId: string;
  videoPath: string;
  cameraId?: string;
  assignments?: Record<
    string,
    { playerId?: string; jerseyNumber?: number; jerseyConfidence?: number }
  >;
  extractClips?: boolean;
  jerseyOcr?: boolean;
  calibration?: {
    pointsPx: [number, number][];
    pitchLengthM: number;
    pitchWidthM: number;
  };
}

@Injectable()
export class VisionClient {
  private readonly baseUrl = process.env.VISION_URL ?? 'http://localhost:8000';

  async start(input: StartVisionJobInput): Promise<VisionJobStatus> {
    return this.request<VisionJobStatus>('/analyze', {
      method: 'POST',
      body: JSON.stringify({
        jobId: input.jobId,
        academyId: input.academyId,
        videoPath: input.videoPath,
        cameraId: input.cameraId,
        assignments: input.assignments ?? {},
        extractClips: input.extractClips ?? true,
        jerseyOcr: input.jerseyOcr ?? false,
        calibration: input.calibration,
      }),
    });
  }

  async status(jobId: string): Promise<VisionJobStatus> {
    return this.request<VisionJobStatus>(`/jobs/${jobId}`);
  }

  async result(jobId: string): Promise<VisionSessionResult> {
    return this.request<VisionSessionResult>(`/jobs/${jobId}/result`);
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
      });
    } catch (error) {
      throw new ServiceUnavailableException(
        `تعذّر الاتصال بخدمة الرؤية (${this.baseUrl}): ${(error as Error).message}`,
      );
    }

    if (!response.ok) {
      const detail = await response.text();
      throw new ServiceUnavailableException(
        `خدمة الرؤية أعادت ${response.status}: ${detail.slice(0, 300)}`,
      );
    }
    return (await response.json()) as T;
  }
}
