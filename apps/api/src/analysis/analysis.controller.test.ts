import { describe, expect, it } from 'vitest';
import type { VisionSessionResult } from '@faa/contracts';
import { AnalysisController } from './analysis.controller';
import { AnalysisStore } from './analysis.store';
import { PlayersStore } from '../players/players.store';
import { PgDatabase } from '../db/database';
import { NotificationsStore } from '../notifications/notifications.store';
import type { StartVisionJobInput, VisionClient } from './vision.client';

// اختبارات وحدة: نجبر وضع الذاكرة بغض النظر عن بيئة التشغيل.
delete process.env.DATABASE_URL;

const sampleResult: VisionSessionResult = {
  schemaVersion: '1.0',
  jobId: 'job-1',
  academyId: 'acad-1',
  source: { kind: 'local', durationSec: 30, fps: 30 },
  startedAt: new Date(0).toISOString(),
  endedAt: new Date(30_000).toISOString(),
  players: [
    {
      trackId: 7,
      team: 'A',
      jerseyNumber: null,
      jerseyConfidence: null,
      playerId: null,
      metrics: {
        avgSpeedMps: 2,
        maxSpeedMps: 7.5,
        totalDistanceM: 120,
        sprintCount: 2,
        possessionPct: 10,
        passes: 3,
        passesReceived: 2,
        dribbles: 1,
        challengesWon: 0,
        recoveries: 1,
        jumps: 0,
        headers: 0,
        shots: 0,
        maxShotSpeedMps: 0,
        kickEvents: 2,
      },
      alerts: [],
    },
  ],
  events: [],
  clips: [
    {
      key: 'data/clips/job-1/track-7-kick-5000.mp4',
      playerId: null,
      trackId: 7,
      eventType: 'kick',
      startSec: 0,
      endSec: 10,
      durationSec: 10,
      thumbnailKey: null,
      confidence: 0.5,
    },
  ],
  calibration: { pixelsPerMeter: 28, method: 'player_height' },
  warnings: [],
  modelVersions: {},
};

class FakeVision {
  started?: StartVisionJobInput;
  async start(input: StartVisionJobInput) {
    this.started = input;
    return { jobId: 'job-1', status: 'queued' as const, progress: 0 };
  }
  async status(jobId: string) {
    return { jobId, status: 'done' as const, progress: 100 };
  }
  async result() {
    return structuredClone(sampleResult);
  }
}

class FakeVisionWithJersey {
  constructor(
    private readonly jerseyNumber = 10,
    private readonly jerseyConfidence = 0.9,
  ) {}
  async start() {
    return { jobId: 'job-1', status: 'queued' as const, progress: 0 };
  }
  async status(jobId: string) {
    return { jobId, status: 'done' as const, progress: 100 };
  }
  async result() {
    const result = structuredClone(sampleResult);
    result.players[0].jerseyNumber = this.jerseyNumber;
    result.players[0].jerseyConfidence = this.jerseyConfidence;
    return result;
  }
}

function buildController(
  vision: VisionClient = new FakeVision() as unknown as VisionClient,
) {
  const store = new AnalysisStore(new PgDatabase());
  const players = new PlayersStore(new PgDatabase());
  const notifications = new NotificationsStore(new PgDatabase());
  const controller = new AnalysisController(store, vision, players, notifications);
  return { controller, store, players, notifications };
}

describe('AnalysisController (recorded MVP)', () => {
  it('creates a job and returns the finished result', async () => {
    const { controller, players, notifications } = buildController();
    const created = await controller.create({
      academyId: 'acad-1',
      videoPath: 'data/soccer.mp4',
      extractClips: false,
    });

    expect(created.job.status).toBe('queued');

    const { job } = await controller.get(created.job.id);
    expect(job.status).toBe('done');

    const notes = await notifications.list('acad-1');
    expect(notes[0]).toMatchObject({ kind: 'analysis_done', link: '/analysis' });

    const { result } = await controller.result(created.job.id);
    expect(result.players[0].trackId).toBe(7);

    const player = await players.create({
      academyId: 'acad-1',
      firstName: 'أحمد',
      lastName: 'علي',
      dob: '2010-01-15',
      jerseyNumber: 10,
    });

    const assigned = await controller.assign(created.job.id, '7', { playerId: player.id });
    expect(assigned.result.players[0].playerId).toBe(player.id);
    expect(assigned.result.players[0].jerseyNumber).toBe(10);
    expect(assigned.result.clips[0].playerId).toBe(player.id);
  });

  it('rejects a job without academyId or videoPath', async () => {
    const { controller } = buildController();
    await expect(controller.create({ academyId: '', videoPath: '' })).rejects.toThrow();
  });

  it('forwards a valid pitch calibration to the vision service', async () => {
    const vision = new FakeVision();
    const { controller } = buildController(vision as unknown as VisionClient);

    await controller.create({
      academyId: 'acad-1',
      videoPath: 'data/soccer.mp4',
      calibration: {
        pointsPx: [
          [0, 0],
          [100, 0],
          [100, 50],
          [0, 50],
        ],
        pitchLengthM: 100,
        pitchWidthM: 50,
      },
    });

    expect(vision.started?.calibration).toEqual({
      pointsPx: [
        [0, 0],
        [100, 0],
        [100, 50],
        [0, 50],
      ],
      pitchLengthM: 100,
      pitchWidthM: 50,
    });
  });

  it('rejects an incomplete pitch calibration', async () => {
    const { controller } = buildController();
    await expect(
      controller.create({
        academyId: 'acad-1',
        videoPath: 'data/soccer.mp4',
        calibration: { pointsPx: [[0, 0]] as [number, number][] },
      }),
    ).rejects.toThrow(/pointsPx/);
  });

  it('auto-assigns a track from its OCR jersey number', async () => {
    const vision = new FakeVisionWithJersey() as unknown as VisionClient;
    const { controller, players } = buildController(vision);
    const player = await players.create({
      academyId: 'acad-1',
      firstName: 'أحمد',
      lastName: 'علي',
      dob: '2010-01-15',
      jerseyNumber: 10,
    });

    const created = await controller.create({
      academyId: 'acad-1',
      videoPath: 'data/soccer.mp4',
    });
    await controller.get(created.job.id);
    const { result } = await controller.result(created.job.id);

    expect(result.players[0].playerId).toBe(player.id);
  });

  it('does not auto-assign below the confidence threshold', async () => {
    const vision = new FakeVisionWithJersey(10, 0.4) as unknown as VisionClient;
    const { controller, players } = buildController(vision);
    await players.create({
      academyId: 'acad-1',
      firstName: 'أحمد',
      lastName: 'علي',
      dob: '2010-01-15',
      jerseyNumber: 10,
    });

    const created = await controller.create({
      academyId: 'acad-1',
      videoPath: 'data/soccer.mp4',
    });
    await controller.get(created.job.id);
    const { result } = await controller.result(created.job.id);

    expect(result.players[0].playerId).toBeNull();
  });
});
