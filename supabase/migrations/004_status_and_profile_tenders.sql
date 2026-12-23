-- Allow the "bid" / "no_bid" statuses used by the UI, and track profile_tenders in the repo.
-- Safe to run more than once.
ALTER TABLE tender_status DROP CONSTRAINT IF EXISTS tender_status_status_check;
ALTER TABLE tender_status ADD CONSTRAINT tender_status_status_check
  CHECK (status IN ('interested','working_on','dismissed','bid','no_bid'));

CREATE TABLE IF NOT EXISTS profile_tenders (
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  tender_id  uuid NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  PRIMARY KEY (profile_id, tender_id)
);
ALTER TABLE profile_tenders ENABLE ROW LEVEL SECURITY;
