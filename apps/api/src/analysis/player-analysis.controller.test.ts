import { describe, expect, it } from 'vitest';
import type { VisionPlayerMetrics, VisionSessionResult } from '@faa/contracts';
import { AnalysisStore } from './analysis.store';
import { PlayerAnalysisController } from './player-analysis.controller';
import { PgDatabase } from '../db/database';

// اختبارات وحدة: نجبر وضع الذاكرة بغض النظر عن بيئة التشغيل.
delete process.env.DATABASE_URL;

const EMPTY_METRICS: VisionPlayerMetrics = {
  avgSpeedMps: 0,
  maxSpeedMps: 0,
  totalDistanceM: 0,
  sprintCount: 0,
  possessionPct: 0,
  passes: 0,
  passesReceived: 0,
  dribbles: 0,
  challengesWon: 0,
  recoveries: 0,
  jumps: 0,
  headers: 0,
  shots: 0,
  maxShotSpeedMps: 0,
  kickEvents: 0,
};

function buildResult(
  jobId: string,
  playerId: string,
  metrics: Partial<VisionPlayerMetrics>,
): VisionSessionResult {
  return {
    schemaVersion: '1.0',
    jobId,
    academyId: 'acad-1',
    source: { kind: 'local', durationSec: 30, fps: 30 },
    startedAt: new Date(0).toISOString(),
    endedAt: new Date(30_000).toISOString(),
    players: [
      {
        trackId: 1,
        team: 'A',
        jerseyNumber: 10,
        jerseyConfidence: 1,
        playerId,
        metrics: { ...EMPTY_METRICS, ...metrics },
        alerts: [],
      },
    ],
    events: [],
    clips: [],
    calibration: { pixelsPerMeter: 28, method: 'player_height' },
    warnings: [],
    modelVersions: {},
  };
}

async function addJob(
  store: AnalysisStore,
  id: string,
  createdAt: string,
  playerId: string,
  metrics: Partial<VisionPlayerMetrics>,
) {
  await store.create({ id, academyId: 'acad-1', videoPath: `${id}.mp4` });
  await store.update(id, {
    status: 'done',
    createdAt,
    result: buildResult(id, playerId, metrics),
  });
}

describe('PlayerAnalysisController summary', () => {
  it('aggregates totals, averages, peaks and the latest trend', async () => {
    const store = new AnalysisStore(new PgDatabase());
    const controller = new PlayerAnalysisController(store);

    await addJob(store, 'job-old', '2026-01-01T10:00:00.000Z', 'player-1', {
      avgSpeedMps: 2,
      maxSpeedMps: 6,
      totalDistanceM: 100,
      sprintCount: 2,
      possessionPct: 10,
      passes: 3,
      shots: 1,
      kickEvents: 4,
    });
    await addJob(store, 'job-new', '2026-01-02T10:00:00.000Z', 'player-1', {
      avgSpeedMps: 4,
      maxSpeedMps: 8,
      totalDistanceM: 150,
      sprintCount: 3,
      possessionPct: 20,
      passes: 5,
      shots: 2,
      kickEvents: 6,
    });
    // لاعب آخر لا يجب أن يظهر في ملخّص player-1.
    await addJob(store, 'job-other', '2026-01-03T10:00:00.000Z', 'player-2', {
      maxSpeedMps: 99,
    });

    const summary = await controller.playerSummary('player-1');

    expect(summary.sessionCount).toBe(2);
    expect(summary.totals?.distanceM).toBe(250);
    expect(summary.totals?.passes).toBe(8);
    expect(summary.totals?.sprints).toBe(5);
    expect(summary.totals?.kicks).toBe(10);
    expect(summary.averages?.avgSpeedMps).toBe(3);
    expect(summary.averages?.possessionPct).toBe(15);
    expect(summary.peaks?.maxSpeedMps).toBe(8);
    expect(summary.trend?.maxSpeedDelta).toBe(2);
    expect(summary.trend?.distanceDelta).toBe(50);
    expect(summary.lastSessionAt).toBe('2026-01-02T10:00:00.000Z');
  });

  it('returns empty summary when the player has no sessions', async () => {
    const store = new AnalysisStore(new PgDatabase());
    const controller = new PlayerAnalysisController(store);

    const summary = await controller.playerSummary('player-none');

    expect(summary.sessionCount).toBe(0);
    expect(summary.totals).toBeNull();
    expect(summary.averages).toBeNull();
    expect(summary.peaks).toBeNull();
    expect(summary.trend).toBeNull();
  });
});
