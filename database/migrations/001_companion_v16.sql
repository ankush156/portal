-- Companion v16 — additive PostgreSQL/Supabase schema proposal.
-- Source checked: ankush156/portal main tree ee2e080531fbe2a5b1bcf83e6e82eaa89799fa31.
-- Existing definitions: database/models.py. No existing business rows are recreated.
-- Staged migration: verify actual deployed schema and FastAPI role before applying.
-- Do not run in the production SQL editor until approved and backup/rollback reviewed.
BEGIN;

-- Existing plan/membership roles: preserve existing rows; add the approved Admin role.
ALTER TABLE public.study_plans DROP CONSTRAINT IF EXISTS study_plans_invite_role_check;
ALTER TABLE public.study_plans ADD CONSTRAINT study_plans_invite_role_check
  CHECK (invite_role IN ('editor','viewer','admin'));

ALTER TABLE public.study_plan_members DROP CONSTRAINT IF EXISTS study_plan_members_role_check;
ALTER TABLE public.study_plan_members ADD CONSTRAINT study_plan_members_role_check
  CHECK (role IN ('owner','admin','editor','viewer'));

-- 1. Repeating block source. Occurrence rows remain in existing study_blocks.
CREATE TABLE IF NOT EXISTS public.study_block_series (
  series_id CHAR(36) PRIMARY KEY,
  plan_id CHAR(36) NOT NULL REFERENCES public.study_plans(plan_id) ON DELETE CASCADE,
  created_by INT NOT NULL REFERENCES public.users(user_id),
  recurrence_rule JSONB NOT NULL CHECK (jsonb_typeof(recurrence_rule) = 'object'),
  block_template JSONB NOT NULL CHECK (jsonb_typeof(block_template) = 'object'),
  starts_on DATE NOT NULL,
  ends_on DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);
CREATE INDEX IF NOT EXISTS idx_study_block_series_plan ON public.study_block_series(plan_id);

