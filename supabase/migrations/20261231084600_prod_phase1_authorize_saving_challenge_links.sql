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
