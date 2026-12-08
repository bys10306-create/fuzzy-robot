import type { SqlDatabase } from './database';
import { runMigrations, type Migration } from './migrator';

/**
 * أكاديمية افتراضية للتطوير: تُزرع عند تشغيل API على Postgres حتى تعمل
 * واجهات MVP (التي لا تملك بعد شاشة إدارة أكاديميات) بمُعرّف ثابت.
 * نفس القيمة هي الافتراضي في الويب (`NEXT_PUBLIC_ACADEMY_ID`).
 */
export const DEFAULT_ACADEMY_ID = '00000000-0000-0000-0000-000000000001';

/**
 * مخطط API المصغّر (academy, player, analysis_job).
 *
 * نسخة مطابقة للأعمدة في `init-sql/01_schema.sql` و`02_analysis.sql` مع حذف
 * القيود المرجعية إلى جداول لم تُنشأ بعد في هذه الحزمة (team/match/camera…).
 * عند تطبيق المخطط الكامل تبقى هذه الجمل `IF NOT EXISTS` بلا أثر. تُستبدل
 * بأداة migrations في مرحلة لاحقة.
 */
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS academy (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name           VARCHAR(255) NOT NULL,
    slug           VARCHAR(255) NOT NULL UNIQUE,
    country        VARCHAR(3)   NOT NULL,
    city           VARCHAR(120),
    logo_url       TEXT,
    settings       JSONB NOT NULL DEFAULT '{}',
    subscription   VARCHAR(50) NOT NULL DEFAULT 'trial',
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS player (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id       UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    team_id          UUID,
    first_name       VARCHAR(120) NOT NULL,
    last_name        VARCHAR(120) NOT NULL,
    dob              DATE NOT NULL,
    nationality      VARCHAR(3),
    position_primary VARCHAR(40),
    position_secondary VARCHAR(40),
    foot             VARCHAR(10),
    height_cm        NUMERIC(5,1),
    weight_kg        NUMERIC(5,1),
    jersey_number    SMALLINT,
    photo_url        TEXT,
    contract_start   DATE,
    contract_end     DATE,
    status           VARCHAR(30) NOT NULL DEFAULT 'active',
    meta_jsonb       JSONB NOT NULL DEFAULT '{}',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_player_academy ON player(academy_id);
CREATE INDEX IF NOT EXISTS idx_player_team ON player(team_id);
CREATE INDEX IF NOT EXISTS idx_player_dob ON player(dob);
CREATE INDEX IF NOT EXISTS idx_player_jersey ON player(academy_id, jersey_number);

CREATE TABLE IF NOT EXISTS analysis_job (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id          UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    camera_id           UUID,
    team_id             UUID,
    match_id            UUID,
    training_session_id UUID,
    video_key           TEXT NOT NULL,
    original_filename   VARCHAR(255),
    source_kind         VARCHAR(20) NOT NULL DEFAULT 'upload'
                        CHECK (source_kind IN ('upload', 'local', 'live')),
    status              VARCHAR(20) NOT NULL DEFAULT 'queued'
                        CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled')),
    progress            SMALLINT NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
    error               TEXT,
    result_jsonb        JSONB,
    warnings_jsonb      JSONB NOT NULL DEFAULT '[]'::jsonb,
    requested_by        UUID,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at          TIMESTAMPTZ,
    finished_at         TIMESTAMPTZ,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_analysis_job_academy
    ON analysis_job(academy_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analysis_job_status
    ON analysis_job(status) WHERE status IN ('queued', 'running');
`;

/**
 * عزل الأكاديميات على مستوى قاعدة البيانات (RLS).
 *
 * استعلامات التطبيق تضبط محليًا في المعاملة:
 *   app.academy_id = معرّف أكاديمية المستخدم
 *   app.is_admin   = 'true' لتجاوز الإدارة/التطوير
 * بلا هذين الإعدادين لا يرى الاتصال أي صف من الجداول المحمية (رفض افتراضي).
 */
const TENANT_RLS_SQL = `
ALTER TABLE player ENABLE ROW LEVEL SECURITY;
ALTER TABLE player FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS player_tenant_isolation ON player;
CREATE POLICY player_tenant_isolation ON player
    USING (
        current_setting('app.is_admin', true) = 'true'
        OR academy_id = NULLIF(current_setting('app.academy_id', true), '')::uuid
    )
    WITH CHECK (
        current_setting('app.is_admin', true) = 'true'
        OR academy_id = NULLIF(current_setting('app.academy_id', true), '')::uuid
    );

ALTER TABLE analysis_job ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_job FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS analysis_job_tenant_isolation ON analysis_job;
CREATE POLICY analysis_job_tenant_isolation ON analysis_job
    USING (
        current_setting('app.is_admin', true) = 'true'
        OR academy_id = NULLIF(current_setting('app.academy_id', true), '')::uuid
    )
    WITH CHECK (
        current_setting('app.is_admin', true) = 'true'
        OR academy_id = NULLIF(current_setting('app.academy_id', true), '')::uuid
    );
`;

/**
 * أحمال التدريب (MVP): صف لكل لاعب/جلسة بحمل = RPE × الدقائق.
 *
 * ملاحظة: هذا جدول مبسّط مؤقتًا. عند بناء وحدة التدريب الكاملة يُدمج مع
 * `training_session`/`training_player` في المخطط الأساسي.
 */
const PLAYER_LOAD_SQL = `
CREATE TABLE IF NOT EXISTS player_load (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id    UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    player_id     UUID NOT NULL REFERENCES player(id) ON DELETE CASCADE,
    load_date     DATE NOT NULL,
    rpe           SMALLINT NOT NULL CHECK (rpe BETWEEN 1 AND 10),
    duration_min  SMALLINT NOT NULL CHECK (duration_min BETWEEN 1 AND 600),
    load          NUMERIC(8,2) NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_player_load_player
    ON player_load(player_id, load_date DESC);

ALTER TABLE player_load ENABLE ROW LEVEL SECURITY;
ALTER TABLE player_load FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS player_load_tenant_isolation ON player_load;
CREATE POLICY player_load_tenant_isolation ON player_load
    USING (
        current_setting('app.is_admin', true) = 'true'
        OR academy_id = NULLIF(current_setting('app.academy_id', true), '')::uuid
    )
    WITH CHECK (
        current_setting('app.is_admin', true) = 'true'
        OR academy_id = NULLIF(current_setting('app.academy_id', true), '')::uuid
    );
`;

/**
 * الإصابات والعودة للتدريب (RTP): يستخدم جدول `injury` من المخطط الأساسي
 * ويضيف مرحلتين تشغيليتين (مرحلة RTP وتاريخ العودة المتوقّع).
 */
const INJURY_SQL = `
CREATE TABLE IF NOT EXISTS injury (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id     UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    player_id      UUID NOT NULL REFERENCES player(id) ON DELETE CASCADE,
    diagnosis      VARCHAR(255) NOT NULL,
    body_location  VARCHAR(60),
    side           VARCHAR(10),
    mechanism      VARCHAR(100),
    severity       VARCHAR(20),
    onset_date     DATE NOT NULL,
    return_date    DATE,
    days_lost      SMALLINT,
    is_recurrence  BOOLEAN NOT NULL DEFAULT FALSE,
    notes          TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_injury_player ON injury(player_id);
CREATE INDEX IF NOT EXISTS idx_injury_date ON injury(onset_date);

ALTER TABLE injury ADD COLUMN IF NOT EXISTS rtp_stage SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE injury ADD COLUMN IF NOT EXISTS expected_return_date DATE;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'injury_rtp_stage_check'
    ) THEN
        ALTER TABLE injury
            ADD CONSTRAINT injury_rtp_stage_check CHECK (rtp_stage BETWEEN 0 AND 5);
    END IF;
END $$;

ALTER TABLE injury ENABLE ROW LEVEL SECURITY;
ALTER TABLE injury FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS injury_tenant_isolation ON injury;
CREATE POLICY injury_tenant_isolation ON injury
    USING (
        current_setting('app.is_admin', true) = 'true'
        OR academy_id = NULLIF(current_setting('app.academy_id', true), '')::uuid
    )
    WITH CHECK (
        current_setting('app.is_admin', true) = 'true'
        OR academy_id = NULLIF(current_setting('app.academy_id', true), '')::uuid
    );
`;

/**
 * قياسات النمو (طول/وزن/طول الجلوس) لحساب النضج البيولوجي وPHV.
 * يستخدم جدول `player_measurement` من المخطط الأساسي، والعزل عبر اللاعب المالك.
 */
const MEASUREMENT_SQL = `
CREATE TABLE IF NOT EXISTS player_measurement (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id         UUID NOT NULL REFERENCES player(id) ON DELETE CASCADE,
    measured_at       DATE NOT NULL,
    height_cm         NUMERIC(5,1),
    weight_kg         NUMERIC(5,1),
    sitting_height_cm NUMERIC(5,1),
    arm_span_cm       NUMERIC(5,1),
    bmi               NUMERIC(4,1),
    notes             TEXT,
    measured_by       UUID,
    UNIQUE (player_id, measured_at)
);
CREATE INDEX IF NOT EXISTS idx_measurement_player ON player_measurement(player_id);

ALTER TABLE player_measurement ENABLE ROW LEVEL SECURITY;
ALTER TABLE player_measurement FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS measurement_tenant_isolation ON player_measurement;
CREATE POLICY measurement_tenant_isolation ON player_measurement
    USING (
        current_setting('app.is_admin', true) = 'true'
        OR EXISTS (
            SELECT 1 FROM player p
            WHERE p.id = player_measurement.player_id
              AND p.academy_id = NULLIF(current_setting('app.academy_id', true), '')::uuid
        )
    )
    WITH CHECK (
        current_setting('app.is_admin', true) = 'true'
        OR EXISTS (
            SELECT 1 FROM player p
            WHERE p.id = player_measurement.player_id
              AND p.academy_id = NULLIF(current_setting('app.academy_id', true), '')::uuid
        )
    );
`;

/**
 * إشعارات داخل التطبيق (أحداث: إصابة جديدة، عودة، اكتمال تحليل...).
 */
const NOTIFICATION_SQL = `
CREATE TABLE IF NOT EXISTS notification (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id   UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    player_id    UUID REFERENCES player(id) ON DELETE SET NULL,
    kind         VARCHAR(40) NOT NULL,
    title        VARCHAR(255) NOT NULL,
    body         TEXT,
    link         TEXT,
    read_at      TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notification_academy
    ON notification(academy_id, created_at DESC);

ALTER TABLE notification ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notification_tenant_isolation ON notification;
CREATE POLICY notification_tenant_isolation ON notification
    USING (
        current_setting('app.is_admin', true) = 'true'
        OR academy_id = NULLIF(current_setting('app.academy_id', true), '')::uuid
    )
    WITH CHECK (
        current_setting('app.is_admin', true) = 'true'
        OR academy_id = NULLIF(current_setting('app.academy_id', true), '')::uuid
    );
`;

/**
 * ترحيلات API بالترتيب. كل تعديل مخطط جديد يُضاف كإصدار جديد ولا يُعدَّل
 * القديم بعد تطبيقه في بيئة حقيقية.
 */
export const API_MIGRATIONS: Migration[] = [
  { version: '001_api_core', sql: SCHEMA_SQL },
  { version: '002_tenant_rls', sql: TENANT_RLS_SQL },
  { version: '003_player_load', sql: PLAYER_LOAD_SQL },
  { version: '004_injury_rtp', sql: INJURY_SQL },
  { version: '005_player_measurement', sql: MEASUREMENT_SQL },
  { version: '006_notification', sql: NOTIFICATION_SQL },
];

/**
 * يضمن وجود الجداول والأكاديمية الافتراضية. قابل لإعادة التنفيذ بأمان.
 */
export async function ensureApiSchema(db: SqlDatabase): Promise<void> {
  await runMigrations(db, API_MIGRATIONS);
  await db.query(
    `INSERT INTO academy (id, name, slug, country, city)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING`,
    [DEFAULT_ACADEMY_ID, 'Default Academy', 'default-academy', 'SAU', 'Riyadh'],
  );
}