-- Existing parent block: locks, recurrence identity and optimistic concurrency.
ALTER TABLE public.study_blocks
  ADD COLUMN IF NOT EXISTS locked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS locked_by INT REFERENCES public.users(user_id),
  ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS series_id CHAR(36) REFERENCES public.study_block_series(series_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS series_occurrence_date DATE,
  ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS uq_study_block_occurrence
  ON public.study_blocks(series_id, series_occurrence_date)
  WHERE series_id IS NOT NULL AND series_occurrence_date IS NOT NULL;

-- Existing segment: add activity types and durable links. Reuse question_config (TEXT JSON).
ALTER TABLE public.study_block_segments DROP CONSTRAINT IF EXISTS study_block_segments_mode_check;
ALTER TABLE public.study_block_segments ADD CONSTRAINT study_block_segments_mode_check
  CHECK (mode IN ('study','mock','break','analysis','custom'));
ALTER TABLE public.study_block_segments
  ADD COLUMN IF NOT EXISTS locked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS locked_by INT REFERENCES public.users(user_id),
  ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS subject_id INT REFERENCES public.subjects(subject_id),
  ADD COLUMN IF NOT EXISTS activity_type VARCHAR(32),
  ADD COLUMN IF NOT EXISTS linked_mock_segment_id CHAR(36)
    REFERENCES public.study_block_segments(segment_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS auto_link BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_study_active_segments ON public.study_block_segments(block_id,position) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_study_active_blocks ON public.study_blocks(plan_id,block_date) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_study_segment_linked_mock
  ON public.study_block_segments(linked_mock_segment_id);

-- 2. Per-user progress, separately from the shared schedule.
-- A collaborator never overwrites another member's progress or scores.
CREATE TABLE IF NOT EXISTS public.study_segment_progress (
  segment_id CHAR(36) NOT NULL REFERENCES public.study_block_segments(segment_id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  state VARCHAR(24) NOT NULL DEFAULT 'scheduled'
    CHECK (state IN ('scheduled','in_progress','completed','partial','skipped','rescheduled')),
  completion_percent SMALLINT NOT NULL DEFAULT 0 CHECK (completion_percent BETWEEN 0 AND 100),
  recorded_seconds INT NOT NULL DEFAULT 0 CHECK (recorded_seconds >= 0),
  active_since TIMESTAMPTZ,
  personal_notes TEXT,
  remarks TEXT,
  auto_partial BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (segment_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_study_segment_progress_user_state
  ON public.study_segment_progress(user_id,state);

-- 3. Resumable test run + immutable exam snapshot. Existing tests/test_questions,
-- test_attempts/test_attempt_answers remain canonical for paper and submitted results.
-- The snapshot (including any key) is server-only; never return keys during a live exam.
CREATE TABLE IF NOT EXISTS public.study_segment_mock_runs (
  run_id CHAR(36) PRIMARY KEY,
  segment_id CHAR(36) REFERENCES public.study_block_segments(segment_id) ON DELETE SET NULL,
  source_segment_id CHAR(36) NOT NULL, -- durable origin even if the scheduled segment is deleted
  user_id INT NOT NULL REFERENCES public.users(user_id),
  test_id CHAR(36) NOT NULL UNIQUE REFERENCES public.tests(test_id),
  attempt_id CHAR(36) UNIQUE REFERENCES public.test_attempts(attempt_id),
  run_status VARCHAR(20) NOT NULL DEFAULT 'in_progress'
    CHECK (run_status IN ('in_progress','submitted','expired','cancelled')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ,
  duration_seconds INT NOT NULL CHECK (duration_seconds > 0),
  config_snapshot JSONB NOT NULL CHECK (jsonb_typeof(config_snapshot) = 'object'),
  paper_snapshot JSONB NOT NULL CHECK (jsonb_typeof(paper_snapshot) = 'array'),
  answers_draft JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers_draft) = 'object'),
  current_index INT NOT NULL DEFAULT 0 CHECK (current_index >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (expires_at > started_at),
  CHECK (run_status <> 'submitted' OR (attempt_id IS NOT NULL AND submitted_at IS NOT NULL)),
  CHECK (segment_id IS NULL OR source_segment_id = segment_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_study_mock_one_active_run
  ON public.study_segment_mock_runs(segment_id,user_id)
  WHERE run_status = 'in_progress' AND segment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_study_mock_user_history
  ON public.study_segment_mock_runs(user_id,source_segment_id,started_at DESC);

-- 4. Unscheduled/backlog and explicit rescheduling source.
CREATE TABLE IF NOT EXISTS public.study_plan_backlog (
  backlog_id CHAR(36) PRIMARY KEY,
  plan_id CHAR(36) NOT NULL REFERENCES public.study_plans(plan_id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES public.users(user_id),
  source_segment_id CHAR(36) REFERENCES public.study_block_segments(segment_id) ON DELETE SET NULL,
  source_snapshot JSONB NOT NULL CHECK (jsonb_typeof(source_snapshot) = 'object'),
  title VARCHAR(255) NOT NULL,
  mode VARCHAR(16) NOT NULL CHECK (mode IN ('study','mock','break','analysis','custom')),
  duration_minutes INT NOT NULL CHECK (duration_minutes BETWEEN 1 AND 1440),
  origin_status VARCHAR(16) NOT NULL CHECK (origin_status IN ('manual','partial','skipped')),
  backlog_status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (backlog_status IN ('pending','rescheduled','dismissed')),
  rescheduled_segment_id CHAR(36) REFERENCES public.study_block_segments(segment_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_study_backlog_plan_user_status
  ON public.study_plan_backlog(plan_id,user_id,backlog_status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_study_backlog_pending_source
  ON public.study_plan_backlog(plan_id,user_id,source_segment_id)
  WHERE source_segment_id IS NOT NULL AND backlog_status='pending';

-- 5. Personal settings; no duplicated Global Calendar table.
CREATE TABLE IF NOT EXISTS public.study_user_preferences (
  user_id INT PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  calendar_settings JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(calendar_settings)='object'),
  calendar_filters JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(calendar_filters)='object'),
  schema_version INT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 6. Per-member, per-plan pin and visible-in-Global preferences.
CREATE TABLE IF NOT EXISTS public.study_plan_member_preferences (
  plan_id CHAR(36) NOT NULL,
  user_id INT NOT NULL,
  pinned_at TIMESTAMPTZ,
  show_in_global BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (plan_id,user_id),
  FOREIGN KEY (plan_id,user_id)
    REFERENCES public.study_plan_members(plan_id,user_id) ON DELETE CASCADE
);

-- 7. Versioned schedule transactions for conflict-safe undo and redo.
-- Immutable change snapshots include affected block and child IDs. No cross-user blind rollback.
CREATE TABLE IF NOT EXISTS public.study_plan_change_log (
  change_id CHAR(36) PRIMARY KEY,
  plan_id CHAR(36) NOT NULL REFERENCES public.study_plans(plan_id) ON DELETE CASCADE,
  actor_user_id INT REFERENCES public.users(user_id) ON DELETE SET NULL,
  operation VARCHAR(24) NOT NULL
    CHECK (operation IN ('create','update','delete','move','resize','copy','reschedule','series','lock','unlock','undo','redo')),
  before_snapshot JSONB,
  after_snapshot JSONB,
  expected_versions JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(expected_versions)='object'),
  reverses_change_id CHAR(36) REFERENCES public.study_plan_change_log(change_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_study_change_plan_actor_time
  ON public.study_plan_change_log(plan_id,actor_user_id,created_at DESC);

-- Default deny direct client access to new tables until explicit policies are designed.
-- FastAPI trusted server connection must be verified to have appropriate access;
-- never expose admin credentials, mock answer-key snapshots or other members' progress.
ALTER TABLE public.study_block_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_segment_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_segment_mock_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_plan_backlog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_plan_member_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_plan_change_log ENABLE ROW LEVEL SECURITY;

COMMIT;

-- POST-MIGRATION CODE REQUIREMENTS (not executed by DDL):
-- 1. database/companion.py UPDATE must UPSERT existing stable segment_id values,
--    using validated positions in a transaction; never DELETE all children on edit.
-- 2. routes/companion.py must authorize every operation, validate parent/child time,
--    check linked mock ownership/visibility, and resolve composed batches randomly.
-- 3. Mock start: Study Block start <= current plan time; no block-end cutoff.
--    Pending run resume/idempotency, snapshot marks/order/duration, prevent zero Q.
-- 4. Attempt submit: grade server-side from immutable run config and paper snapshot,
--    reuse canonical tests/attempts/answers, mark run submitted once.
-- 5. Validate live role checks, existing constraints, schema ownership/RLS and actual
--    presence of all five existing Companion tables before applying.
