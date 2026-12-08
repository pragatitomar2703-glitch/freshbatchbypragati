-- =====================================================================
-- The Fresh Batch by Pragati — Rewards Club database schema (reference)
-- =====================================================================
--
-- This is a single-file snapshot of the full database schema, kept in the
-- repository for documentation and for setting up a plain PostgreSQL
-- database (version 14+) outside Netlify.
--
-- ON NETLIFY YOU DO NOT NEED TO RUN THIS FILE.
-- Netlify Database applies the migrations in netlify/database/migrations/
-- automatically on every deploy (production and Deploy Previews). Running
-- this file by hand against a Netlify database is not needed and is not
-- recommended — the migration history is the source of truth there.
--
-- Keep this file in sync: whenever a new migration is added under
-- netlify/database/migrations/, update this snapshot to match.
-- Current as of migration: 20261209010000_rewards_phone_otp
--
-- Every statement is idempotent (IF NOT EXISTS), so it is safe to re-run.
--
-- Tables
--   reward_members      one row per customer account (linked to Supabase Auth)
--   reward_redemptions  one row each time a completed 6-stamp card is redeemed
--   reward_stamps       stamp ledger; a stamp is "active" while redemption_id
--                       and voided_at are both NULL
-- =====================================================================

BEGIN;

-- Customers who joined the Rewards Club.
CREATE TABLE IF NOT EXISTS reward_members (
  id           SERIAL PRIMARY KEY,
  identity_id  TEXT NOT NULL UNIQUE,          -- Netlify Identity user id
  email        TEXT,                    -- optional legacy contact field; authentication uses SMS OTP
  full_name    TEXT NOT NULL,
  phone        TEXT NOT NULL UNIQUE,          -- one WhatsApp number per account
  member_code  TEXT NOT NULL UNIQUE,          -- shown at the counter, e.g. FB-7K3Q9P
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Rewards handed over by staff (closes a completed card).
CREATE TABLE IF NOT EXISTS reward_redemptions (
  id                 SERIAL PRIMARY KEY,
  member_id          INTEGER NOT NULL REFERENCES reward_members(id) ON DELETE CASCADE,
  reward_note        TEXT,
  staff_identity_id  TEXT NOT NULL,           -- who redeemed it
  staff_email        TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Stamp ledger. Rows are never deleted: redeemed stamps point at their
-- redemption, removed (voided) stamps keep who removed them and why.
CREATE TABLE IF NOT EXISTS reward_stamps (
  id                 SERIAL PRIMARY KEY,
  member_id          INTEGER NOT NULL REFERENCES reward_members(id) ON DELETE CASCADE,
  purchase_amount    NUMERIC(10, 2) NOT NULL CHECK (purchase_amount >= 0),
  bill_reference     TEXT,
  note               TEXT,
  staff_identity_id  TEXT NOT NULL,           -- who issued the stamp
  staff_email        TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  redemption_id      INTEGER REFERENCES reward_redemptions(id),
  voided_at          TIMESTAMPTZ,
  voided_by_email    TEXT,
  void_reason        TEXT
);

-- A bill can only earn one (non-voided) stamp.
CREATE UNIQUE INDEX IF NOT EXISTS reward_stamps_bill_reference_key
  ON reward_stamps (LOWER(bill_reference))
  WHERE bill_reference IS NOT NULL AND voided_at IS NULL;

CREATE INDEX IF NOT EXISTS reward_stamps_member_idx      ON reward_stamps (member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reward_stamps_created_idx     ON reward_stamps (created_at DESC);
CREATE INDEX IF NOT EXISTS reward_redemptions_member_idx ON reward_redemptions (member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reward_members_email_idx      ON reward_members (LOWER(email));

COMMIT;
