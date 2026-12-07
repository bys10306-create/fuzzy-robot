// DTOs (Data Transfer Objects) for API validation & documentation
// These align with NestJS class-validator decorators in apps/api

import type { PositionCode, StaffRole } from './index';

// =====================================================================
// Player
// =====================================================================

export interface CreatePlayerDto {
  firstName: string;
  lastName: string;
  dob: string; // ISO date
  nationality?: string;
  teamId?: string;
  positionPrimary?: PositionCode;
  positionSecondary?: PositionCode;
  foot?: 'left' | 'right' | 'both';
  heightCm?: number;
  weightKg?: number;
  jerseyNumber?: number;
}

export interface UpdatePlayerDto extends Partial<CreatePlayerDto> {
  contractStart?: string;
  contractEnd?: string;
  status?: 'active' | 'loaned' | 'injured' | 'released';
  photoUrl?: string;
}

export interface BulkCreatePlayersDto {
  academyId: string;
  teamId?: string;
  players: CreatePlayerDto[];
}

// =====================================================================
// Match
// =====================================================================

export interface CreateMatchDto {
  teamId: string;
  opponent: string;
  venue?: 'home' | 'away' | 'neutral';
  competition?: string;
  kickoffAt: string;
  scoreFor?: number;
  scoreAgainst?: number;
  videoUrl?: string;
}

export interface CreateMatchEventsDto {
  matchId: string;
  events: Array<{
    playerId: string;
    minute: number;
    second?: number;
    period?: number;
    eventType: string;
    subType?: string;
    x?: number;
    y?: number;
    endX?: number;
    endY?: number;
    bodyPart?: string;
    pressure?: boolean;
    outcome?: string;
    xg?: number;
    xa?: number;
    tags?: Record<string, unknown>;
  }>;
}

// =====================================================================
// Training
// =====================================================================

export interface CreateTrainingSessionDto {
  teamId: string;
  title?: string;
  sessionType?: string;
  focusArea?: string;
  startedAt: string;
  durationMin?: number;
  rpe?: number;
  players: Array<{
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
  }>;
}

// =====================================================================
// Fitness / Medical
// =====================================================================

export interface CreateFitnessTestDto {
  playerId: string;
  testTypeId: string;
  testedAt: string;
  value: number;
  notes?: string;
}

export interface CreateInjuryDto {
  playerId: string;
  diagnosis: string;
  bodyLocation?: string;
  side?: 'left' | 'right' | 'bilateral';
  mechanism?: string;
  severity?: string;
  onsetDate: string;
  isRecurrence?: boolean;
}

export interface UpdateInjuryDto extends Partial<CreateInjuryDto> {
  returnDate?: string;
  daysLost?: number;
}

// =====================================================================
// Auth / RBAC
// =====================================================================

export interface AssignRoleDto {
  staffId: string;
  role: StaffRole;
}

export interface TeamMemberDto {
  staffId: string;
  teamId: string;
}

// =====================================================================
// Reports
// =====================================================================

export type ReportType =
  | 'weekly' | 'monthly' | 'scouting'
  | 'injury_risk' | 'season' | 'custom';

export interface GenerateReportDto {
  type: ReportType;
  playerId?: string;
  teamId?: string;
  periodStart?: string;
  periodEnd?: string;
  includeVideoClips?: boolean;
  templateId?: string;
}
