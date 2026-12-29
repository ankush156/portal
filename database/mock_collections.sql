-- Apply once in one transaction, before deploying the API.
SET LOCAL lock_timeout='5s';
CREATE TABLE mock_collections (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 subject_id integer NOT NULL REFERENCES subjects(subject_id),
 owner_id integer NOT NULL REFERENCES users(user_id),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX active_mock_subject ON mock_collections(owner_id,subject_id) WHERE active;
CREATE TABLE mock_collection_members (
 collection_id text REFERENCES mock_collections(id),
 user_id integer REFERENCES users(user_id),
 role text NOT NULL CHECK(role IN ('admin','member','removed','left')),
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(collection_id,user_id)
);
CREATE INDEX mock_by_member ON mock_collection_members(user_id);
CREATE TABLE mock_collection_invites (
 collection_id text REFERENCES mock_collections(id),
 kind text CHECK(kind IN ('direct','approval')),
 token_hash text UNIQUE NOT NULL,
 created_by integer NOT NULL REFERENCES users(user_id),
 issued_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(collection_id,kind)
);
CREATE TABLE mock_collection_requests (
 collection_id text REFERENCES mock_collections(id),
 user_id integer REFERENCES users(user_id),
 requested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(collection_id,user_id)
);
ALTER TABLE mock_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE mock_collection_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE mock_collection_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE mock_collection_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mock_collections,mock_collection_members,mock_collection_invites,mock_collection_requests FROM anon,authenticated;
ALTER TABLE mock_tests ADD COLUMN collection_id text REFERENCES mock_collections(id);
ALTER TABLE tests ADD COLUMN mock_runner_id integer REFERENCES users(user_id), ADD COLUMN mock_in_progress boolean NOT NULL DEFAULT false;
INSERT INTO mock_collections(owner_id,subject_id) SELECT DISTINCT user_id,subject_id FROM mock_tests;
UPDATE mock_tests m SET collection_id=c.id FROM mock_collections c WHERE c.owner_id=m.user_id AND c.subject_id=m.subject_id;
CREATE INDEX mock_by_collection ON mock_tests(collection_id);
-- Keep uploads from older workers and import tools private to their owner.
CREATE FUNCTION mock_destination() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.collection_id IS NULL THEN
  INSERT INTO mock_collections(owner_id,subject_id) VALUES(NEW.user_id,NEW.subject_id)
  ON CONFLICT(owner_id,subject_id) WHERE active DO UPDATE SET active=true RETURNING id INTO NEW.collection_id;
 END IF;
 IF NOT EXISTS (SELECT FROM mock_collections WHERE id=NEW.collection_id AND owner_id=NEW.user_id AND subject_id=NEW.subject_id AND active) THEN
  RAISE EXCEPTION 'Invalid mock destination';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER mock_destination_trigger BEFORE INSERT ON mock_tests FOR EACH ROW EXECUTE FUNCTION mock_destination();
ALTER TABLE mock_tests ALTER COLUMN collection_id SET NOT NULL;
