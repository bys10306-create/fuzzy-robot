-- =====================================================================
-- 02_analysis.sql — Recorded-video analysis pipeline (Phase 1)
--
-- Additive migration on top of 01_schema.sql. It is safe to re-run.
-- Runs automatically on first container start because it lives in
-- /docker-entrypoint-initdb.d. A proper migration runner is added later.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Analysis jobs: one row per uploaded / referenced video
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS analysis_job (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academy_id          UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
    camera_id           UUID REFERENCES camera(id) ON DELETE SET NULL,
    team_id             UUID REFERENCES team(id) ON DELETE SET NULL,
    match_id            UUID REFERENCES match(id) ON DELETE SET NULL,
    training_session_id UUID REFERENCES training_session(id) ON DELETE SET NULL,

    video_key           TEXT NOT NULL,             -- MinIO object key or local path
    original_filename   VARCHAR(255),
    source_kind         VARCHAR(20) NOT NULL DEFAULT 'upload'
                        CHECK (source_kind IN ('upload', 'local', 'live')),

    status              VARCHAR(20) NOT NULL DEFAULT 'queued'
                        CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled')),
    progress            SMALLINT NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
    error               TEXT,

    result_jsonb        JSONB,                     -- VisionSessionResult
    warnings_jsonb      JSONB NOT NULL DEFAULT '[]'::jsonb,

    requested_by        UUID REFERENCES staff(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at          TIMESTAMPTZ,
    finished_at         TIMESTAMPTZ,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Existing databases created before updated_at was added.
ALTER TABLE analysis_job
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_analysis_job_academy
    ON analysis_job(academy_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analysis_job_status
    ON analysis_job(status) WHERE status IN ('queued', 'running');

-- ---------------------------------------------------------------------
-- Track -> real player mapping (manual first, jersey OCR suggests)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS session_track (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    analysis_job_id     UUID NOT NULL REFERENCES analysis_job(id) ON DELETE CASCADE,
    track_id            INTEGER NOT NULL CHECK (track_id >= 0),

    player_id           UUID REFERENCES player(id) ON DELETE SET NULL,
    jersey_number_detected SMALLINT CHECK (jersey_number_detected BETWEEN 0 AND 99),
    jersey_confidence   NUMERIC(4,3) CHECK (jersey_confidence BETWEEN 0 AND 1),
    mapping_source      VARCHAR(20) NOT NULL DEFAULT 'manual'
                        CHECK (mapping_source IN ('manual', 'ocr', 'import')),

    assigned_by         UUID REFERENCES staff(id) ON DELETE SET NULL,
    assigned_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (analysis_job_id, track_id)
);

CREATE INDEX IF NOT EXISTS idx_session_track_player
    ON session_track(player_id) WHERE player_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- Clips: attach generated highlight candidates to a player + job
-- ---------------------------------------------------------------------
ALTER TABLE video_clip
    ADD COLUMN IF NOT EXISTS analysis_job_id UUID
        REFERENCES analysis_job(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS player_id UUID
        REFERENCES player(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS track_id INTEGER,
    ADD COLUMN IF NOT EXISTS start_sec NUMERIC(10,3),
    ADD COLUMN IF NOT EXISTS end_sec NUMERIC(10,3),
    ADD COLUMN IF NOT EXISTS confidence NUMERIC(4,3),
    ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'candidate';

-- Keep status constrained without failing if the constraint already exists.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'video_clip_status_check'
    ) THEN
        ALTER TABLE video_clip
            ADD CONSTRAINT video_clip_status_check
            CHECK (status IN ('candidate', 'approved', 'rejected'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_clip_player
    ON video_clip(player_id, created_at DESC) WHERE player_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_clip_analysis_job
    ON video_clip(analysis_job_id) WHERE analysis_job_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- Minimal migration bookkeeping (replaced by a runner in Phase 2)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS schema_migrations (
    version     VARCHAR(50) PRIMARY KEY,
    applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO schema_migrations (version)
VALUES ('02_analysis')
ON CONFLICT (version) DO NOTHING;
