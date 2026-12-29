CREATE TABLE IF NOT EXISTS portal_active_login (
 user_id bigint PRIMARY KEY,
 sid text NOT NULL,
 issued timestamptz NOT NULL,
 revoked boolean NOT NULL DEFAULT false,
 checkpoint jsonb,
 saved_at timestamptz
);
ALTER TABLE portal_active_login ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON portal_active_login FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON portal_active_login FROM anon; END IF;
 IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON portal_active_login FROM authenticated; END IF;
END $$;
