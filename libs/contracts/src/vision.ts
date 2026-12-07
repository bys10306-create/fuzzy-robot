/**
 * عقد نتيجة تحليل الفيديو — مطابق لـ `services/vision/src/contracts/session_result.py`.
 *
 * لا تعدّل هذا الملف دون تحديث نموذج Pydantic واختبار العقد في Python.
 * الأسماء camelCase لأنها الشكل الذي يُرسل فعليًا عبر JSON.
 */

export const VISION_SCHEMA_VERSION = '1.0' as const;

export type VisionSourceKind = 'upload' | 'local' | 'live';

export interface VisionSourceInfo {
  kind: VisionSourceKind;
  url?: string | null;
  filename?: string | null;
  durationSec: number;
  fps?: number | null;
}

export interface VisionPlayerMetrics {
  avgSpeedMps: number;
  maxSpeedMps: number;
  totalDistanceM: number;
  sprintCount: number;
  possessionPct: number;
  passes: number;
  passesReceived: number;
  dribbles: number;
  challengesWon: number;
  recoveries: number;
  jumps: number;
  headers: number;
  shots: number;
  maxShotSpeedMps: number;
  kickEvents: number;
}

export type VisionAlertSeverity = 'info' | 'warning' | 'critical';

export interface VisionPlayerAlert {
  type: string;
  severity: VisionAlertSeverity;
  timestamp: number;
  message: string;
  disclaimer?: string | null;
}

export interface VisionPlayerResult {
  trackId: number;
  team?: string | null;
  jerseyNumber?: number | null;
  jerseyConfidence?: number | null;
  playerId?: string | null;
  metrics: VisionPlayerMetrics;
  alerts: VisionPlayerAlert[];
}

export interface VisionEvent {
  trackId?: number | null;
  type: string;
  timestamp: number;
  x?: number | null;
  y?: number | null;
  outcome?: string | null;
  confidence: number;
  clipKey?: string | null;
}

export interface VisionClip {
  key: string;
  playerId?: string | null;
  trackId?: number | null;
  eventType?: string | null;
  startSec: number;
  endSec: number;
  durationSec: number;
  thumbnailKey?: string | null;
  confidence: number;
}

export interface VisionCalibration {
  pixelsPerMeter?: number | null;
  method: string;
}

export interface VisionSessionResult {
  schemaVersion: typeof VISION_SCHEMA_VERSION;
  jobId: string;
  academyId: string;
  cameraId?: string | null;
  source: VisionSourceInfo;
  startedAt: string;
  endedAt: string;
  players: VisionPlayerResult[];
  events: VisionEvent[];
  clips: VisionClip[];
  calibration: VisionCalibration;
  warnings: string[];
  modelVersions: Record<string, string>;
}
