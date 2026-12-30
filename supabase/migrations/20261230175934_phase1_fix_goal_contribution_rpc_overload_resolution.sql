-- Eliminate overloaded-call ambiguity: each public signature must have a
-- distinct required argument count. The five-argument legacy entry point
-- remains compatible and delegates to the six-argument guarded implementation.
DROP FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric);
DROP FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric, boolean);
DROP FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric, boolean, text);

CREATE FUNCTION public.apply_goal_contribution(
  p_id uuid, p_user uuid, p_goal uuid, p_wallet uuid, p_amount numeric, p_allow_negative boolean
) RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_claim text := nullif(current_setting('request.jwt.claim.sub', true), '');
  g public.goals%rowtype;
  w public.wallets%rowtype;
  receipt jsonb := jsonb_build_object('wallet', p_wallet, 'amount', p_amount);
BEGIN
  IF p_user IS NULL OR (v_claim IS NOT NULL AND v_claim::uuid IS DISTINCT FROM p_user) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_id IS NULL OR p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'Invalid contribution';
  END IF;
  SELECT * INTO g FROM public.goals WHERE id = p_goal AND user_id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Goal not found'; END IF;
  IF g.contribution_receipts ? p_id::text THEN
    IF g.contribution_receipts->p_id::text <> receipt THEN RAISE EXCEPTION 'Contribution ID already used'; END IF;
    RETURN;
  END IF;
  IF p_wallet IS NOT NULL THEN
    SELECT * INTO w FROM public.wallets WHERE id = p_wallet AND user_id = p_user FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found'; END IF;
    IF w.type <> 'credit_card' AND (w.balance - p_amount) < 0 AND NOT coalesce(p_allow_negative, false) THEN
      RAISE EXCEPTION 'Negative balance confirmation required for wallet %', w.id;
    END IF;
    UPDATE public.wallets SET balance = balance - p_amount WHERE id = p_wallet AND user_id = p_user;
  END IF;
  UPDATE public.goals SET current_amount = current_amount + p_amount,
    contribution_receipts = contribution_receipts || jsonb_build_object(p_id::text, receipt)
    WHERE id = p_goal AND user_id = p_user;
END;
$function$;

CREATE FUNCTION public.apply_goal_contribution(
  p_id uuid, p_user uuid, p_goal uuid, p_wallet uuid, p_amount numeric, p_allow_negative boolean, p_note text
) RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_claim text := nullif(current_setting('request.jwt.claim.sub', true), '');
  g public.goals%rowtype;
  w public.wallets%rowtype;
  v_prev numeric;
  v_next numeric;
  receipt jsonb := jsonb_build_object('wallet',p_wallet,'amount',p_amount);
BEGIN
  IF p_user IS NULL OR (v_claim IS NOT NULL AND v_claim::uuid IS DISTINCT FROM p_user) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_id IS NULL OR p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount,2) THEN
    RAISE EXCEPTION 'Invalid contribution';
  END IF;
  SELECT * INTO g FROM public.goals WHERE id=p_goal AND user_id=p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Goal not found'; END IF;
  IF g.contribution_receipts ? p_id::text THEN
    IF g.contribution_receipts->p_id::text <> receipt THEN RAISE EXCEPTION 'Contribution ID already used'; END IF;
    RETURN;
  END IF;
  IF p_wallet IS NOT NULL THEN
    SELECT * INTO w FROM public.wallets WHERE id=p_wallet AND user_id=p_user FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found'; END IF;
    IF w.type <> 'credit_card' AND (w.balance-p_amount)<0 AND NOT coalesce(p_allow_negative,false) THEN
      RAISE EXCEPTION 'Negative balance confirmation required for wallet %',w.id;
    END IF;
    UPDATE public.wallets SET balance=balance-p_amount WHERE id=p_wallet AND user_id=p_user;
  END IF;
  v_prev:=coalesce(g.current_amount,0);
  v_next:=v_prev+p_amount;
  UPDATE public.goals SET current_amount=v_next,
    contribution_receipts=contribution_receipts || jsonb_build_object(p_id::text,receipt)
    WHERE id=p_goal AND user_id=p_user;
  INSERT INTO public.goal_transactions(id,user_id,goal_id,wallet_id,type,amount,note,previous_balance,new_balance,occurred_at)
  VALUES(p_id,p_user,p_goal,p_wallet,'contribution',p_amount,nullif(trim(coalesce(p_note,'')),''),v_prev,v_next,now())
  ON CONFLICT(id) DO NOTHING;
END;
$function$;

CREATE FUNCTION public.apply_goal_contribution(
  p_id uuid, p_user uuid, p_goal uuid, p_wallet uuid, p_amount numeric
) RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
BEGIN
  PERFORM public.apply_goal_contribution(p_id, p_user, p_goal, p_wallet, p_amount, false);
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric, boolean, text) TO authenticated, service_role;

COMMENT ON FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric)
  IS 'Legacy compatibility overload delegates to the guarded six-argument RPC; negative-balance protection is always enforced.';
