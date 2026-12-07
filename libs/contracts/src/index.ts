// Football Academy Analyzer - Shared Domain Types
// Consumed by apps/api, apps/web, and analytics workers

// =====================================================================
// Core Entities
// =====================================================================

export type PositionCode =
  | 'GK' | 'CB' | 'LB' | 'RB'
  | 'DM' | 'CM' | 'AM'
  | 'LW' | 'RW' | 'ST';

export type PositionLine = 'GK' | 'DEF' | 'MID' | 'FWD';

export interface Academy {
  id: string;
  name: string;
  slug: string;
  country: string;
  city?: string;
  logoUrl?: string;
  settings: Record<string, unknown>;
  subscription: 'trial' | 'pro' | 'enterprise';
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Season {
  id: string;
  academyId: string;
  name: string;
  startDate: string;
  endDate?: string;
  isCurrent: boolean;
}

export interface Team {
  id: string;
  academyId: string;
  seasonId: string;
  name: string;
  ageGroup: string;
  gender: 'male' | 'female';
  category: 'academy' | 'youth' | 'reserve' | 'first';
}

export interface Player {
  id: string;
  academyId: string;
  teamId?: string;
  firstName: string;
  lastName: string;
  dob: string;
  nationality?: string;
  positionPrimary?: PositionCode;
  positionSecondary?: PositionCode;
  foot: 'left' | 'right' | 'both';
  heightCm?: number;
  weightKg?: number;
  jerseyNumber?: number;
  photoUrl?: string;
  contractStart?: string;
  contractEnd?: string;
  status: 'active' | 'loaned' | 'injured' | 'released';
  createdAt: string;
  updatedAt: string;
}

// =====================================================================
// Roles & Permissions (RBAC)
// =====================================================================

export type StaffRole =
  | 'admin' | 'coach' | 'analyst' | 'medical'
  | 'scout' | 'player' | 'parent';

export type Permission =
  | 'academy:read' | 'academy:write'
  | 'player:read' | 'player:write'
  | 'medical:read' | 'medical:write'
  | 'report:generate' | 'report:export'
  | 'video:upload' | 'video:read'
  | 'settings:admin';

/** Role -> permission matrix. Kept here so API guards and FE menu share it. */
export const ROLE_PERMISSIONS: Record<StaffRole, Permission[]> = {
  admin: [
    'academy:read', 'academy:write', 'player:read', 'player:write',
    'medical:read', 'medical:write', 'report:generate', 'report:export',
    'video:upload', 'video:read', 'settings:admin',
  ],
  coach: ['player:read', 'player:write', 'report:generate', 'video:read'],
  analyst: [
    'player:read', 'medical:read', 'report:generate',
    'report:export', 'video:read',
  ],
  medical: ['player:read', 'medical:read', 'medical:write', 'report:generate'],
  scout: ['player:read', 'video:read', 'report:generate'],
  player: ['player:read'],
  parent: ['player:read'],
};

// =====================================================================
// Match / Event
// =====================================================================

export type EventType =
  | 'pass' | 'shot' | 'tackle' | 'interception' | 'dribble'
  | 'clearance' | 'foul' | 'offside' | 'corner' | 'throw_in'
  | 'goal' | 'save' | 'recovery' | 'pressure' | 'aerial';

export type EventOutcome =
  | 'complete' | 'incomplete' | 'goal' | 'save'
  | 'on_target' | 'off_target' | 'blocked' | 'won' | 'lost' | 'none';

export interface MatchEvent {
  time: string;
  id: string;
  matchId: string;
  playerId: string;
  minute: number;
  second: number;
  period: number;
  eventType: EventType;
  subType?: string;
  /** Pitch coordinates normalized to 0..1 (origin bottom-left) */
  x?: number;
  y?: number;
  endX?: number;
  endY?: number;
  bodyPart?: string;
  pressure?: boolean;
  outcome: EventOutcome;
  xg?: number;
  xa?: number;
  distance?: number;
  speedKph?: number;
  tags?: Record<string, unknown>;
}

export interface Match {
  id: string;
  academyId: string;
  teamId: string;
  seasonId?: string;
  opponent: string;
  venue: 'home' | 'away' | 'neutral';
  competition?: string;
  kickoffAt: string;
  result?: 'W' | 'D' | 'L';
  scoreFor?: number;
  scoreAgainst?: number;
  videoUrl?: string;
}

// =====================================================================
// Training / Load
// =====================================================================

export type SessionType = 'team' | 'gym' | 'recovery' | 'match_prep';

export interface TrainingSession {
  id: string;
  academyId: string;
  teamId: string;
  seasonId?: string;
  title?: string;
  sessionType: SessionType;
  focusArea?: string;
  startedAt: string;
  durationMin?: number;
  rpe?: number;
}

export interface TrainingPlayer {
  id: string;
  sessionId: string;
  playerId: string;
  durationMin?: number;
  rpe?: number;
  distanceM?: number;
  highSpeedM?: number;
  sprintM?: number;
  maxSpeedKph?: number;
  avgHr?: number;
  maxHr?: number;
  load?: number;
  monotony?: number;
  strain?: number;
}

export interface TrackingSample {
  time: string;
  id: string;
  sessionId?: string;
  matchId?: string;
  playerId: string;
  lat?: number;
  lon?: number;
  x?: number;
  y?: number;
  speedKph?: number;
  accel?: number;
  hr?: number;
  load?: number;
}

// =====================================================================
// Fitness / Medical
// =====================================================================

export interface FitnessTest {
  id: string;
  academyId: string;
  playerId: string;
  testTypeId: string;
  testName: string;
  testedAt: string;
  value: number;
  unit: string;
  percentile?: number;
  zscore?: number;
}

export type InjurySeverity = 'minimal' | 'minor' | 'moderate' | 'major' | 'severe';
export type InjuryMechanism = 'non_contact' | 'contact' | 'overuse';

export interface Injury {
  id: string;
  academyId: string;
  playerId: string;
  diagnosis: string;
  bodyLocation?: string;
  side?: 'left' | 'right' | 'bilateral';
  mechanism?: InjuryMechanism;
  severity?: InjurySeverity;
  onsetDate: string;
  returnDate?: string;
  daysLost?: number;
  isRecurrence: boolean;
}

// =====================================================================
// Derived Analytics
// =====================================================================

export interface PlayerMatchStats {
  playerId: string;
  matchId: string;
  minutes: number;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  xg: number;
  xa: number;
  passesAttempted: number;
  passesCompleted: number;
  passAccuracy: number;
  keyPasses: number;
  tackles: number;
  interceptions: number;
  dribblesWon: number;
  duelsWon: number;
  aerialWon: number;
  dispossessed: number;
}

export interface WeeklyLoadSummary {
  playerId: string;
  weekStart: string;
  sessions: number;
  totalLoad: number;
  avgLoadPerSession: number;
  acuteLoad: number;   // 7-day rolling
  chronicLoad: number; // 28-day rolling
  acwr: number;        // acute/chronic workload ratio
  monotony: number;
  strain: number;
}

export interface InjuryRisk {
  playerId: string;
  riskScore: number;      // 0..1
  riskLevel: 'low' | 'moderate' | 'high' | 'critical';
  keyFactors: string[];
  generatedAt: string;
}

// =====================================================================
// Cameras / Video (CCTV & go2rtc integration)
// =====================================================================

export type CameraVendor =
  | 'hikvision' | 'dahua' | 'reolink' | 'tplink'
  | 'amcrest' | 'sv3c' | 'generic_rtsp';

export type CameraStatus = 'offline' | 'connecting' | 'online' | 'error';

export type CameraPlacement =
  | 'field_overview' | 'field_side' | 'goal_left'
  | 'goal_right' | 'training_area' | 'gym';

export interface Camera {
  id: string;
  academyId: string;
  name: string;
  vendor: CameraVendor;
  host: string;
  port: number;
  rtspOverride?: string;
  stream: 'main' | 'sub';
  placement?: CameraPlacement;
  username?: string;
  /** opaque token, encrypted at rest — never sent to the browser */
  passwordEnc?: string;
  status: CameraStatus;
  lastSeenAt?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  /** browser-viewable stream URLs (filled by the gateway, never by the DB) */
  go2rtcName?: string;
  webrtcUrl?: string;
  hlsUrl?: string;
  snapshotUrl?: string;
}

/** Browser-viewable URLs produced by the go2rtc hub for one camera. */
export interface CameraStreamInfo {
  cameraId: string;
  name: string;
  go2rtcName: string;
  webrtcUrl: string;
  hlsUrl: string;
  snapshotUrl: string;
}

export type ClipEventType =
  | 'goal' | 'shot' | 'save' | 'tackle' | 'dribble' | 'assist'
  | 'pass' | 'interception' | 'clearance' | 'duel' | 'sprint' | 'custom';

export interface VideoClip {
  id: string;
  academyId: string;
  cameraId?: string;
  matchId?: string;
  trainingSessionId?: string;
  title: string;
  clipUrl: string;
  thumbnailUrl?: string;
  durationSec?: number;
  /** zero-based index of the recorded event (line up with MatchEvent order) */
  eventIndex?: number;
  eventType?: ClipEventType;
  /** relative seconds into the source recording */
  startSec?: number;
  endSec?: number;
  tags: Record<string, unknown>;
  createdAt: string;
}

/** Payload sent to the camera gateway to record/export a clip. */
export interface ClipRequest {
  academyId: string;
  cameraId: string;
  matchId?: string;
  trainingSessionId?: string;
  eventType: ClipEventType;
  title?: string;
  /** seconds to include before the marked moment (context) */
  leadSec: number;
  /** total clip duration in seconds */
  durationSec: number;
  /** seconds from the start of the recording to the marked moment */
  startSec: number;
  playerIds?: string[];
  tags?: Record<string, unknown>;
}

// =====================================================================
// Pagination / Common
// =====================================================================

export interface PageQuery {
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}

export interface Page<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

// Re-export
export * from './dto';
export * from './vision';
