-- Phone-only Rewards Club accounts do not collect customer email addresses.
-- Staff accounts continue to use Supabase Auth email/password separately.
ALTER TABLE public.reward_members ALTER COLUMN email DROP NOT NULL;
