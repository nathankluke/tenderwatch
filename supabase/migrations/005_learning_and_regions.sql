-- Project facts, ratings and the learned search profile. Safe to run more than once.
ALTER TABLE tenders ADD COLUMN IF NOT EXISTS facts jsonb NOT NULL DEFAULT '{}';  -- from TED
ALTER TABLE tenders ADD COLUMN IF NOT EXISTS analysis jsonb;                     -- read by Claude

ALTER TABLE tender_scores ADD COLUMN IF NOT EXISTS rank integer NOT NULL DEFAULT 0;  -- 0-100
ALTER TABLE tender_scores ADD COLUMN IF NOT EXISTS reason text;

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS search_profile text NOT NULL DEFAULT '';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS learned_at timestamptz;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS region_priority jsonb NOT NULL DEFAULT '{}';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS show_change_orders boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS tender_ratings (
  tender_id  uuid NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating     text NOT NULL CHECK (rating IN ('passt','spaeter','passt_nicht')),
  note       text,
  rated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tender_id, profile_id)
);
ALTER TABLE tender_ratings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users see own ratings" ON tender_ratings;
CREATE POLICY "Users see own ratings" ON tender_ratings
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

UPDATE tender_scores SET rank = score * 10 WHERE rank = 0;
