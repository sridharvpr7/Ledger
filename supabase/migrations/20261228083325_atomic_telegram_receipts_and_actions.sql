
-- Migration 0009
-- Atomic Telegram receipt confirmation and transaction actions.
-- Additive only: migrations 0007 and 0008 remain unchanged.

CREATE OR REPLACE FUNCTION public.confirm_telegram_receipt(
  p_receipt_id uuid,
  p_user_id uuid,
  p_telegram_user_id bigint DEFAULT NULL,
  p_wallet_id uuid DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_merchant text DEFAULT NULL,
  p_amount numeric DEFAULT NULL,
  p_date date DEFAULT NULL,
  p_memo text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_receipt public.telegram_pending_receipts%ROWTYPE;
  v_wallet public.wallets%ROWTYPE;
  v_category_id uuid;
  v_amount numeric;
  v_merchant text;
  v_date date;
  v_transaction_id uuid;
  v_suggested_category text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

  SELECT *
  INTO v_receipt
  FROM public.telegram_pending_receipts
  WHERE id = p_receipt_id
    AND user_id = p_user_id
    AND (
      (
        p_telegram_user_id IS NOT NULL
        AND telegram_user_id = p_telegram_user_id
        AND source = 'telegram'
      )
      OR
      (
        p_telegram_user_id IS NULL
        AND telegram_user_id IS NULL
        AND source IN ('web', 'android')
      )
    )
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receipt not found';
  END IF;

  -- Idempotent retry: never create a second transaction.
  IF v_receipt.status = 'confirmed'
     AND v_receipt.transaction_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'already_confirmed', true,
      'transaction_id', v_receipt.transaction_id
    );
  END IF;

  IF v_receipt.status NOT IN ('pending', 'editing') THEN
    RAISE EXCEPTION 'Receipt is not confirmable';
  END IF;

  IF v_receipt.expires_at IS NOT NULL
     AND v_receipt.expires_at <= now() THEN
    RAISE EXCEPTION 'Receipt expired';
  END IF;

  v_amount := COALESCE(
    p_amount,
    NULLIF(v_receipt.extracted_data->>'amount', '')::numeric
  );

  IF v_amount IS NULL
     OR v_amount <= 0
     OR v_amount > 999999999999.99
     OR v_amount <> round(v_amount, 2) THEN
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
    SELECT *
    INTO v_wallet
    FROM public.wallets
    WHERE id = p_wallet_id
      AND user_id = p_user_id
    FOR UPDATE;
  ELSE
    SELECT *
    INTO v_wallet
    FROM public.wallets
    WHERE user_id = p_user_id
    ORDER BY sort_order, created_at
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wallet not found';
  END IF;

  v_suggested_category :=
    NULLIF(trim(v_receipt.extracted_data->>'suggestedCategory'), '');

  IF p_category_id IS NOT NULL THEN
    SELECT id INTO v_category_id
    FROM public.categories
    WHERE id = p_category_id
      AND user_id = p_user_id
      AND type = 'expense';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid expense category';
    END IF;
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
    user_id,
    type,
    amount,
    description,
    category_id,
    wallet_id,
    occurred_at,
    memo
  )
  VALUES (
    p_user_id,
    'expense',
    v_amount,
    v_merchant,
    v_category_id,
    v_wallet.id,
    v_date::timestamp + interval '12 hours',
    COALESCE(
      NULLIF(trim(p_memo), ''),
      NULLIF(
        concat_ws(
          ' · ',
          NULLIF(v_receipt.extracted_data->>'paymentMethod', ''),
          NULLIF(v_receipt.extracted_data->>'notes', '')
        ),
        ''
      )
    )
  )
  RETURNING id INTO v_transaction_id;

  UPDATE public.wallets
  SET balance = balance - v_amount,
      updated_at = now()
  WHERE id = v_wallet.id
    AND user_id = p_user_id;

  UPDATE public.telegram_pending_receipts
  SET status = 'confirmed',
      transaction_id = v_transaction_id,
      editing_field = NULL,
      updated_at = now()
  WHERE id = v_receipt.id;

  RETURN jsonb_build_object(
    'success', true,
    'already_confirmed', false,
    'transaction_id', v_transaction_id,
    'amount', v_amount,
    'wallet_id', v_wallet.id
  );
END;
$$;


