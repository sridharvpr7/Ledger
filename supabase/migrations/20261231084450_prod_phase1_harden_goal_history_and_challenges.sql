-- Production-specific port of the Test-validated goal history and challenge RPC hardening.
-- Preflight on 2026-12-31: goal_transactions and authorization rows were empty.
-- The current main client already uses the RPC entry points below.

REVOKE INSERT, UPDATE, DELETE ON TABLE public.goal_transactions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.goal_transactions TO authenticated;

DROP FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric);
DROP FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric, boolean);
DROP FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric, boolean, text);

CREATE FUNCTION public.apply_goal_contribution(
  p_id uuid, p_user uuid, p_goal uuid, p_wallet uuid,
  p_amount numeric, p_allow_negative boolean, p_note text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := coalesce(auth.jwt() ->> 'role', nullif(current_setting('role', true), ''), '');
  g public.goals%rowtype;
  w public.wallets%rowtype;
  v_prev numeric;
  v_next numeric;
  v_receipt jsonb := jsonb_build_object('wallet', p_wallet, 'amount', p_amount);
BEGIN
  IF p_user IS NULL OR (v_role <> 'service_role' AND v_uid IS DISTINCT FROM p_user) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_id IS NULL OR p_goal IS NULL OR p_amount IS NULL
     OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'Invalid contribution';
  END IF;

  SELECT * INTO g FROM public.goals
  WHERE id = p_goal AND user_id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Goal not found'; END IF;

  IF g.contribution_receipts ? p_id::text THEN
    IF g.contribution_receipts -> p_id::text <> v_receipt THEN
      RAISE EXCEPTION 'Contribution ID already used';
    END IF;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.goal_transactions WHERE id = p_id) THEN
    RAISE EXCEPTION 'Contribution ID already used';
  END IF;

  IF p_wallet IS NOT NULL THEN
    SELECT * INTO w FROM public.wallets
    WHERE id = p_wallet AND user_id = p_user FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found'; END IF;
    IF w.type <> 'credit_card'
       AND (w.balance - p_amount) < 0
       AND NOT coalesce(p_allow_negative, false) THEN
      RAISE EXCEPTION 'Negative balance confirmation required for wallet %', w.id;
    END IF;
    UPDATE public.wallets SET balance = balance - p_amount
    WHERE id = p_wallet AND user_id = p_user;
  END IF;

  v_prev := coalesce(g.current_amount, 0);
  v_next := v_prev + p_amount;

  UPDATE public.goals
  SET current_amount = v_next,
      contribution_receipts = contribution_receipts || jsonb_build_object(p_id::text, v_receipt)
  WHERE id = p_goal AND user_id = p_user;

  INSERT INTO public.goal_transactions(
    id,user_id,goal_id,wallet_id,type,amount,note,previous_balance,new_balance,occurred_at
  ) VALUES (
    p_id,p_user,p_goal,p_wallet,'contribution',p_amount,
    nullif(trim(coalesce(p_note,'')),''),v_prev,v_next,now()
  );
END;
$function$;

CREATE FUNCTION public.apply_goal_contribution(
  p_id uuid,p_user uuid,p_goal uuid,p_wallet uuid,p_amount numeric,p_allow_negative boolean
) RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public, auth
AS $function$
BEGIN
  PERFORM public.apply_goal_contribution(p_id,p_user,p_goal,p_wallet,p_amount,p_allow_negative,NULL);
END;
$function$;

CREATE FUNCTION public.apply_goal_contribution(
  p_id uuid,p_user uuid,p_goal uuid,p_wallet uuid,p_amount numeric
) RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public, auth
AS $function$
BEGIN
  PERFORM public.apply_goal_contribution(p_id,p_user,p_goal,p_wallet,p_amount,false,NULL);
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_goal_contribution(uuid,uuid,uuid,uuid,numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.apply_goal_contribution(uuid,uuid,uuid,uuid,numeric,boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.apply_goal_contribution(uuid,uuid,uuid,uuid,numeric,boolean,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_goal_contribution(uuid,uuid,uuid,uuid,numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.apply_goal_contribution(uuid,uuid,uuid,uuid,numeric,boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.apply_goal_contribution(uuid,uuid,uuid,uuid,numeric,boolean,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_empty_goal(p_goal uuid,p_user uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := coalesce(auth.jwt() ->> 'role', nullif(current_setting('role', true), ''), '');
  g public.goals%rowtype;
BEGIN
  IF p_user IS NULL OR (v_role <> 'service_role' AND v_uid IS DISTINCT FROM p_user) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  SELECT * INTO g FROM public.goals
  WHERE id = p_goal AND user_id = p_user FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF g.current_amount <> 0 THEN RAISE EXCEPTION 'Funded goals cannot be deleted'; END IF;
  DELETE FROM public.goals WHERE id = p_goal AND user_id = p_user;
END;
$function$;
REVOKE ALL ON FUNCTION public.delete_empty_goal(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_empty_goal(uuid,uuid) TO authenticated, service_role;

ALTER FUNCTION public.apply_saving_challenge(uuid,jsonb) RENAME TO apply_saving_challenge_impl;
REVOKE ALL ON FUNCTION public.apply_saving_challenge_impl(uuid,jsonb) FROM PUBLIC, anon, authenticated, service_role;


-- Expand the private financial-payment authorization contract for challenge saves/undo.
ALTER TABLE expensa_private.financial_payment_authorizations
  DROP CONSTRAINT financial_payment_authorizations_record_kind_check;
ALTER TABLE expensa_private.financial_payment_authorizations
  ADD CONSTRAINT financial_payment_authorizations_record_kind_check
  CHECK (record_kind IN ('bill','loan','challenge'));

CREATE FUNCTION public.apply_saving_challenge(p_user uuid,p_action jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, expensa_private
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := coalesce(auth.jwt() ->> 'role', nullif(current_setting('role', true), ''), '');
  v_kind text := p_action ->> 'kind';
  v_op uuid;
  v_cid uuid;
  v_existing public.transactions%rowtype;
  v_result jsonb;
BEGIN
  IF p_user IS NULL OR (v_role <> 'service_role' AND v_uid IS DISTINCT FROM p_user) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF v_kind IN ('save','undo') THEN
    v_op := nullif(p_action ->> 'operationId','')::uuid;
    v_cid := nullif(p_action ->> 'id','')::uuid;
    IF v_op IS NULL OR v_cid IS NULL THEN RAISE EXCEPTION 'Operation ID required'; END IF;

    SELECT * INTO v_existing FROM public.transactions
    WHERE id = v_op AND user_id = p_user FOR UPDATE;
    IF FOUND AND (
      v_existing.financial_record_id IS DISTINCT FROM v_cid
      OR v_existing.financial_record_kind IS DISTINCT FROM 'challenge'
    ) THEN
      RAISE EXCEPTION 'Transaction ID already belongs to another financial record';
    END IF;

    INSERT INTO expensa_private.financial_payment_authorizations(
      transaction_id,user_id,record_id,record_kind,backend_pid,transaction_xid
    ) VALUES (v_op,p_user,v_cid,'challenge',pg_backend_pid(),txid_current());
  END IF;

  v_result := public.apply_saving_challenge_impl(p_user,p_action);

  IF v_op IS NOT NULL THEN
    DELETE FROM expensa_private.financial_payment_authorizations
    WHERE transaction_id = v_op AND user_id = p_user AND record_id = v_cid
      AND record_kind = 'challenge' AND backend_pid = pg_backend_pid()
      AND transaction_xid = txid_current();
  END IF;
  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_saving_challenge(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_saving_challenge(uuid,jsonb) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
