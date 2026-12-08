-- Football Academy Analyzer - Database Initialization
-- Runs automatically on first container start (docker-entrypoint-initdb.d)
-- Creates TimescaleDB hypertables and core schema

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS timescaledb;
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- uuid generation
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS postgis;    -- geo data (GPS tracking)

-- =====================================================================
-- CORE ENTITIES
-- =====================================================================

-- Academies (multi-tenant root)
CREATE TABLE IF NOT EXISTS academy (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name           VARCHAR(255) NOT NULL,
    slug           VARCHAR(255) NOT NULL UNIQUE,
    country        VARCHAR(3)   NOT NULL,
    city           VARCHAR(120),
    logo_url       TEXT,
    settings       JSONB NOT NULL DEFAULT '{}',
    subscription   VARCHAR(50) NOT NULL DEFAULT 'trial',  -- trial|pro|enterprise
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seasons
CREATE TABLE IF NOT EXISTS season (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id  UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    name        VARCHAR(120) NOT NULL,        -- e.g. "2026/27"
    start_date  DATE NOT NULL,
    end_date    DATE,
    is_current  BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (academy_id, name)
);
CREATE INDEX IF NOT EXISTS idx_season_academy ON season(academy_id);

-- Teams (age-group based squads within a season)
CREATE TABLE IF NOT EXISTS team (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id   UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    season_id    UUID NOT NULL REFERENCES season(id) ON DELETE CASCADE,
    name         VARCHAR(120) NOT NULL,       -- e.g. "U13 - Red"
    age_group    VARCHAR(20) NOT NULL,        -- U8..U23, first_team
    gender       VARCHAR(20) NOT NULL DEFAULT 'male',
    category     VARCHAR(50),                 -- academy|youth|reserve|first
    UNIQUE (academy_id, season_id, name)
);
CREATE INDEX IF NOT EXISTS idx_team_academy ON team(academy_id);
CREATE INDEX IF NOT EXISTS idx_team_season ON team(season_id);

-- Users (staff: coaches, analysts, medical, admin)
CREATE TABLE IF NOT EXISTS staff (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id   UUID REFERENCES academy(id) ON DELETE SET NULL,
    keycloak_id  VARCHAR(120),                -- external auth reference
    email        VARCHAR(255) NOT NULL UNIQUE,
    display_name VARCHAR(255) NOT NULL,
    role         VARCHAR(50) NOT NULL DEFAULT 'coach',  -- admin|coach|analyst|medical|scout|parent|player
    title        VARCHAR(120),
    phone        VARCHAR(30),
    avatar_url   TEXT,
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_staff_academy ON staff(academy_id);

-- Staff <-> Team assignments
CREATE TABLE IF NOT EXISTS staff_team (
    staff_id  UUID NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
    team_id   UUID NOT NULL REFERENCES team(id) ON DELETE CASCADE,
    PRIMARY KEY (staff_id, team_id)
);

-- =====================================================================
-- PLAYERS
-- =====================================================================

CREATE TABLE IF NOT EXISTS player (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id       UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    team_id          UUID REFERENCES team(id) ON DELETE SET NULL,
    first_name       VARCHAR(120) NOT NULL,
    last_name        VARCHAR(120) NOT NULL,
    dob              DATE NOT NULL,
    nationality      VARCHAR(3),
    position_primary VARCHAR(40),        -- GK|CB|LB|RB|DM|CM|AM|LW|RW|ST
    position_secondary VARCHAR(40),
    foot             VARCHAR(10),        -- left|right|both
    height_cm        NUMERIC(5,1),
    weight_kg        NUMERIC(5,1),
    jersey_number    SMALLINT,
    photo_url        TEXT,
    contract_start   DATE,
    contract_end     DATE,
    status           VARCHAR(30) NOT NULL DEFAULT 'active', -- active|loaned|injured|released
    meta_jsonb       JSONB NOT NULL DEFAULT '{}',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_player_academy ON player(academy_id);
CREATE INDEX IF NOT EXISTS idx_player_team ON player(team_id);
CREATE INDEX IF NOT EXISTS idx_player_dob ON player(dob);
CREATE INDEX IF NOT EXISTS idx_player_jersey ON player(academy_id, jersey_number);

-- Player measurements snapshot (periodic, for PHV/maturation curve)
CREATE TABLE IF NOT EXISTS player_measurement (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id       UUID NOT NULL REFERENCES player(id) ON DELETE CASCADE,
    measured_at     DATE NOT NULL,
    height_cm       NUMERIC(5,1),
    weight_kg       NUMERIC(5,1),
    sitting_height_cm NUMERIC(5,1),
    arm_span_cm     NUMERIC(5,1),
    bmi             NUMERIC(4,1),
    notes           TEXT,
    measured_by     UUID REFERENCES staff(id),
    UNIQUE (player_id, measured_at)
);
CREATE INDEX IF NOT EXISTS idx_measurement_player ON player_measurement(player_id);

-- =====================================================================
-- MATCHES
-- =====================================================================

CREATE TABLE IF NOT EXISTS match (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id  UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    team_id     UUID NOT NULL REFERENCES team(id) ON DELETE CASCADE,
    season_id   UUID REFERENCES season(id),
    opponent    VARCHAR(255) NOT NULL,
    venue       VARCHAR(50) NOT NULL DEFAULT 'home',  -- home|away|neutral
    competition VARCHAR(150),
    kickoff_at  TIMESTAMPTZ NOT NULL,
    result      VARCHAR(5),                            -- W|D|L
    score_for   SMALLINT,
    score_against SMALLINT,
    video_url   TEXT,                                  -- raw upload / stream URL
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_match_team ON match(team_id);
CREATE INDEX IF NOT EXISTS idx_match_kickoff ON match(kickoff_at);

-- Match events (shots, passes, tackles, etc.) - Timescale hypertable
CREATE TABLE IF NOT EXISTS match_event (
    time         TIMESTAMPTZ NOT NULL,
    id           UUID NOT NULL DEFAULT gen_random_uuid(),
    match_id     UUID NOT NULL REFERENCES match(id) ON DELETE CASCADE,
    player_id    UUID NOT NULL REFERENCES player(id) ON DELETE CASCADE,
    team_id      UUID,
    minute       SMALLINT NOT NULL,
    second       SMALLINT DEFAULT 0,
    period       SMALLINT NOT NULL DEFAULT 1,
    event_type   VARCHAR(50) NOT NULL,    -- pass|shot|tackle|interception|...
    sub_type     VARCHAR(50),
    x            NUMERIC(5,3),            -- pitch coords 0..1
    y            NUMERIC(5,3),
    end_x        NUMERIC(5,3),
    end_y        NUMERIC(5,3),
    body_part    VARCHAR(20),
    pressure     BOOLEAN,
    outcome      VARCHAR(30),             -- complete|incomplete|goal|save|off_target
    xg           NUMERIC(5,4),            -- expected goals
    xa           NUMERIC(5,4),            -- expected assists
    distance     NUMERIC(6,2),            -- meters
    speed_kph    NUMERIC(6,2),
    tags_jsonb   JSONB NOT NULL DEFAULT '{}'
);
-- Hypertable creation (unique index required on time column)
SELECT create_hypertable('match_event', 'time', if_not_exists => TRUE);
CREATE UNIQUE INDEX IF NOT EXISTS idx_match_event_uniq ON match_event(time, id);
CREATE INDEX IF NOT EXISTS idx_match_event_match ON match_event(match_id, time DESC);
CREATE INDEX IF NOT EXISTS idx_match_event_player ON match_event(player_id, time DESC);
CREATE INDEX IF NOT EXISTS idx_match_event_type ON match_event(event_type);

-- =====================================================================
-- TRAINING SESSIONS
-- =====================================================================

CREATE TABLE IF NOT EXISTS training_session (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id     UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    team_id        UUID NOT NULL REFERENCES team(id) ON DELETE CASCADE,
    season_id      UUID REFERENCES season(id),
    title          VARCHAR(255),
    session_type   VARCHAR(50) NOT NULL DEFAULT 'team',  -- team|gym|recovery|match_prep
    focus_area     VARCHAR(100),
    started_at     TIMESTAMPTZ NOT NULL,
    duration_min   SMALLINT,
    rpe            SMALLINT,             -- 1..10 session RPE
    notes          TEXT,
    created_by     UUID REFERENCES staff(id),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_training_team ON training_session(team_id);
CREATE INDEX IF NOT EXISTS idx_training_start ON training_session(started_at);

-- Per-player training participation + GPS/load metrics
CREATE TABLE IF NOT EXISTS training_player (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id    UUID NOT NULL REFERENCES training_session(id) ON DELETE CASCADE,
    player_id     UUID NOT NULL REFERENCES player(id) ON DELETE CASCADE,
    duration_min  SMALLINT,
    rpe           SMALLINT,
    distance_m    NUMERIC(8,1),
    high_speed_m  NUMERIC(8,1),          -- meters >19.8 km/h
    sprint_m      NUMERIC(8,1),          -- meters >25.2 km/h
    max_speed_kph NUMERIC(6,2),
    avg_hr        NUMERIC(5,1),
    max_hr        NUMERIC(5,1),
    load          NUMERIC(8,2),          -- TRIMP / arbitrary load
    new_ss        NUMERIC(8,2),          -- session strain (RPE x min / 60)
    monotony      NUMERIC(6,3),
    strain        NUMERIC(8,2),
    UNIQUE (session_id, player_id)
);
CREATE INDEX IF NOT EXISTS idx_tp_player ON training_player(player_id);
CREATE INDEX IF NOT EXISTS idx_tp_session ON training_player(session_id);

-- GPS raw samples - Timescale hypertable
CREATE TABLE IF NOT EXISTS tracking_sample (
    time        TIMESTAMPTZ NOT NULL,
    id          UUID NOT NULL DEFAULT gen_random_uuid(),
    session_id  UUID REFERENCES training_session(id) ON DELETE CASCADE,
    match_id    UUID REFERENCES match(id) ON DELETE CASCADE,
    player_id   UUID NOT NULL REFERENCES player(id) ON DELETE CASCADE,
    lat         NUMERIC(9,6),
    lon         NUMERIC(9,6),
    x           NUMERIC(6,3),
    y           NUMERIC(6,3),
    speed_kph   NUMERIC(6,2),
    accel       NUMERIC(6,3),            -- m/s^2
    hr          SMALLINT,
    load        NUMERIC(8,2)
);
SELECT create_hypertable('tracking_sample', 'time', if_not_exists => TRUE);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tracking_uniq ON tracking_sample(time, id);
CREATE INDEX IF NOT EXISTS idx_tracking_player ON tracking_sample(player_id, time DESC);
CREATE INDEX IF NOT EXISTS idx_tracking_session ON tracking_sample(session_id, time DESC);

-- =====================================================================
-- FITNESS TESTS
-- =====================================================================

CREATE TABLE IF NOT EXISTS fitness_test_type (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id    UUID REFERENCES academy(id) ON DELETE CASCADE,
    name          VARCHAR(120) NOT NULL,   -- Yo-Yo IR1, 30m sprint, CMJ...
    unit          VARCHAR(30) NOT NULL,    -- level, meters, seconds, cm
    is_global     BOOLEAN NOT NULL DEFAULT FALSE,  -- shared benchmark
    reference_data JSONB                     -- age percentile tables
);

CREATE TABLE IF NOT EXISTS fitness_test (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id  UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    player_id   UUID NOT NULL REFERENCES player(id) ON DELETE CASCADE,
    test_type   UUID NOT NULL REFERENCES fitness_test_type(id),
    tested_at   DATE NOT NULL,
    value       NUMERIC(10,3) NOT NULL,
    percentile  NUMERIC(5,2),               -- vs age-group norm
    zscore      NUMERIC(6,3),
    tester      UUID REFERENCES staff(id),
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_fitness_player ON fitness_test(player_id, tested_at DESC);
CREATE INDEX IF NOT EXISTS idx_fitness_type ON fitness_test(test_type);

-- =====================================================================
-- INJURIES & MEDICAL
-- =====================================================================

CREATE TABLE IF NOT EXISTS injury (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id     UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    player_id      UUID NOT NULL REFERENCES player(id) ON DELETE CASCADE,
    diagnosis      VARCHAR(255) NOT NULL,
    body_location  VARCHAR(60),            -- hamstring, ankle, knee,...
    side           VARCHAR(10),            -- left|right|bilateral
    mechanism      VARCHAR(100),           -- non-contact|contact|overuse
    severity       VARCHAR(20),            -- minimal|minor|moderate|major|severe
    onset_date     DATE NOT NULL,
    return_date    DATE,
    days_lost      SMALLINT,
    is_recurrence  BOOLEAN NOT NULL DEFAULT FALSE,
    notes          TEXT,
    rtp_stage      SMALLINT NOT NULL DEFAULT 0,  -- 0 نشطة … 5 جاهز
    expected_return_date DATE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_injury_player ON injury(player_id);
CREATE INDEX IF NOT EXISTS idx_injury_date ON injury(onset_date);

-- قواعد بيانات قديمة أُنشئت قبل إضافة أعمدة RTP.
ALTER TABLE injury ADD COLUMN IF NOT EXISTS rtp_stage SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE injury ADD COLUMN IF NOT EXISTS expected_return_date DATE;

-- =====================================================================
-- REPORTING / EXPORTS
-- =====================================================================

CREATE TABLE IF NOT EXISTS report (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id   UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    player_id    UUID REFERENCES player(id) ON DELETE CASCADE,
    team_id      UUID REFERENCES team(id) ON DELETE CASCADE,
    type         VARCHAR(50) NOT NULL,      -- weekly|monthly|scouting|injury_risk|season
    period_start DATE,
    period_end   DATE,
    pdf_url      TEXT,
    json_data    JSONB NOT NULL DEFAULT '{}',
    generated_by UUID REFERENCES staff(id),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_report_player ON report(player_id);
CREATE INDEX IF NOT EXISTS idx_report_type ON report(type, created_at DESC);

-- =====================================================================
-- CCTV / IP CAMERAS (RTSP/ONVIF integration)
-- =====================================================================

CREATE TABLE IF NOT EXISTS camera (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id  UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    name        VARCHAR(150) NOT NULL,
    vendor      VARCHAR(30) NOT NULL DEFAULT 'generic_rtsp', -- hikvision|dahua|reolink|tplink|amcrest|sv3c|generic_rtsp
    host        VARCHAR(255) NOT NULL,
    port        SMALLINT NOT NULL DEFAULT 554,
    rtsp_url    TEXT,                     -- resolved stream URL
    rtsp_override TEXT,                   -- manual URL (bypasses builder)
    stream      VARCHAR(10) NOT NULL DEFAULT 'main',  -- main|sub
    placement   VARCHAR(30),              -- field_overview|field_side|goal_left|goal_right|training_area|gym
    username    TEXT,                     -- encrypted at rest (app layer)
    password_enc TEXT,                    -- encrypted at rest (app layer)
    go2rtc_name VARCHAR(100) UNIQUE,      -- stream name in the hub
    status      VARCHAR(20) NOT NULL DEFAULT 'offline',
    last_seen_at TIMESTAMPTZ,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_camera_academy ON camera(academy_id);

-- Video clips generated from camera feeds (event-tagged)
CREATE TABLE IF NOT EXISTS video_clip (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id  UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    camera_id   UUID REFERENCES camera(id) ON DELETE SET NULL,
    match_id    UUID REFERENCES match(id) ON DELETE SET NULL,
    training_session_id UUID REFERENCES training_session(id) ON DELETE SET NULL,
    title       VARCHAR(200) NOT NULL,
    clip_url    TEXT NOT NULL,            -- S3/MinIO object URL
    thumbnail_url TEXT,
    duration_sec SMALLINT,
    event_type  VARCHAR(50),              -- link back to match_event type
    tags_jsonb  JSONB NOT NULL DEFAULT '{}',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_clip_match ON video_clip(match_id);
CREATE INDEX IF NOT EXISTS idx_clip_camera ON video_clip(camera_id, created_at DESC);

-- =====================================================================
-- AUDIT LOG (compliance / GDPR)
-- =====================================================================

CREATE TABLE IF NOT EXISTS audit_log (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id  UUID,
    actor_id    UUID,
    actor_email VARCHAR(255),
    action      VARCHAR(120) NOT NULL,      -- create|read|update|delete|export
    resource    VARCHAR(120) NOT NULL,      -- player|match|medical...
    resource_id UUID,
    ip          INET,
    user_agent  TEXT,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_log(actor_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_resource ON audit_log(resource, resource_id);

-- Keep updated_at fresh via trigger
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_academy_upd ON academy;
CREATE TRIGGER trg_academy_upd BEFORE UPDATE ON academy
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_player_upd ON player;
CREATE TRIGGER trg_player_upd BEFORE UPDATE ON player
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_staff_upd ON staff;
CREATE TRIGGER trg_staff_upd BEFORE UPDATE ON staff
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