CREATE OR REPLACE FUNCTION public.apply_telegram_transaction_action(
  p_action_id uuid,
  p_user_id uuid,
  p_telegram_user_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_action public.telegram_pending_actions%ROWTYPE;
  v_tx public.transactions%ROWTYPE;
  v_wallet public.wallets%ROWTYPE;
  v_amount numeric;
  v_description text;
  v_delta numeric;
  v_transaction_id uuid;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

  SELECT *
  INTO v_action
  FROM public.telegram_pending_actions
  WHERE id = p_action_id
    AND user_id = p_user_id
    AND telegram_user_id = p_telegram_user_id
    AND action_type IN ('edit', 'delete')
  FOR UPDATE;

  IF NOT FOUND OR v_action.expires_at <= now() THEN
    RAISE EXCEPTION 'Action expired or not found';
  END IF;

  IF jsonb_typeof(v_action.payload) IS DISTINCT FROM 'object'
     OR jsonb_typeof(v_action.payload->'transactionId') IS DISTINCT FROM 'string' THEN
    RAISE EXCEPTION 'Invalid transaction action';
  END IF;

  IF (v_action.payload->>'transactionId') !~
     '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    RAISE EXCEPTION 'Invalid transaction ID';
  END IF;

  v_transaction_id := (v_action.payload->>'transactionId')::uuid;

  SELECT *
  INTO v_tx
  FROM public.transactions
  WHERE id = v_transaction_id
    AND user_id = p_user_id
    AND is_reversed = false
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;

  -- Lock all owned affected wallets in a consistent order.
  FOR v_wallet IN
    SELECT *
    FROM public.wallets
    WHERE user_id = p_user_id
      AND id IN (v_tx.wallet_id, v_tx.to_wallet_id)
    ORDER BY id
    FOR UPDATE
  LOOP
    NULL;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM public.wallets
    WHERE id = v_tx.wallet_id
      AND user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'Source wallet not found';
  END IF;

  -- Transfers must always have two distinct wallets owned by this user.
  IF v_tx.type = 'transfer' THEN
    IF v_tx.to_wallet_id IS NULL
       OR v_tx.to_wallet_id = v_tx.wallet_id THEN
      RAISE EXCEPTION 'Invalid transfer destination';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.wallets
      WHERE id = v_tx.to_wallet_id
        AND user_id = p_user_id
    ) THEN
      RAISE EXCEPTION 'Destination wallet not found';
    END IF;
  END IF;

  IF v_action.action_type = 'delete' THEN
    IF v_tx.type = 'income' THEN
      v_delta := -v_tx.amount;
    ELSE
      v_delta := v_tx.amount;
    END IF;

    UPDATE public.wallets
    SET balance = balance + v_delta,
        updated_at = now()
    WHERE id = v_tx.wallet_id
      AND user_id = p_user_id;

    IF v_tx.type = 'transfer' THEN
      UPDATE public.wallets
      SET balance = balance - v_tx.amount,
          updated_at = now()
      WHERE id = v_tx.to_wallet_id
        AND user_id = p_user_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Destination wallet not found';
      END IF;
    END IF;

    DELETE FROM public.transactions
    WHERE id = v_tx.id
      AND user_id = p_user_id;

    DELETE FROM public.telegram_pending_actions
    WHERE id = v_action.id;

    RETURN jsonb_build_object(
      'success', true,
      'action', 'delete',
      'transaction_id', v_tx.id
    );
  END IF;

  -- Edit action: validate supplied JSON values strictly.
  IF v_action.payload ? 'amount' THEN
    IF jsonb_typeof(v_action.payload->'amount') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'Invalid amount';
    END IF;

    v_amount := (v_action.payload->>'amount')::numeric;

    IF v_amount <= 0
       OR v_amount > 999999999999.99
       OR v_amount <> round(v_amount, 2) THEN
      RAISE EXCEPTION 'Invalid amount';
    END IF;
  ELSE
    v_amount := v_tx.amount;
  END IF;

  IF v_action.payload ? 'description' THEN
    IF jsonb_typeof(v_action.payload->'description') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'Invalid description';
    END IF;

    v_description := NULLIF(trim(v_action.payload->>'description'), '');

    IF v_description IS NOT NULL AND char_length(v_description) > 500 THEN
      RAISE EXCEPTION 'Description is too long';
    END IF;
  END IF;

  IF v_amount = v_tx.amount AND v_description IS NULL THEN
    RAISE EXCEPTION 'No valid edit supplied';
  END IF;

  IF v_tx.type = 'expense' THEN
    v_delta := v_tx.amount - v_amount;
  ELSIF v_tx.type = 'income' THEN
    v_delta := v_amount - v_tx.amount;
  ELSE
    v_delta := v_tx.amount - v_amount;
  END IF;

  UPDATE public.wallets
  SET balance = balance + v_delta,
      updated_at = now()
  WHERE id = v_tx.wallet_id
    AND user_id = p_user_id;

  IF v_tx.type = 'transfer' THEN
    UPDATE public.wallets
    SET balance = balance + (v_amount - v_tx.amount),
        updated_at = now()
    WHERE id = v_tx.to_wallet_id
      AND user_id = p_user_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Destination wallet not found';
    END IF;
  END IF;

  UPDATE public.transactions
  SET amount = v_amount,
      description = COALESCE(v_description, description),
      updated_at = now()
  WHERE id = v_tx.id
    AND user_id = p_user_id;

  DELETE FROM public.telegram_pending_actions
  WHERE id = v_action.id;

  RETURN jsonb_build_object(
    'success', true,
    'action', 'edit',
    'transaction_id', v_tx.id,
    'amount', v_amount
  );
END;
$$;


REVOKE ALL ON FUNCTION public.confirm_telegram_receipt(
  uuid, uuid, bigint, uuid, uuid, text, numeric, date, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.confirm_telegram_receipt(
  uuid, uuid, bigint, uuid, uuid, text, numeric, date, text
) TO service_role;


REVOKE ALL ON FUNCTION public.apply_telegram_transaction_action(
  uuid, uuid, bigint
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.apply_telegram_transaction_action(
  uuid, uuid, bigint
) TO service_role;
