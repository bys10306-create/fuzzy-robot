import type { VisionSessionResult } from '@faa/contracts';
import { isTokenExpired, loadTokens } from './auth';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';
export const VISION_URL = process.env.NEXT_PUBLIC_VISION_URL ?? 'http://localhost:8000';

/**
 * الأكاديمية الافتراضية في التطوير. تطابق `DEFAULT_ACADEMY_ID` التي يزرعها
 * API عند تشغيله على Postgres (وإلا يمكن تمرير معرّف موجود عبر البيئة).
 */
export const DEFAULT_ACADEMY_ID =
  process.env.NEXT_PUBLIC_ACADEMY_ID ?? '00000000-0000-0000-0000-000000000001';

export interface Player {
  id: string;
  academyId: string;
  firstName: string;
  lastName: string;
  dob: string;
  jerseyNumber: number;
  team?: string;
  position?: string;
  createdAt: string;
}

export interface UploadedVideo {
  key: string;
  videoPath: string;
  originalName: string;
  sizeBytes: number;
}

export interface LoadRecord {
  id: string;
  academyId: string;
  playerId: string;
  date: string;
  rpe: number;
  durationMin: number;
  load: number;
  createdAt: string;
}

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

export interface NotificationRecord {
  id: string;
  academyId: string;
  playerId?: string;
  kind: string;
  title: string;
  body?: string;
  link?: string;
  readAt?: string;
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

export interface PlayerSummary {
  playerId: string;
  sessionCount: number;
  totals: {
    distanceM: number;
    sprints: number;
    passes: number;
    passesReceived: number;
    shots: number;
    dribbles: number;
    recoveries: number;
    challengesWon: number;
    headers: number;
    jumps: number;
    kicks: number;
  } | null;
  averages: {
    avgSpeedMps: number;
    possessionPct: number;
  } | null;
  peaks: {
    maxSpeedMps: number;
    maxShotSpeedMps: number;
  } | null;
  lastSessionAt: string | null;
  trend: {
    maxSpeedDelta: number;
    distanceDelta: number;
    sessionsCompared: number;
  } | null;
}

/** ترويسة Bearer من جلسة Keycloak المخزّنة (فارغة في وضع التطوير). */
export function authHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const tokens = loadTokens(window.sessionStorage);
  return tokens && !isTokenExpired(tokens)
    ? { authorization: `Bearer ${tokens.accessToken}` }
    : {};
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...authHeaders(),
      ...(init?.headers ?? {}),
    },
    cache: 'no-store',
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

/**
 * يرفع ملف فيديو إلى API (multipart/form-data) ويعيد مساره المخزَّن الذي
 * تمرَّر إلى خدمة الرؤية عند إنشاء مهمة التحليل.
 */
export async function uploadVideo(file: File): Promise<{ video: UploadedVideo }> {
  const form = new FormData();
  form.append('file', file);

  const response = await fetch(`${API_URL}/videos`, {
    method: 'POST',
    headers: authHeaders(),
    body: form,
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `HTTP ${response.status}`);
  }
  return (await response.json()) as { video: UploadedVideo };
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
