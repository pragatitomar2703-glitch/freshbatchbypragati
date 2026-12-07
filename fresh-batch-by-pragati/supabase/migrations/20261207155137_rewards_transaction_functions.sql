-- Atomic, server-only Rewards Club operations.
-- The Edge Function authenticates and authorizes the staff user before invocation.
-- Browser roles cannot execute these functions directly.

CREATE OR REPLACE FUNCTION public.add_reward_stamp(
  p_member_id integer,
  p_purchase_amount numeric,
  p_bill_reference text,
  p_note text,
  p_staff_identity_id uuid,
  p_staff_email text,
  p_allow_repeat boolean DEFAULT false,
  p_min_purchase numeric DEFAULT 0
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
DECLARE
  v_member_identity uuid;
  v_active_count integer;
  v_recent_count integer;
BEGIN
  SELECT identity_id INTO v_member_identity
  FROM public.reward_members
  WHERE id = p_member_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found' USING ERRCODE = 'P0001', DETAIL = 'member_not_found';
  END IF;
  IF v_member_identity = p_staff_identity_id THEN
    RAISE EXCEPTION 'Staff cannot add stamps to their own card' USING ERRCODE = '42501', DETAIL = 'self_stamp';
  END IF;
  IF p_purchase_amount IS NULL OR p_purchase_amount <= 0 OR p_purchase_amount > 1000000 THEN
    RAISE EXCEPTION 'Enter a valid bill amount' USING ERRCODE = '22023', DETAIL = 'invalid_amount';
  END IF;
  IF p_purchase_amount < GREATEST(COALESCE(p_min_purchase, 0), 0) THEN
    RAISE EXCEPTION 'Purchase does not meet the minimum bill amount' USING ERRCODE = '22023', DETAIL = 'minimum_purchase';
  END IF;

  SELECT COUNT(*)::integer,
         COUNT(*) FILTER (WHERE created_at > now() - interval '60 seconds')::integer
  INTO v_active_count, v_recent_count
  FROM public.reward_stamps
  WHERE member_id = p_member_id
    AND redemption_id IS NULL
    AND voided_at IS NULL;

  IF v_active_count >= 6 THEN
    RAISE EXCEPTION 'This card is already complete. Redeem the reward before adding more stamps.'
      USING ERRCODE = 'P0001', DETAIL = 'card_complete';
  END IF;
  IF v_recent_count > 0 AND NOT COALESCE(p_allow_repeat, false) THEN
    RAISE EXCEPTION 'A stamp was added to this card less than a minute ago. If this is a separate purchase, confirm and try again.'
      USING ERRCODE = 'P0001', DETAIL = 'recent_stamp';
  END IF;

  INSERT INTO public.reward_stamps (
    member_id, purchase_amount, bill_reference, note, staff_identity_id, staff_email
  ) VALUES (
    p_member_id, p_purchase_amount, NULLIF(trim(p_bill_reference), ''),
    NULLIF(trim(p_note), ''), p_staff_identity_id, p_staff_email
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.redeem_reward_card(
  p_member_id integer,
  p_reward_note text,
  p_staff_identity_id uuid,
  p_staff_email text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
DECLARE
  v_member_identity uuid;
  v_stamp_ids integer[];
  v_redemption_id integer;
BEGIN
  SELECT identity_id INTO v_member_identity
  FROM public.reward_members
  WHERE id = p_member_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found' USING ERRCODE = 'P0001', DETAIL = 'member_not_found';
  END IF;
  IF v_member_identity = p_staff_identity_id THEN
    RAISE EXCEPTION 'Staff cannot redeem rewards on their own card' USING ERRCODE = '42501', DETAIL = 'self_redeem';
  END IF;

  SELECT array_agg(id ORDER BY created_at ASC, id ASC)
  INTO v_stamp_ids
  FROM (
    SELECT id, created_at
    FROM public.reward_stamps
    WHERE member_id = p_member_id
      AND redemption_id IS NULL
      AND voided_at IS NULL
    ORDER BY created_at ASC, id ASC
    LIMIT 6
  ) active;

  IF COALESCE(array_length(v_stamp_ids, 1), 0) < 6 THEN
    RAISE EXCEPTION 'This card needs 6 stamps before a reward can be redeemed'
      USING ERRCODE = 'P0001', DETAIL = 'insufficient_stamps';
  END IF;

  INSERT INTO public.reward_redemptions (member_id, reward_note, staff_identity_id, staff_email)
  VALUES (p_member_id, NULLIF(trim(p_reward_note), ''), p_staff_identity_id, p_staff_email)
  RETURNING id INTO v_redemption_id;

  UPDATE public.reward_stamps
  SET redemption_id = v_redemption_id
  WHERE id = ANY(v_stamp_ids);

  RETURN v_redemption_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.void_reward_stamp(
  p_stamp_id integer,
  p_staff_email text,
  p_reason text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
DECLARE
  v_member_id integer;
BEGIN
  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'Please give a reason for removing this stamp'
      USING ERRCODE = '22023', DETAIL = 'reason_required';
  END IF;

  UPDATE public.reward_stamps
  SET voided_at = now(),
      voided_by_email = p_staff_email,
      void_reason = left(trim(p_reason), 200)
  WHERE id = p_stamp_id
    AND voided_at IS NULL
    AND redemption_id IS NULL
  RETURNING member_id INTO v_member_id;

  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'Only active stamps that have not been redeemed can be removed'
      USING ERRCODE = 'P0001', DETAIL = 'stamp_not_removable';
  END IF;
  RETURN v_member_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.add_reward_stamp(integer, numeric, text, text, uuid, text, boolean, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.redeem_reward_card(integer, text, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.void_reward_stamp(integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_reward_stamp(integer, numeric, text, text, uuid, text, boolean, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.redeem_reward_card(integer, text, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.void_reward_stamp(integer, text, text) TO service_role;
