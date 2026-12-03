-- Rewards Club: members, stamp ledger and redemptions.

CREATE TABLE reward_members (
  id SERIAL PRIMARY KEY,
  identity_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  member_code TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE reward_redemptions (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES reward_members(id) ON DELETE CASCADE,
  reward_note TEXT,
  staff_identity_id TEXT NOT NULL,
  staff_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE reward_stamps (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES reward_members(id) ON DELETE CASCADE,
  purchase_amount NUMERIC(10, 2) NOT NULL CHECK (purchase_amount >= 0),
  bill_reference TEXT,
  note TEXT,
  staff_identity_id TEXT NOT NULL,
  staff_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  redemption_id INTEGER REFERENCES reward_redemptions(id),
  voided_at TIMESTAMPTZ,
  voided_by_email TEXT,
  void_reason TEXT
);

-- A bill can only earn one (non-voided) stamp.
CREATE UNIQUE INDEX reward_stamps_bill_reference_key
  ON reward_stamps (LOWER(bill_reference))
  WHERE bill_reference IS NOT NULL AND voided_at IS NULL;

CREATE INDEX reward_stamps_member_idx ON reward_stamps (member_id, created_at DESC);
CREATE INDEX reward_stamps_created_idx ON reward_stamps (created_at DESC);
CREATE INDEX reward_redemptions_member_idx ON reward_redemptions (member_id, created_at DESC);
CREATE INDEX reward_members_email_idx ON reward_members (LOWER(email));
