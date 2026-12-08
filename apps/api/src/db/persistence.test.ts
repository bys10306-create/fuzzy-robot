import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import EmbeddedPostgres from 'embedded-postgres';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { VisionSessionResult } from '@faa/contracts';
import { PgDatabase } from './database';
import { runMigrations } from './migrator';
import { API_MIGRATIONS, DEFAULT_ACADEMY_ID, ensureApiSchema } from './schema';
import { tenantContext } from './tenant-context';
import { PlayersStore } from '../players/players.store';
import { AnalysisStore } from '../analysis/analysis.store';
import { LoadsStore } from '../loads/loads.store';
import { InjuriesStore } from '../injuries/injuries.store';
import { MeasurementsStore } from '../measurements/measurements.store';
import { NotificationsStore } from '../notifications/notifications.store';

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

    // دور تطبيق محدود (غير مالك) لاختبار RLS فعليًا: المالك/السوبر يوزر يتجاوز السياسات.
    await db.query("CREATE ROLE faa_app LOGIN PASSWORD 'faa_app'");
    await db.query('GRANT USAGE ON SCHEMA public TO faa_app');
    await db.query(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO faa_app',
    );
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

  it('persists training loads for a player', async () => {
    const players = new PlayersStore(db!);
    const player = await players.create({
      academyId: DEFAULT_ACADEMY_ID,
      firstName: 'حمل',
      lastName: 'تجربة',
      dob: '2010-01-01',
      jerseyNumber: 30,
    });
    const loads = new LoadsStore(db!);
    const created = await loads.create({
      academyId: DEFAULT_ACADEMY_ID,
      playerId: player.id,
      date: '2026-12-01',
      rpe: 6,
      durationMin: 50,
    });
    expect(created.load).toBe(300);

    const reloaded = new LoadsStore(db!);
    const listed = await reloaded.list(player.id, DEFAULT_ACADEMY_ID);
    expect(listed[0]).toMatchObject({
      id: created.id,
      rpe: 6,
      durationMin: 50,
      load: 300,
    });
  });

  it('persists injuries and their RTP updates', async () => {
    const players = new PlayersStore(db!);
    const player = await players.create({
      academyId: DEFAULT_ACADEMY_ID,
      firstName: 'إصابة',
      lastName: 'تجربة',
      dob: '2010-01-01',
      jerseyNumber: 31,
    });
    const injuries = new InjuriesStore(db!);
    const created = await injuries.create({
      academyId: DEFAULT_ACADEMY_ID,
      playerId: player.id,
      diagnosis: 'التواء كاحل',
      onsetDate: '2026-11-20',
      severity: 'moderate',
      expectedReturnDate: '2026-12-05',
      side: 'left',
      mechanism: 'contact',
      isRecurrence: true,
    });
    expect(created.rtpStage).toBe(0);
    expect(created.isRecurrence).toBe(true);

    const updated = await injuries.update(created.id, DEFAULT_ACADEMY_ID, {
      rtpStage: 4,
      returnDate: '2026-12-03',
      severity: 'minor',
      notes: 'تعافٍ جيد',
    });
    expect(updated?.rtpStage).toBe(4);
    expect(updated?.daysLost).toBe(13);

    const reloaded = new InjuriesStore(db!);
    const listed = await reloaded.list(player.id, DEFAULT_ACADEMY_ID);
    expect(listed[0]).toMatchObject({
      id: created.id,
      rtpStage: 4,
      returnDate: '2026-12-03',
      daysLost: 13,
      mechanism: 'contact',
      side: 'left',
      isRecurrence: true,
      severity: 'minor',
      notes: 'تعافٍ جيد',
    });
  });

  it('persists growth measurements', async () => {
    const players = new PlayersStore(db!);
    const player = await players.create({
      academyId: DEFAULT_ACADEMY_ID,
      firstName: 'نمو',
      lastName: 'تجربة',
      dob: '2010-01-01',
      jerseyNumber: 32,
    });
    const measurements = new MeasurementsStore(db!);
    const created = await measurements.create({
      playerId: player.id,
      measuredAt: '2026-11-01',
      heightCm: 166,
      weightKg: 56,
      sittingHeightCm: 85,
    });
    expect(created.bmi).toBe(20.3);

    const reloaded = new MeasurementsStore(db!);
    const listed = await reloaded.list(player.id);
    expect(listed[0]).toMatchObject({ id: created.id, heightCm: 166, bmi: 20.3 });
  });

  it('persists notifications and their read state', async () => {
    const notifications = new NotificationsStore(db!);
    const created = await notifications.create({
      academyId: DEFAULT_ACADEMY_ID,
      kind: 'analysis_done',
      title: 'اكتمل تحليل الفيديو',
      body: '3 لاعب، لقطتان',
      link: '/analysis',
    });
    expect(await notifications.unreadCount(DEFAULT_ACADEMY_ID)).toBe(1);

    const reloaded = new NotificationsStore(db!);
    const listed = await reloaded.list(DEFAULT_ACADEMY_ID);
    expect(listed[0]).toMatchObject({
      id: created.id,
      kind: 'analysis_done',
      title: 'اكتمل تحليل الفيديو',
      link: '/analysis',
    });

    await reloaded.markRead(created.id, DEFAULT_ACADEMY_ID);
    expect(await reloaded.unreadCount(DEFAULT_ACADEMY_ID)).toBe(0);
  });

  it('records applied migrations and skips them on re-run', async () => {    const rows = await db!.query<{ version: string }>(
      "SELECT version FROM schema_migrations WHERE version = '001_api_core'",
    );
    expect(rows).toHaveLength(1);

    expect(await runMigrations(db!, API_MIGRATIONS)).toEqual([]);
  });

  it('applies a new migration once and rolls back a failing one', async () => {
    const create = [{ version: '900_test_create', sql: 'CREATE TABLE t900 (id INT)' }];
    expect(await runMigrations(db!, create)).toEqual(['900_test_create']);
    expect(await runMigrations(db!, create)).toEqual([]);

    await expect(
      runMigrations(db!, [
        {
          version: '901_bad',
          sql: 'CREATE TABLE t901 (id INT); SELECT * FROM missing_table;',
        },
      ]),
    ).rejects.toThrow();

    const applied = await db!.query<{ version: string }>(
      "SELECT version FROM schema_migrations WHERE version = '901_bad'",
    );
    expect(applied).toHaveLength(0);
    const table = await db!.query(
      "SELECT 1 FROM information_schema.tables WHERE table_name = 't901'",
    );
    expect(table).toHaveLength(0);
  });

  it('enforces academy isolation with row-level security', async () => {
    const otherAcademy = '33333333-3333-3333-3333-333333333333';
    await db!.query(
      `INSERT INTO academy (id, name, slug, country)
       VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [otherAcademy, 'Other Academy', 'other-academy', 'SAU'],
    );
    await db!.query(
      `INSERT INTO player (id, academy_id, first_name, last_name, dob, jersey_number)
       VALUES ($1, $2, 'Tenant', 'A', '2010-01-01', 21),
              ($3, $4, 'Tenant', 'B', '2010-01-01', 22)`,
      [randomUUID(), DEFAULT_ACADEMY_ID, randomUUID(), otherAcademy],
    );

    const previousUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = `postgresql://faa_app:faa_app@localhost:${port}/faa_test`;
    const appDb = new PgDatabase();
    process.env.DATABASE_URL = previousUrl;

    try {
      const asAcademy = (academyId: string) =>
        tenantContext.run({ academyId, isAdmin: false }, () =>
          appDb.query<{ academy_id: string }>('SELECT academy_id FROM player'),
        );

      const rowsA = await asAcademy(DEFAULT_ACADEMY_ID);
      expect(rowsA.length).toBeGreaterThan(0);
      expect(rowsA.every((row) => row.academy_id === DEFAULT_ACADEMY_ID)).toBe(true);

      const rowsB = await asAcademy(otherAcademy);
      expect(rowsB.length).toBeGreaterThan(0);
      expect(rowsB.every((row) => row.academy_id === otherAcademy)).toBe(true);

      const rowsAdmin = await tenantContext.run({ isAdmin: true }, () =>
        appDb.query('SELECT academy_id FROM player'),
      );
      expect(rowsAdmin).toHaveLength(rowsA.length + rowsB.length);

      // بلا سياق: رفض افتراضي (لا صفوف).
      expect(await appDb.query('SELECT academy_id FROM player')).toHaveLength(0);

      // لا يمكن الكتابة لأكاديمية أخرى حتى لو حُقن المعرّف يدويًا.
      await expect(
        tenantContext.run({ academyId: DEFAULT_ACADEMY_ID, isAdmin: false }, () =>
          appDb.query(
            `INSERT INTO player (id, academy_id, first_name, last_name, dob)
             VALUES ($1, $2, 'x', 'y', '2010-01-01')`,
            [randomUUID(), otherAcademy],
          ),
        ),
      ).rejects.toThrow();
    } finally {
      await appDb.onModuleDestroy();
    }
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
