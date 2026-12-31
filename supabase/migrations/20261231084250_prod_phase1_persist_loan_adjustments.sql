-- Production-specific atomic loan adjustment RPC.
-- The Production loan_transactions table was empty at preflight.
-- Replace the prior principal-only guard so negative principal deltas are
-- permitted only for explicit adjustment history rows.
ALTER TABLE public.loan_transactions
  DROP CONSTRAINT IF EXISTS loan_transactions_principal_amount_check;
ALTER TABLE public.loan_transactions
  ADD CONSTRAINT loan_transactions_principal_amount_check
  CHECK (principal_amount >= 0 OR tx_type = 'adjustment') NOT VALID;
ALTER TABLE public.loan_transactions
  VALIDATE CONSTRAINT loan_transactions_principal_amount_check;

CREATE OR REPLACE FUNCTION public.apply_loan_adjustment(
  p_id uuid,
  p_loan uuid,
  p_tx_type text,
  p_amount numeric,
  p_description text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_loan public.loans%rowtype;
  v_delta numeric;
  v_abs numeric;
  v_remaining numeric;
  v_existing public.loan_transactions%rowtype;
BEGIN
  IF v_user IS NULL OR p_id IS NULL OR p_loan IS NULL
     OR p_tx_type IS NULL OR p_tx_type NOT IN ('interest','adjustment')
     OR p_amount IS NULL OR p_amount = 'NaN'::numeric
     OR abs(p_amount) > 999999999999.99
     OR round(p_amount,2) <> p_amount
     OR p_amount = 0
     OR (p_tx_type = 'interest' AND p_amount < 0) THEN
    RAISE EXCEPTION 'Invalid loan adjustment';
  END IF;

  SELECT * INTO v_loan FROM public.loans
    WHERE id=p_loan AND user_id=v_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Loan not found'; END IF;

  SELECT * INTO v_existing FROM public.loan_transactions
    WHERE id=p_id AND user_id=v_user FOR UPDATE;
  IF FOUND THEN
    IF v_existing.loan_id IS DISTINCT FROM p_loan
       OR v_existing.tx_type IS DISTINCT FROM p_tx_type
       OR v_existing.amount IS DISTINCT FROM abs(p_amount)
       OR v_existing.principal_amount IS DISTINCT FROM
          (CASE WHEN p_tx_type='adjustment' THEN p_amount ELSE 0 END)
       OR v_existing.interest_amount IS DISTINCT FROM
          (CASE WHEN p_tx_type='interest' THEN p_amount ELSE 0 END) THEN
      RAISE EXCEPTION 'Adjustment ID already exists with different values';
    END IF;
    RETURN;
  END IF;

  v_delta := p_amount;
  v_abs := abs(p_amount);
  v_remaining := round(v_loan.remaining_amount + v_delta,2);
  IF v_remaining < 0 THEN
    RAISE EXCEPTION 'Adjustment cannot reduce the remaining balance below zero';
  END IF;

  UPDATE public.loans SET remaining_amount=v_remaining
    WHERE id=p_loan AND user_id=v_user;

  INSERT INTO public.loan_transactions(
    id,user_id,loan_id,wallet_id,tx_type,amount,principal_amount,
    interest_amount,remaining_balance,description,occurred_at
  ) VALUES (
    p_id,v_user,p_loan,NULL,p_tx_type,v_abs,
    CASE WHEN p_tx_type='adjustment' THEN p_amount ELSE 0 END,
    CASE WHEN p_tx_type='interest' THEN p_amount ELSE 0 END,
    v_remaining,NULLIF(btrim(coalesce(p_description,'')),''),
    statement_timestamp()
  );
END;
$function$;

-- This RPC requires an authenticated owner JWT. Service-role access is not
-- granted because the function derives ownership exclusively from auth.uid().
REVOKE ALL ON FUNCTION public.apply_loan_adjustment(uuid,uuid,text,numeric,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.apply_loan_adjustment(uuid,uuid,text,numeric,text)
  TO authenticated;
