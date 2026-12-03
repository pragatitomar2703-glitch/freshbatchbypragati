-- =====================================================================
-- The Fresh Batch by Pragati — SAMPLE DATA (local development / demos only)
-- =====================================================================
--
-- Adds three fictional Rewards Club members with stamps, one removed stamp
-- and one redeemed reward, so the staff dashboard and member cards have
-- something to show on a fresh database.
--
-- !! NEVER run this against the production database. !!
-- It refuses to run if the database already contains any real member
-- (an identity_id that does not start with "sample-").
--
-- The sample members are not real Netlify Identity users, so nobody can sign
-- in as them. Staff can find them on /admin (search "sample" or "FB-SAMPL").
--
-- Run (after the schema exists — see docs/DATABASE.md):
--   psql "$DATABASE_URL" -f database/seed.sql
-- Safe to re-run: existing sample rows are left as they are.
--
-- Remove all sample data again:
--   DELETE FROM reward_members WHERE identity_id LIKE 'sample-%';
--   (stamps and redemptions are removed with their member)
-- =====================================================================

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM reward_members WHERE identity_id NOT LIKE 'sample-%') THEN
    RAISE EXCEPTION 'Refusing to load sample data: this database already has real Rewards Club members.';
  END IF;
END $$;

-- Members (phone numbers use the reserved 9100000000xx range; codes are fixed so they're easy to find)
INSERT INTO reward_members (identity_id, email, full_name, phone, member_code, created_at)
VALUES
  ('sample-0001', 'asha.sample@example.com',  'Asha Sample',  '919100000001', 'FB-SAMPL1', NOW() - INTERVAL '40 days'),
  ('sample-0002', 'rohan.sample@example.com', 'Rohan Sample', '919100000002', 'FB-SAMPL2', NOW() - INTERVAL '20 days'),
  ('sample-0003', 'meera.sample@example.com', 'Meera Sample', '919100000003', 'FB-SAMPL3', NOW() - INTERVAL '2 days')
ON CONFLICT DO NOTHING;

-- Asha: completed a card and redeemed it, then started a new one (2 active stamps).
INSERT INTO reward_redemptions (member_id, reward_note, staff_identity_id, staff_email, created_at)
SELECT m.id, 'SAMPLE: free cinnamon roll', 'sample-staff', 'staff.sample@example.com', NOW() - INTERVAL '10 days'
FROM reward_members m
WHERE m.identity_id = 'sample-0001'
  AND NOT EXISTS (SELECT 1 FROM reward_redemptions r WHERE r.member_id = m.id AND r.reward_note = 'SAMPLE: free cinnamon roll');

INSERT INTO reward_stamps (member_id, purchase_amount, bill_reference, note, staff_identity_id, staff_email, created_at, redemption_id)
SELECT m.id, s.amount, s.bill, s.note, 'sample-staff', 'staff.sample@example.com', NOW() - s.ago,
       CASE WHEN s.redeemed THEN (SELECT r.id FROM reward_redemptions r WHERE r.member_id = m.id AND r.reward_note = 'SAMPLE: free cinnamon roll') END
FROM reward_members m
CROSS JOIN (VALUES
  (160.00, 'SAMPLE-A-01', NULL,              INTERVAL '38 days', TRUE),
  (220.00, 'SAMPLE-A-02', NULL,              INTERVAL '33 days', TRUE),
  (340.00, 'SAMPLE-A-03', 'Cheesecake + coffee', INTERVAL '28 days', TRUE),
  (150.00, 'SAMPLE-A-04', NULL,              INTERVAL '22 days', TRUE),
  (190.00, 'SAMPLE-A-05', NULL,              INTERVAL '16 days', TRUE),
  (280.00, 'SAMPLE-A-06', NULL,              INTERVAL '12 days', TRUE),
  (140.00, 'SAMPLE-A-07', NULL,              INTERVAL '6 days',  FALSE),
  (360.00, 'SAMPLE-A-08', 'Weekend order',   INTERVAL '1 day',   FALSE)
) AS s(amount, bill, note, ago, redeemed)
WHERE m.identity_id = 'sample-0001'
  AND NOT EXISTS (SELECT 1 FROM reward_stamps x WHERE x.bill_reference = s.bill);

-- Rohan: 5 active stamps (one away from a reward) and one removed by mistake.
INSERT INTO reward_stamps (member_id, purchase_amount, bill_reference, staff_identity_id, staff_email, created_at)
SELECT m.id, s.amount, s.bill, 'sample-staff', 'staff.sample@example.com', NOW() - s.ago
FROM reward_members m
CROSS JOIN (VALUES
  (180.00, 'SAMPLE-R-01', INTERVAL '19 days'),
  (220.00, 'SAMPLE-R-02', INTERVAL '15 days'),
  (160.00, 'SAMPLE-R-03', INTERVAL '11 days'),
  (150.00, 'SAMPLE-R-04', INTERVAL '7 days'),
  (190.00, 'SAMPLE-R-05', INTERVAL '3 days'),
  (190.00, 'SAMPLE-R-05-DUP', INTERVAL '3 days')
) AS s(amount, bill, ago)
WHERE m.identity_id = 'sample-0002'
  AND NOT EXISTS (SELECT 1 FROM reward_stamps x WHERE x.bill_reference = s.bill);

UPDATE reward_stamps
SET voided_at = created_at + INTERVAL '2 minutes',
    voided_by_email = 'admin.sample@example.com',
    void_reason = 'SAMPLE: double tap, same bill entered twice'
WHERE bill_reference = 'SAMPLE-R-05-DUP' AND voided_at IS NULL;

-- Meera has just joined: empty card, no stamps.

COMMIT;
