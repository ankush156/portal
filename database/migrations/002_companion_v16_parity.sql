-- Additive parity for approved v16 block notes and reusable private templates.
BEGIN;
ALTER TABLE public.study_blocks ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.study_block_segments ADD COLUMN IF NOT EXISTS assignee_user_id INT REFERENCES public.users(user_id) ON DELETE SET NULL;
ALTER TABLE public.study_segment_progress ADD COLUMN IF NOT EXISTS subject_label VARCHAR(64), ADD COLUMN IF NOT EXISTS activity_type VARCHAR(32);
CREATE TABLE IF NOT EXISTS public.study_block_templates (
  template_id CHAR(36) PRIMARY KEY,
  plan_id CHAR(36) NOT NULL,
  user_id INT NOT NULL,
  title VARCHAR(255) NOT NULL,
  template JSONB NOT NULL CHECK(jsonb_typeof(template)='object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (plan_id,user_id) REFERENCES public.study_plan_members(plan_id,user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_study_templates_member ON public.study_block_templates(plan_id,user_id,updated_at DESC);
ALTER TABLE public.study_block_templates ENABLE ROW LEVEL SECURITY;
COMMIT;
