-- Keep the legacy nine-argument RPC compatible but route it through the
-- guarded ten-argument implementation with overdraft consent disabled.
-- Remove defaults from the ten-argument signature so named RPC calls resolve
-- deterministically to either the legacy or current overload.
DROP FUNCTION public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text);
DROP FUNCTION public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text, boolean);

CREATE FUNCTION public.confirm_telegram_receipt(
  p_receipt_id uuid,
  p_user_id uuid,
  p_telegram_user_id bigint,
  p_wallet_id uuid,
  p_category_id uuid,
  p_merchant text,
  p_amount numeric,
  p_date date,
  p_memo text,
  p_allow_negative boolean
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, public
AS $function$
DECLARE
  v_receipt public.telegram_pending_receipts%rowtype;
  v_wallet public.wallets%rowtype;
  v_category_id uuid;
  v_amount numeric;
  v_merchant text;
  v_date date;
  v_transaction_id uuid;
  v_suggested_category text;
BEGIN
  IF (SELECT auth.jwt() ->> 'role') IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

  SELECT *
  INTO v_receipt
  FROM public.telegram_pending_receipts
  WHERE id = p_receipt_id
    AND user_id = p_user_id
    AND (
      (p_telegram_user_id IS NOT NULL AND telegram_user_id = p_telegram_user_id AND source = 'telegram')
      OR
      (p_telegram_user_id IS NULL AND telegram_user_id IS NULL AND source IN ('web', 'android'))
    )
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Receipt not found'; END IF;

  IF v_receipt.status = 'confirmed' AND v_receipt.transaction_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'already_confirmed', true,
      'transaction_id', v_receipt.transaction_id
    );
  END IF;

  IF v_receipt.status NOT IN ('pending', 'editing') THEN
    RAISE EXCEPTION 'Receipt is not confirmable';
  END IF;

  IF v_receipt.expires_at IS NOT NULL AND v_receipt.expires_at <= now() THEN
    RAISE EXCEPTION 'Receipt expired';
  END IF;

  v_amount := COALESCE(v_amount, NULLIF(v_receipt.extracted_data->>'amount', '')::numeric);
  -- Use the caller-supplied amount when present; otherwise use the extraction.
  v_amount := COALESCE(p_amount, NULLIF(v_receipt.extracted_data->>'amount', '')::numeric);

  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 999999999999.99 OR v_amount <> round(v_amount, 2) THEN
    RAISE EXCEPTION 'Invalid receipt amount';
  END IF;

  v_merchant := COALESCE(
    NULLIF(trim(p_merchant), ''),
    NULLIF(trim(v_receipt.extracted_data->>'merchant'), ''),
    'Receipt Expense'
  );

  v_date := COALESCE(
    p_date,
    NULLIF(v_receipt.extracted_data->>'date', '')::date,
    CURRENT_DATE
  );

  IF p_wallet_id IS NOT NULL THEN
    SELECT * INTO v_wallet
    FROM public.wallets
    WHERE id = p_wallet_id AND user_id = p_user_id
    FOR UPDATE;
  ELSE
    SELECT * INTO v_wallet
    FROM public.wallets
    WHERE user_id = p_user_id
    ORDER BY sort_order, created_at
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found'; END IF;

  IF v_wallet.type <> 'credit_card'
     AND (v_wallet.balance - v_amount) < 0
     AND NOT COALESCE(p_allow_negative, false) THEN
    RAISE EXCEPTION 'Negative balance confirmation required';
  END IF;

  v_suggested_category := NULLIF(trim(v_receipt.extracted_data->>'suggestedCategory'), '');

  IF p_category_id IS NOT NULL THEN
    SELECT id INTO v_category_id
    FROM public.categories
    WHERE id = p_category_id AND user_id = p_user_id AND type = 'expense';
    IF NOT FOUND THEN RAISE EXCEPTION 'Invalid expense category'; END IF;
  ELSIF v_suggested_category IS NOT NULL THEN
    SELECT id INTO v_category_id
    FROM public.categories
    WHERE user_id = p_user_id
      AND type = 'expense'
      AND lower(name) LIKE '%' || lower(v_suggested_category) || '%'
    ORDER BY sort_order
    LIMIT 1;
  END IF;

  INSERT INTO public.transactions (
    user_id, type, amount, description, category_id, wallet_id, occurred_at, memo
  )
  VALUES (
    p_user_id, 'expense', v_amount, v_merchant, v_category_id, v_wallet.id,
    v_date::timestamp + interval '12 hours',
    COALESCE(
      NULLIF(trim(p_memo), ''),
      NULLIF(concat_ws(' · ',
        NULLIF(v_receipt.extracted_data->>'paymentMethod', ''),
        NULLIF(v_receipt.extracted_data->>'notes', '')
      ), '')
    )
  )
  RETURNING id INTO v_transaction_id;

  UPDATE public.wallets
  SET balance = balance - v_amount, updated_at = now()
  WHERE id = v_wallet.id AND user_id = p_user_id;

  UPDATE public.telegram_pending_receipts
  SET status = 'confirmed', transaction_id = v_transaction_id, editing_field = NULL, updated_at = now()
  WHERE id = v_receipt.id;

  RETURN jsonb_build_object(
    'success', true,
    'already_confirmed', false,
    'transaction_id', v_transaction_id,
    'amount', v_amount,
    'wallet_id', v_wallet.id
  );
END;
$function$;

CREATE FUNCTION public.confirm_telegram_receipt(
  p_receipt_id uuid,
  p_user_id uuid,
  p_telegram_user_id bigint DEFAULT NULL::bigint,
  p_wallet_id uuid DEFAULT NULL::uuid,
  p_category_id uuid DEFAULT NULL::uuid,
  p_merchant text DEFAULT NULL::text,
  p_amount numeric DEFAULT NULL::numeric,
  p_date date DEFAULT NULL::date,
  p_memo text DEFAULT NULL::text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, public
AS $function$
BEGIN
  RETURN public.confirm_telegram_receipt(
    p_receipt_id, p_user_id, p_telegram_user_id, p_wallet_id,
    p_category_id, p_merchant, p_amount, p_date, p_memo, false
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text, boolean)
  TO service_role;

COMMENT ON FUNCTION public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text)
  IS 'Legacy compatibility overload delegates to the atomic ten-argument RPC with overdraft consent disabled.';
