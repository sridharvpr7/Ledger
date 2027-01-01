-- Persist Telegram receipt and voice transaction local times in the profile timezone.
-- Existing non-Telegram receipt callers retain the historical noon fallback when no time is supplied.
BEGIN;
-- Keep the legacy nine-argument RPC compatible but route it through the
-- guarded ten-argument implementation with overdraft consent disabled.
-- Remove defaults from the ten-argument signature so named RPC calls resolve
-- deterministically to either the legacy or current overload.
DROP FUNCTION public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text);
DROP FUNCTION public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text, boolean);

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
  v_time time;
  v_timezone text;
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

  v_time := CASE
    WHEN COALESCE(v_receipt.extracted_data->>'time', '') ~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]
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
    (v_date::timestamp + v_time) AT TIME ZONE v_timezone,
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

      THEN (v_receipt.extracted_data->>'time')::time
    ELSE time '12:00'
  END;
  SELECT COALESCE(timezone, 'UTC') INTO v_timezone FROM public.profiles WHERE id = p_user_id;
  v_timezone := COALESCE(v_timezone, 'UTC');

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

-- Reject a missing transaction direction explicitly before financial insertion.
CREATE OR REPLACE FUNCTION public.confirm_telegram_voice_transaction(p_pending_id uuid, p_user_id uuid, p_telegram_user_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
 v_pending public.telegram_pending_voice_transactions%rowtype; v_wallet public.wallets%rowtype;
 v_type text; v_amount numeric; v_currency text; v_description text; v_category_id uuid; v_wallet_id uuid;
 v_date date; v_time time; v_timezone text; v_transaction_id uuid; v_new_balance numeric;
begin
 if coalesce((select auth.jwt()->>'role'),'')<>'service_role' then raise exception 'Unauthorized'; end if;
 if p_pending_id is null or p_user_id is null or p_telegram_user_id is null then raise exception 'Invalid confirmation details'; end if;
 select * into v_pending from public.telegram_pending_voice_transactions where id=p_pending_id and user_id=p_user_id and telegram_user_id=p_telegram_user_id for update;
 if not found then raise exception 'Pending voice transaction not found or not authorized'; end if;
 if v_pending.status='confirmed' and v_pending.transaction_id is not null then return jsonb_build_object('success',true,'already_confirmed',true,'transaction_id',v_pending.transaction_id); end if;
 if v_pending.status<>'pending' then return jsonb_build_object('success',false,'error','not_pending','status',v_pending.status); end if;
 if v_pending.expires_at<=now() then update public.telegram_pending_voice_transactions set status='expired',updated_at=now() where id=v_pending.id; return jsonb_build_object('success',false,'error','expired'); end if;
 v_type:=v_pending.draft->>'transaction_type';
 if v_type is null or v_type not in ('income','expense') then raise exception 'Transaction type requires clarification'; end if;
 if jsonb_typeof(v_pending.draft->'amount') is distinct from 'number' then raise exception 'Transaction amount requires clarification'; end if;
 v_amount:=(v_pending.draft->>'amount')::numeric;
 if v_amount<=0 or v_amount>999999999999.99 or v_amount<>round(v_amount,2) then raise exception 'Invalid transaction amount'; end if;
 v_description:=trim(coalesce(v_pending.draft->>'description',''));
 if v_description='' or char_length(v_description)>500 then raise exception 'Transaction description requires clarification'; end if;
 v_currency:=coalesce(v_pending.draft->>'currency','');
 if v_currency not in ('INR','USD','EUR','GBP') then raise exception 'Invalid transaction currency'; end if;
 if coalesce(v_pending.draft->>'transaction_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Transaction date requires clarification'; end if;
 v_date:=(v_pending.draft->>'transaction_date')::date;
 if to_char(v_date,'YYYY-MM-DD')<>v_pending.draft->>'transaction_date' then raise exception 'Invalid transaction date'; end if;
 v_category_id:=nullif(v_pending.draft->>'category_id','')::uuid;
 if v_category_id is not null and not exists(select 1 from public.categories where id=v_category_id and user_id=p_user_id and type=v_type) then raise exception 'Selected category is not owned by this user'; end if;
 if coalesce(v_pending.draft->>'wallet_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'A valid wallet must be selected'; end if;
 v_wallet_id:=(v_pending.draft->>'wallet_id')::uuid;
 select * into v_wallet from public.wallets where id=v_wallet_id and user_id=p_user_id for update;
 if not found then raise exception 'Selected wallet not found or not owned by user'; end if;
 if v_wallet.currency<>v_currency then raise exception 'Selected wallet currency does not match the transaction currency'; end if;
 v_new_balance:=v_wallet.balance+case when v_type='income' then v_amount else -v_amount end;
 if v_new_balance>999999999999.99 or v_new_balance< -999999999999.99 then raise exception 'Wallet balance limit exceeded'; end if;
 if v_wallet.type<>'credit_card' and v_type='expense' and v_new_balance<0 and not coalesce((v_pending.draft->>'allow_negative')::boolean,false) then raise exception 'Negative balance confirmation required'; end if;
 select coalesce(timezone,'UTC') into v_timezone from public.profiles where id=p_user_id; v_timezone:=coalesce(v_timezone,'UTC');
 if coalesce(v_pending.draft->>'transaction_time','')<>'' and v_pending.draft->>'transaction_time' !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]
 insert into public.transactions(user_id,type,amount,description,category_id,wallet_id,occurred_at,memo)
 values(p_user_id,v_type,v_amount,v_description,v_category_id,v_wallet.id,(v_date::timestamp + v_time) at time zone v_timezone,'Telegram voice: '||v_pending.original_transcription)
 returning id into v_transaction_id;
 update public.wallets set balance=v_new_balance,updated_at=now() where id=v_wallet.id and user_id=p_user_id;
 if not found then raise exception 'Wallet balance update failed'; end if;
 update public.telegram_pending_voice_transactions set status='confirmed',transaction_id=v_transaction_id,updated_at=now() where id=v_pending.id and status='pending';
 if not found then raise exception 'Pending voice transaction could not be consumed'; end if;
 return jsonb_build_object('success',true,'already_confirmed',false,'transaction_id',v_transaction_id,'type',v_type,'amount',v_amount,'currency',v_currency,'wallet_id',v_wallet.id,'new_balance',v_new_balance);
end;
$function$;
revoke all on function public.confirm_telegram_voice_transaction(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.confirm_telegram_voice_transaction(uuid, uuid, bigint) to service_role;
 then raise exception 'Invalid transaction time'; end if;
 v_time:=coalesce(nullif(v_pending.draft->>'transaction_time','')::time, localtime);
 insert into public.transactions(user_id,type,amount,description,category_id,wallet_id,occurred_at,memo)
 values(p_user_id,v_type,v_amount,v_description,v_category_id,v_wallet.id,v_date::timestamp at time zone v_timezone,'Telegram voice: '||v_pending.original_transcription)
 returning id into v_transaction_id;
 update public.wallets set balance=v_new_balance,updated_at=now() where id=v_wallet.id and user_id=p_user_id;
 if not found then raise exception 'Wallet balance update failed'; end if;
 update public.telegram_pending_voice_transactions set status='confirmed',transaction_id=v_transaction_id,updated_at=now() where id=v_pending.id and status='pending';
 if not found then raise exception 'Pending voice transaction could not be consumed'; end if;
 return jsonb_build_object('success',true,'already_confirmed',false,'transaction_id',v_transaction_id,'type',v_type,'amount',v_amount,'currency',v_currency,'wallet_id',v_wallet.id,'new_balance',v_new_balance);
end;
$function$;
revoke all on function public.confirm_telegram_voice_transaction(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.confirm_telegram_voice_transaction(uuid, uuid, bigint) to service_role;

COMMIT;
