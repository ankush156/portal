BEGIN;
CREATE TABLE IF NOT EXISTS public.study_mock_devices (
  run_id CHAR(36) PRIMARY KEY REFERENCES public.study_segment_mock_runs(run_id) ON DELETE CASCADE,
  device_id UUID NOT NULL,
  refreshed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.study_mock_devices ENABLE ROW LEVEL SECURITY;
COMMIT;
