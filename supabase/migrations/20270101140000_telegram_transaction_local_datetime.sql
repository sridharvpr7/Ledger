-- Persist Telegram receipt and voice transaction local times in the profile timezone.
-- Legacy receipt callers keep the historical noon fallback when no OCR time exists.
BEGIN;

CREATE OR REPLACE FUNCTION public.confirm_telegram_receipt(
  p_receipt_id uuid,
  p_user_id uuid,
  p_telegram_user_id bigint DEFAULT NULL::bigint,
  p_wallet_id uuid DEFAULT NULL::uuid,
  p_category_id uuid DEFAULT NULL::uuid,
  p_merchant text DEFAULT NULL::text,
  p_amount numeric DEFAULT NULL::numeric,
  p_date date DEFAULT NULL::date,
  p_memo text DEFAULT NULL::text,
  p_allow_negative boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog, public
AS $function$
DECLARE
  v_receipt public.telegram_pending_receipts%rowtype;
  v_wallet public.wallets%rowtype;
  v_category_id uuid;
  v_amount numeric;
  v_merchant text;
  v_date date;
  v_time time;
  v_timezone text;
  v_transaction_id uuid;
  v_suggested_category text;
BEGIN
  IF (SELECT auth.jwt() ->> 'role') IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

  SELECT * INTO v_receipt
  FROM public.telegram_pending_receipts
  WHERE id = p_receipt_id AND user_id = p_user_id
    AND ((p_telegram_user_id IS NOT NULL AND telegram_user_id = p_telegram_user_id AND source = 'telegram')
      OR (p_telegram_user_id IS NULL AND telegram_user_id IS NULL AND source IN ('web', 'android')))
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Receipt not found'; END IF;
  IF v_receipt.status = 'confirmed' AND v_receipt.transaction_id IS NOT NULL THEN
    RETURN jsonb_build_object('success', true, 'already_confirmed', true, 'transaction_id', v_receipt.transaction_id);
  END IF;
  IF v_receipt.status NOT IN ('pending', 'editing') THEN RAISE EXCEPTION 'Receipt is not confirmable'; END IF;
  IF v_receipt.expires_at IS NOT NULL AND v_receipt.expires_at <= now() THEN RAISE EXCEPTION 'Receipt expired'; END IF;

  v_amount := COALESCE(p_amount, NULLIF(v_receipt.extracted_data->>'amount', '')::numeric);
  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 999999999999.99 OR v_amount <> round(v_amount, 2) THEN
    RAISE EXCEPTION 'Invalid receipt amount';
  END IF;
  v_merchant := COALESCE(NULLIF(trim(p_merchant), ''), NULLIF(trim(v_receipt.extracted_data->>'merchant'), ''), 'Receipt Expense');
  v_date := COALESCE(p_date, NULLIF(v_receipt.extracted_data->>'date', '')::date, CURRENT_DATE);
  v_time := CASE
    WHEN COALESCE(v_receipt.extracted_data->>'time', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      THEN (v_receipt.extracted_data->>'time')::time
    ELSE time '12:00'
  END;
  SELECT COALESCE(timezone, 'UTC') INTO v_timezone FROM public.profiles WHERE id = p_user_id;
  v_timezone := COALESCE(v_timezone, 'UTC');

  IF p_wallet_id IS NOT NULL THEN
    SELECT * INTO v_wallet FROM public.wallets WHERE id = p_wallet_id AND user_id = p_user_id FOR UPDATE;
  ELSE
    SELECT * INTO v_wallet FROM public.wallets WHERE user_id = p_user_id ORDER BY sort_order, created_at LIMIT 1 FOR UPDATE;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found'; END IF;
  IF v_wallet.type <> 'credit_card' AND (v_wallet.balance - v_amount) < 0 AND NOT COALESCE(p_allow_negative, false) THEN
    RAISE EXCEPTION 'Negative balance confirmation required';
  END IF;

  v_suggested_category := NULLIF(trim(v_receipt.extracted_data->>'suggestedCategory'), '');
  IF p_category_id IS NOT NULL THEN
    SELECT id INTO v_category_id FROM public.categories
    WHERE id = p_category_id AND user_id = p_user_id AND type = 'expense';
    IF NOT FOUND THEN RAISE EXCEPTION 'Invalid expense category'; END IF;
  ELSIF v_suggested_category IS NOT NULL THEN
    SELECT id INTO v_category_id FROM public.categories
    WHERE user_id = p_user_id AND type = 'expense'
      AND lower(name) LIKE '%' || lower(v_suggested_category) || '%'
    ORDER BY sort_order LIMIT 1;
  END IF;

  INSERT INTO public.transactions(user_id, type, amount, description, category_id, wallet_id, occurred_at, memo)
  VALUES (
    p_user_id, 'expense', v_amount, v_merchant, v_category_id, v_wallet.id,
    (v_date::timestamp + v_time) AT TIME ZONE v_timezone,
    COALESCE(NULLIF(trim(p_memo), ''), NULLIF(concat_ws(' · ',
      NULLIF(v_receipt.extracted_data->>'paymentMethod', ''),
      NULLIF(v_receipt.extracted_data->>'notes', '')
    ), ''))
  ) RETURNING id INTO v_transaction_id;

  UPDATE public.wallets SET balance = balance - v_amount, updated_at = now()
  WHERE id = v_wallet.id AND user_id = p_user_id;
  UPDATE public.telegram_pending_receipts
  SET status = 'confirmed', transaction_id = v_transaction_id, editing_field = NULL, updated_at = now()
  WHERE id = v_receipt.id;

  RETURN jsonb_build_object('success', true, 'already_confirmed', false,
    'transaction_id', v_transaction_id, 'amount', v_amount, 'wallet_id', v_wallet.id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_telegram_voice_transaction(
  p_pending_id uuid, p_user_id uuid, p_telegram_user_id bigint
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog, public
AS $function$
DECLARE
  v_pending public.telegram_pending_voice_transactions%rowtype;
  v_wallet public.wallets%rowtype;
  v_type text; v_amount numeric; v_currency text; v_description text;
  v_category_id uuid; v_wallet_id uuid; v_date date; v_time time; v_timezone text;
  v_transaction_id uuid; v_new_balance numeric;
BEGIN
  IF COALESCE((SELECT auth.jwt()->>'role'), '') <> 'service_role' THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_pending_id IS NULL OR p_user_id IS NULL OR p_telegram_user_id IS NULL THEN RAISE EXCEPTION 'Invalid confirmation details'; END IF;
  SELECT * INTO v_pending FROM public.telegram_pending_voice_transactions
  WHERE id = p_pending_id AND user_id = p_user_id AND telegram_user_id = p_telegram_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pending voice transaction not found or not authorized'; END IF;
  IF v_pending.status = 'confirmed' AND v_pending.transaction_id IS NOT NULL THEN
    RETURN jsonb_build_object('success', true, 'already_confirmed', true, 'transaction_id', v_pending.transaction_id);
  END IF;
  IF v_pending.status <> 'pending' THEN RETURN jsonb_build_object('success', false, 'error', 'not_pending', 'status', v_pending.status); END IF;
  IF v_pending.expires_at <= now() THEN
    UPDATE public.telegram_pending_voice_transactions SET status = 'expired', updated_at = now() WHERE id = v_pending.id;
    RETURN jsonb_build_object('success', false, 'error', 'expired');
  END IF;

  v_type := v_pending.draft->>'transaction_type';
  IF v_type IS NULL OR v_type NOT IN ('income', 'expense') THEN RAISE EXCEPTION 'Transaction type requires clarification'; END IF;
  IF jsonb_typeof(v_pending.draft->'amount') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Transaction amount requires clarification'; END IF;
  v_amount := (v_pending.draft->>'amount')::numeric;
  IF v_amount <= 0 OR v_amount > 999999999999.99 OR v_amount <> round(v_amount, 2) THEN RAISE EXCEPTION 'Invalid transaction amount'; END IF;
  v_description := trim(COALESCE(v_pending.draft->>'description', ''));
  IF v_description = '' OR char_length(v_description) > 500 THEN RAISE EXCEPTION 'Transaction description requires clarification'; END IF;
  v_currency := COALESCE(v_pending.draft->>'currency', '');
  IF v_currency NOT IN ('INR', 'USD', 'EUR', 'GBP') THEN RAISE EXCEPTION 'Invalid transaction currency'; END IF;
  IF COALESCE(v_pending.draft->>'transaction_date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Transaction date requires clarification'; END IF;
  v_date := (v_pending.draft->>'transaction_date')::date;
  IF to_char(v_date, 'YYYY-MM-DD') <> v_pending.draft->>'transaction_date' THEN RAISE EXCEPTION 'Invalid transaction date'; END IF;
  IF COALESCE(v_pending.draft->>'transaction_time', '') <> ''
     AND v_pending.draft->>'transaction_time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'Invalid transaction time';
  END IF;

  v_category_id := NULLIF(v_pending.draft->>'category_id', '')::uuid;
  IF v_category_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.categories WHERE id = v_category_id AND user_id = p_user_id AND type = v_type
  ) THEN RAISE EXCEPTION 'Selected category is not owned by this user'; END IF;
  IF COALESCE(v_pending.draft->>'wallet_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'A valid wallet must be selected';
  END IF;
  v_wallet_id := (v_pending.draft->>'wallet_id')::uuid;
  SELECT * INTO v_wallet FROM public.wallets WHERE id = v_wallet_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Selected wallet not found or not owned by user'; END IF;
  IF v_wallet.currency <> v_currency THEN RAISE EXCEPTION 'Selected wallet currency does not match the transaction currency'; END IF;
  v_new_balance := v_wallet.balance + CASE WHEN v_type = 'income' THEN v_amount ELSE -v_amount END;
  IF v_new_balance > 999999999999.99 OR v_new_balance < -999999999999.99 THEN RAISE EXCEPTION 'Wallet balance limit exceeded'; END IF;
  IF v_wallet.type <> 'credit_card' AND v_type = 'expense' AND v_new_balance < 0
     AND NOT COALESCE((v_pending.draft->>'allow_negative')::boolean, false) THEN
    RAISE EXCEPTION 'Negative balance confirmation required';
  END IF;

  SELECT COALESCE(timezone, 'UTC') INTO v_timezone FROM public.profiles WHERE id = p_user_id;
  v_timezone := COALESCE(v_timezone, 'UTC');
  v_time := COALESCE(NULLIF(v_pending.draft->>'transaction_time', '')::time, localtime);

  INSERT INTO public.transactions(user_id, type, amount, description, category_id, wallet_id, occurred_at, memo)
  VALUES (p_user_id, v_type, v_amount, v_description, v_category_id, v_wallet.id,
    (v_date::timestamp + v_time) AT TIME ZONE v_timezone, 'Telegram voice: ' || v_pending.original_transcription)
  RETURNING id INTO v_transaction_id;

  UPDATE public.wallets SET balance = v_new_balance, updated_at = now() WHERE id = v_wallet.id AND user_id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Wallet balance update failed'; END IF;
  UPDATE public.telegram_pending_voice_transactions
  SET status = 'confirmed', transaction_id = v_transaction_id, updated_at = now()
  WHERE id = v_pending.id AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Pending voice transaction could not be consumed'; END IF;

  RETURN jsonb_build_object('success', true, 'already_confirmed', false, 'transaction_id', v_transaction_id,
    'type', v_type, 'amount', v_amount, 'currency', v_currency, 'wallet_id', v_wallet.id, 'new_balance', v_new_balance);
END;
$function$;

REVOKE ALL ON FUNCTION public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.confirm_telegram_voice_transaction(uuid, uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_telegram_voice_transaction(uuid, uuid, bigint) TO service_role;
COMMIT;
