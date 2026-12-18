ALTER TABLE "user"
  ADD COLUMN IF NOT EXISTS referral_code TEXT,
  ADD COLUMN IF NOT EXISTS aadhaar_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS aadhaar_verified_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS user_referral_code_unique
  ON "user" (referral_code) WHERE referral_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS referral_attributions (
  referred_user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  referrer_user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  referral_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_aadhaar'
    CHECK (status IN ('pending_aadhaar', 'rewarded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  rewarded_at TIMESTAMPTZ,
  CHECK (referred_user_id <> referrer_user_id)
);

CREATE TABLE IF NOT EXISTS reward_points_ledger (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  points INTEGER NOT NULL CHECK (points > 0),
  reason TEXT NOT NULL,
  event_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, event_key)
);

CREATE INDEX IF NOT EXISTS referral_attributions_referrer_idx
  ON referral_attributions (referrer_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS reward_points_ledger_user_idx
  ON reward_points_ledger (user_id, created_at DESC);
