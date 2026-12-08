-- Phone OTP Rewards Club: email is optional because customers authenticate with verified mobile numbers.
ALTER TABLE public.reward_members
  ALTER COLUMN email DROP NOT NULL;

COMMENT ON COLUMN public.reward_members.email IS
  'Optional legacy contact field. Rewards Club authentication uses verified Supabase phone OTP.';
