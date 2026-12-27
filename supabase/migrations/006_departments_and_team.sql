-- Departments per profile, shared profiles, and team work on projects. Safe to run more than once.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS departments jsonb NOT NULL DEFAULT '[]';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS digest_sent_at timestamptz;

-- Only the backend (service role) uses the new tables, so they have RLS without policies.
CREATE TABLE IF NOT EXISTS profile_members (
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email      text NOT NULL,
  name       text NOT NULL,
  role       text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, user_id)
);
ALTER TABLE profile_members ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_profile_members_user ON profile_members(user_id);

INSERT INTO profile_members (profile_id, user_id, email, name, role)
SELECT p.id, p.user_id, u.email, split_part(u.email, '@', 1), 'owner'
FROM profiles p JOIN auth.users u ON u.id = p.user_id
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS profile_invites (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  email      text NOT NULL,
  name       text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, email)
);
ALTER TABLE profile_invites ENABLE ROW LEVEL SECURITY;

-- A project now belongs to the profile (the team) instead of to a single user
UPDATE tender_status s SET profile_id = (
  SELECT p.id FROM profiles p WHERE p.user_id = s.user_id ORDER BY p.created_at LIMIT 1
) WHERE s.profile_id IS NULL;
ALTER TABLE tender_status DROP CONSTRAINT IF EXISTS tender_status_tender_id_user_id_key;
ALTER TABLE tender_status DROP CONSTRAINT IF EXISTS tender_status_profile_id_fkey;
ALTER TABLE tender_status ADD CONSTRAINT tender_status_profile_id_fkey
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS tender_status_tender_profile ON tender_status(tender_id, profile_id);
ALTER TABLE tender_status ADD COLUMN IF NOT EXISTS priority smallint CHECK (priority BETWEEN 1 AND 4);
ALTER TABLE tender_status ADD COLUMN IF NOT EXISTS vote_until date;

CREATE TABLE IF NOT EXISTS tender_assignees (
  tender_id  uuid NOT NULL,
  profile_id uuid NOT NULL,
  user_id    uuid NOT NULL,
  PRIMARY KEY (tender_id, profile_id, user_id),
  FOREIGN KEY (tender_id, profile_id) REFERENCES tender_status(tender_id, profile_id) ON DELETE CASCADE,
  FOREIGN KEY (profile_id, user_id) REFERENCES profile_members(profile_id, user_id) ON DELETE CASCADE
);
ALTER TABLE tender_assignees ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS tender_votes (
  tender_id  uuid NOT NULL,
  profile_id uuid NOT NULL,
  user_id    uuid NOT NULL,
  approve    boolean NOT NULL,
  comment    text,
  voted_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tender_id, profile_id, user_id),
  FOREIGN KEY (tender_id, profile_id) REFERENCES tender_status(tender_id, profile_id) ON DELETE CASCADE,
  FOREIGN KEY (profile_id, user_id) REFERENCES profile_members(profile_id, user_id) ON DELETE CASCADE
);
ALTER TABLE tender_votes ENABLE ROW LEVEL SECURITY;
