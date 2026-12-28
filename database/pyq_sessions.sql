CREATE TABLE IF NOT EXISTS pyq_sessions (
 id text PRIMARY KEY, user_id integer NOT NULL, paper text NOT NULL,
 section text NOT NULL, title text NOT NULL, return_path text NOT NULL,
 started timestamptz NOT NULL DEFAULT clock_timestamp(), deadline timestamptz NOT NULL,
 device text NOT NULL, lease_until timestamptz NOT NULL,
 questions jsonb NOT NULL, practice boolean NOT NULL,
 draft jsonb NOT NULL DEFAULT '{}', submitted timestamptz,
 result jsonb, answers jsonb,
 CHECK (submitted IS NULL OR (result IS NOT NULL AND answers IS NOT NULL AND NOT practice))
);
CREATE UNIQUE INDEX IF NOT EXISTS pyq_open_session ON pyq_sessions(user_id,paper,section) WHERE submitted IS NULL;
CREATE INDEX IF NOT EXISTS pyq_history ON pyq_sessions(user_id,submitted DESC);
CREATE TABLE IF NOT EXISTS pyq_section_minutes (
 organisation text, exam text, tier integer, subject text, minutes integer NOT NULL CHECK(minutes>0),
 PRIMARY KEY(organisation,exam,tier,subject)
);
ALTER TABLE pyq_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE pyq_section_minutes ENABLE ROW LEVEL SECURITY;
DO $roles$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON pyq_sessions, pyq_section_minutes FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON pyq_sessions, pyq_section_minutes FROM authenticated;
  END IF;
END $roles$;
INSERT INTO pyq_section_minutes
 SELECT 'SSC', exam, tier, subject, minutes FROM
 (VALUES ('CGL',1,15),('CHSL',1,15),('CPO',1,30)) v(exam,tier,minutes)
 CROSS JOIN unnest(ARRAY['Reasoning','General Awareness','Quantitative Aptitude','English']) as subjects(subject)
 UNION ALL SELECT 'SSC',exam,2,subject,minutes FROM (VALUES ('CGL'),('CHSL')) exams(exam)
 CROSS JOIN (VALUES ('Reasoning',30),('General Awareness',20),('Quantitative Aptitude',30),('English',40),('Computer Knowledge',15)) timing(subject,minutes)
 UNION ALL SELECT 'SSC','CPO',2,'English',120
 ON CONFLICT DO NOTHING;
ALTER TABLE pyq_sessions ADD COLUMN IF NOT EXISTS timing jsonb;
ALTER TABLE pyq_sessions ADD COLUMN IF NOT EXISTS start_key text;
CREATE UNIQUE INDEX IF NOT EXISTS pyq_start_key ON pyq_sessions(user_id,start_key) WHERE start_key IS NOT NULL;
