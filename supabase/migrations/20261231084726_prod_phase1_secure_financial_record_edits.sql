-- Owner-checked SECURITY DEFINER implementation for optimistic-concurrency bill/loan edits.
CREATE OR REPLACE FUNCTION public.edit_financial_record(
  p_kind text,
  p_row jsonb,
  p_expected jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  b public.bills%rowtype;
  be public.bills%rowtype;
  bn public.bills%rowtype;
  l public.loans%rowtype;
  le public.loans%rowtype;
  ln public.loans%rowtype;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_kind = 'bill' THEN
    bn := jsonb_populate_record(NULL::public.bills, p_row);
    be := jsonb_populate_record(NULL::public.bills, p_expected);
    IF bn.user_id IS DISTINCT FROM v_user THEN RAISE EXCEPTION 'Unauthorized'; END IF;
    SELECT * INTO b FROM public.bills WHERE id=bn.id AND user_id=v_user FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Bill not found'; END IF;
    IF b.status='paid' THEN RAISE EXCEPTION 'Paid bills cannot be edited'; END IF;
    IF ROW(b.name,b.amount,b.due_date,b.category_id,b.wallet_id,b.reminder_days_before)
       IS NOT DISTINCT FROM ROW(bn.name,bn.amount,bn.due_date,bn.category_id,bn.wallet_id,bn.reminder_days_before) THEN RETURN; END IF;
    IF ROW(b.name,b.amount,b.due_date,b.category_id,b.wallet_id,b.reminder_days_before)
       IS DISTINCT FROM ROW(be.name,be.amount,be.due_date,be.category_id,be.wallet_id,be.reminder_days_before) THEN
      RAISE EXCEPTION 'Bill changed on another device';
    END IF;
    UPDATE public.bills SET name=bn.name,amount=bn.amount,due_date=bn.due_date,
      category_id=bn.category_id,wallet_id=bn.wallet_id,reminder_days_before=bn.reminder_days_before
      WHERE id=bn.id AND user_id=v_user;
  ELSIF p_kind = 'loan' THEN
    ln := jsonb_populate_record(NULL::public.loans,p_row);
    le := jsonb_populate_record(NULL::public.loans,p_expected);
    IF ln.user_id IS DISTINCT FROM v_user THEN RAISE EXCEPTION 'Unauthorized'; END IF;
    SELECT * INTO l FROM public.loans WHERE id=ln.id AND user_id=v_user FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Loan not found'; END IF;
    IF ROW(l.name,l.counterparty,l.direction,l.total_amount,l.remaining_amount,l.due_date,l.wallet_id)
       IS NOT DISTINCT FROM ROW(ln.name,ln.counterparty,ln.direction,ln.total_amount,ln.remaining_amount,ln.due_date,ln.wallet_id) THEN RETURN; END IF;
    IF ROW(l.name,l.counterparty,l.direction,l.total_amount,l.remaining_amount,l.due_date,l.wallet_id)
       IS DISTINCT FROM ROW(le.name,le.counterparty,le.direction,le.total_amount,le.remaining_amount,le.due_date,le.wallet_id) THEN
      RAISE EXCEPTION 'Loan changed on another device';
    END IF;
    IF ln.total_amount < l.total_amount-l.remaining_amount
       OR ln.remaining_amount <> ln.total_amount-(l.total_amount-l.remaining_amount)
       OR ln.direction <> l.direction THEN
      RAISE EXCEPTION 'Invalid loan balance';
    END IF;
    UPDATE public.loans SET name=ln.name,counterparty=ln.counterparty,total_amount=ln.total_amount,
      remaining_amount=ln.remaining_amount,due_date=ln.due_date,wallet_id=ln.wallet_id
      WHERE id=ln.id AND user_id=v_user;
  ELSE
    RAISE EXCEPTION 'Unknown financial record';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.edit_financial_record(text,jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_financial_record(text,jsonb,jsonb) TO authenticated, service_role;
