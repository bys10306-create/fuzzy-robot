import type { VisionSessionResult } from '@faa/contracts';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';
export const VISION_URL = process.env.NEXT_PUBLIC_VISION_URL ?? 'http://localhost:8000';

export interface Player {
  id: string;
  academyId: string;
  firstName: string;
  lastName: string;
  jerseyNumber: number;
  team?: string;
  position?: string;
  createdAt: string;
}

export interface AnalysisJob {
  id: string;
  academyId: string;
  videoPath: string;
  cameraId?: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress: number;
  error?: string;
  playerCount: number;
  clipCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlayerSession {
  jobId: string;
  createdAt: string;
  videoPath: string;
  players: VisionSessionResult['players'];
  clips: VisionSessionResult['clips'];
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
    cache: 'no-store',
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

/** يحوّل مفتاح اللقطة المحلي إلى رابط قابل للمشاهدة عبر خدمة الرؤية. */
export function clipUrl(key: string): string {
  const normalized = key.replace(/\\/g, '/');
  const parts = normalized.split('/');
  const filename = parts.pop() ?? '';
  const jobId = parts.pop() ?? '';
  return `${VISION_URL}/clips/${encodeURIComponent(jobId)}/${encodeURIComponent(filename)}`;
}

export function thumbnailUrl(key: string | null | undefined): string | null {
  return key ? clipUrl(key) : null;
}
