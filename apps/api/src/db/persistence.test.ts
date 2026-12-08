import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import EmbeddedPostgres from 'embedded-postgres';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { VisionSessionResult } from '@faa/contracts';
import { PgDatabase } from './database';
import { DEFAULT_ACADEMY_ID, ensureApiSchema } from './schema';
import { PlayersStore } from '../players/players.store';
import { AnalysisStore } from '../analysis/analysis.store';

/**
 * اختبار تكامل على Postgres حقيقي (محمول، بلا Docker).
 * يتحقق أن SQL المتاجر يعمل فعليًا وأن البيانات تبقى بين "متجرين" منفصلين
 * (محاكاة إعادة تشغيل العملية بلا ذاكرة محلية).
 */
describe('Postgres persistence', () => {
  const port = 55000 + Math.floor(Math.random() * 5000);
  let server: EmbeddedPostgres | undefined;
  let dataDir = '';
  let db: PgDatabase | undefined;

  beforeAll(async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'faa-pg-'));
    server = new EmbeddedPostgres({
      databaseDir: dataDir,
      user: 'postgres',
      password: 'postgres',
      port,
      persistent: false,
      autoRehydrateSymlinks: true,
      onLog: () => {},
      onError: () => {},
    });
    await server.initialise();
    await server.start();
    await server.createDatabase('faa_test');

    process.env.DATABASE_URL = `postgresql://postgres:postgres@localhost:${port}/faa_test`;
    db = new PgDatabase();
    await ensureApiSchema(db);
  }, 180_000);

  afterAll(async () => {
    await db?.onModuleDestroy();
    await server?.stop();
    rmSync(dataDir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
  }, 60_000);

  it('persists players across store instances', async () => {
    const players = new PlayersStore(db!);
    const created = await players.create({
      academyId: DEFAULT_ACADEMY_ID,
      firstName: 'سليم',
      lastName: 'حسن',
      dob: '2011-05-20',
      jerseyNumber: 9,
      team: 'U15',
      position: 'ST',
    });
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/i);

    // متجر جديد بلا ذاكرة محلية = إعادة تشغيل العملية.
    const reloaded = new PlayersStore(db!);
    const fetched = await reloaded.get(created.id);
    expect(fetched).toMatchObject({
      academyId: DEFAULT_ACADEMY_ID,
      firstName: 'سليم',
      lastName: 'حسن',
      dob: '2011-05-20',
      jerseyNumber: 9,
      team: 'U15',
      position: 'ST',
    });

    const byJersey = await reloaded.findByJersey(DEFAULT_ACADEMY_ID, 9);
    expect(byJersey?.id).toBe(created.id);

    const listed = await reloaded.list(DEFAULT_ACADEMY_ID);
    expect(listed.map((player) => player.id)).toContain(created.id);
  });

  it('rejects a player for an unknown academy', async () => {
    const players = new PlayersStore(db!);
    await expect(
      players.create({
        academyId: '11111111-1111-1111-1111-111111111111',
        firstName: 'x',
        lastName: 'y',
        dob: '2011-01-01',
        jerseyNumber: 1,
      }),
    ).rejects.toThrow(/غير موجود/);
  });

  it('persists analysis jobs and their results across store instances', async () => {
    const jobs = new AnalysisStore(db!);
    const created = await jobs.create({
      academyId: DEFAULT_ACADEMY_ID,
      videoPath: 'data/soccer.mp4',
    });
    expect(created.status).toBe('queued');

    await jobs.update(created.id, {
      status: 'done',
      progress: 100,
      result: sampleResult(created.id),
    });

    const reloaded = new AnalysisStore(db!);
    const fetched = await reloaded.get(created.id);
    expect(fetched?.status).toBe('done');
    expect(fetched?.progress).toBe(100);
    expect(fetched?.result?.players[0].trackId).toBe(3);

    const listed = await reloaded.list(DEFAULT_ACADEMY_ID);
    expect(listed[0].id).toBe(created.id);

    expect(await reloaded.update('22222222-2222-2222-2222-222222222222', { progress: 5 })).toBeUndefined();
  });
});

function sampleResult(jobId: string): VisionSessionResult {
  return {
    schemaVersion: '1.0',
    jobId,
    academyId: DEFAULT_ACADEMY_ID,
    source: { kind: 'local', durationSec: 30, fps: 30 },
    startedAt: new Date(0).toISOString(),
    endedAt: new Date(30_000).toISOString(),
    players: [
      {
        trackId: 3,
        team: 'A',
        jerseyNumber: 10,
        jerseyConfidence: 1,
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
    clips: [],
    calibration: { pixelsPerMeter: 28, method: 'player_height' },
    warnings: [],
    modelVersions: {},
  };
}
