-- Telegram transactions: use the wallet explicitly selected by the user.
-- Existing transaction validation, atomic balance updates and undo logic are preserved.

create or replace function public.confirm_telegram_transaction(
  p_action_id uuid,
  p_user_id uuid,
  p_telegram_user_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_action public.telegram_pending_actions%rowtype;
  v_wallet public.wallets%rowtype;
  v_amount numeric;
  v_type text;
  v_description text;
  v_category_id uuid;
  v_wallet_id uuid;
  v_transaction_id uuid;
  v_new_balance numeric;
begin
  -- Verify service-role authentication.
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Unauthorized';
  end if;

  -- Validate confirmation parameters.
  if p_action_id is null
     or p_user_id is null
     or p_telegram_user_id is null then
    raise exception 'Invalid confirmation details';
  end if;

  -- Lock the pending action to prevent duplicate confirmations.
  select *
    into v_action
    from public.telegram_pending_actions
   where id = p_action_id
     and user_id = p_user_id
     and telegram_user_id = p_telegram_user_id
     and action_type = 'add'
   for update;

  if not found then
    raise exception 'Action already processed or not authorized';
  end if;

  -- Check confirmation expiry.
  if v_action.expires_at <= now() then
    raise exception 'Confirmation expired';
  end if;

  if jsonb_typeof(v_action.payload) is distinct from 'object' then
    raise exception 'Invalid action payload';
  end if;

  -- Validate transaction type.
  v_type := v_action.payload ->> 'type';

  if v_type is null
     or v_type not in ('income', 'expense') then
    raise exception 'Invalid transaction type';
  end if;

  -- Validate amount JSON type.
  if jsonb_typeof(v_action.payload -> 'amount')
     is distinct from 'number' then
    raise exception 'Invalid transaction amount';
  end if;

  -- Preserve original numeric precision.
  v_amount := (v_action.payload ->> 'amount')::numeric;

  -- Validate amount and database precision.
  if v_amount <= 0
     or v_amount > 999999999999.99
     or v_amount <> round(v_amount, 2) then
    raise exception 'Invalid transaction amount';
  end if;

  -- Validate description.
  v_description := trim(
    coalesce(v_action.payload ->> 'description', '')
  );

  if v_description = '' then
    raise exception 'Transaction description is required';
  end if;

  if char_length(v_description) > 500 then
    raise exception 'Transaction description is too long';
  end if;

  -- Read and validate category.
  v_category_id := nullif(
    v_action.payload ->> 'categoryId',
    ''
  )::uuid;

  if v_category_id is not null then
    if not exists (
      select 1
        from public.categories
       where id = v_category_id
         and user_id = p_user_id
         and type = v_type
    ) then
      raise exception 'Invalid transaction category';
    end if;
  end if;

  -- Lock the user's selected wallet.
  -- Validate and lock the explicitly selected wallet.
  if coalesce(v_action.payload ->> 'walletId', '')
     !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Invalid selected wallet';
  end if;

  v_wallet_id := (v_action.payload ->> 'walletId')::uuid;

  select *
    into v_wallet
    from public.wallets
   where id = v_wallet_id
     and user_id = p_user_id
   for update;

  if not found then
    raise exception 'Selected wallet not found or not owned by user';
  end if;

  -- Calculate and validate the resulting wallet balance.
  v_new_balance :=
    v_wallet.balance +
    case
      when v_type = 'income' then v_amount
      else -v_amount
    end;

  if v_new_balance > 999999999999.99
     or v_new_balance < -999999999999.99 then
    raise exception 'Wallet balance limit exceeded';
  end if;

  -- Insert transaction.
  insert into public.transactions (
    user_id,
    type,
    amount,
    description,
    category_id,
    wallet_id,
    occurred_at
  )
  values (
    p_user_id,
    v_type,
    v_amount,
    v_description,
    v_category_id,
    v_wallet.id,
    now()
  )
  returning id into v_transaction_id;

  -- Update wallet balance.
  update public.wallets
     set balance = v_new_balance
   where id = v_wallet.id
     and user_id = p_user_id;

  if not found then
    raise exception 'Wallet balance update failed';
  end if;

  -- Consume the pending action.
  delete from public.telegram_pending_actions
   where id = v_action.id
     and user_id = p_user_id
     and telegram_user_id = p_telegram_user_id;

  if not found then
    raise exception 'Pending action could not be consumed';
  end if;

  -- Return confirmation details.
  return jsonb_build_object(
    'success', true,
    'transaction_id', v_transaction_id,
    'type', v_type,
    'amount', v_amount,
    'wallet_id', v_wallet.id,
    'new_balance', v_new_balance
  );
end;
$$;

revoke all on function public.confirm_telegram_transaction(uuid, uuid, bigint)
  from public, anon, authenticated;
grant execute on function public.confirm_telegram_transaction(uuid, uuid, bigint)
  to service_role;

create or replace function public.save_telegram_transaction_instant(
  p_action_id uuid,
  p_user_id uuid,
  p_telegram_user_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_action public.telegram_pending_actions%rowtype;
  v_wallet public.wallets%rowtype;
  v_conf_enabled boolean;
  v_amount numeric;
  v_type text;
  v_description text;
  v_category_id uuid;
  v_wallet_id uuid;
  v_transaction_id uuid;
  v_new_balance numeric;
  v_undo_token text;
  v_undo_expires_at timestamptz;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Unauthorized';
  end if;

  if p_action_id is null or p_user_id is null or p_telegram_user_id is null then
    raise exception 'Invalid transaction parameters';
  end if;

  -- Lock pending action
  select *
    into v_action
    from public.telegram_pending_actions
   where id = p_action_id
     and user_id = p_user_id
     and telegram_user_id = p_telegram_user_id
     and action_type = 'add'
   for update;

  if not found then
    raise exception 'Action already processed or not authorized';
  end if;

  if v_action.expires_at <= now() then
    raise exception 'Pending action expired';
  end if;

  if jsonb_typeof(v_action.payload) is distinct from 'object' then
    raise exception 'Invalid action payload';
  end if;

  -- Verify user's CURRENT confirmation preference is OFF
  select coalesce(transaction_confirmation_enabled, true)
    into v_conf_enabled
    from public.telegram_notification_preferences
   where user_id = p_user_id;

  if coalesce(v_conf_enabled, true) = true then
    raise exception 'Confirmation is currently enabled';
  end if;

  v_type := v_action.payload ->> 'type';
  if v_type is null or v_type not in ('income', 'expense') then
    raise exception 'Invalid transaction type';
  end if;

  if jsonb_typeof(v_action.payload -> 'amount') is distinct from 'number' then
    raise exception 'Invalid transaction amount';
  end if;

  v_amount := (v_action.payload ->> 'amount')::numeric;
  if v_amount <= 0 or v_amount > 999999999999.99 or v_amount <> round(v_amount, 2) then
    raise exception 'Invalid transaction amount';
  end if;

  v_description := trim(coalesce(v_action.payload ->> 'description', ''));
  if v_description = '' then
    raise exception 'Transaction description is required';
  end if;

  if char_length(v_description) > 500 then
    raise exception 'Transaction description is too long';
  end if;

  v_category_id := nullif(v_action.payload ->> 'categoryId', '')::uuid;
  if v_category_id is not null then
    if not exists (
      select 1
        from public.categories
       where id = v_category_id
         and user_id = p_user_id
         and type = v_type
    ) then
      raise exception 'Invalid transaction category';
    end if;
  end if;

  -- Lock user's primary wallet
  -- Validate and lock the explicitly selected wallet.
  if coalesce(v_action.payload ->> 'walletId', '')
     !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Invalid selected wallet';
  end if;

  v_wallet_id := (v_action.payload ->> 'walletId')::uuid;

  select *
    into v_wallet
    from public.wallets
   where id = v_wallet_id
     and user_id = p_user_id
   for update;

  if not found then
    raise exception 'Selected wallet not found or not owned by user';
  end if;

  v_new_balance :=
    v_wallet.balance +
    case when v_type = 'income' then v_amount else -v_amount end;

  if v_new_balance > 999999999999.99 or v_new_balance < -999999999999.99 then
    raise exception 'Wallet balance limit exceeded';
  end if;

  insert into public.transactions (
    user_id,
    type,
    amount,
    description,
    category_id,
    wallet_id,
    occurred_at
  )
  values (
    p_user_id,
    v_type,
    v_amount,
    v_description,
    v_category_id,
    v_wallet.id,
    now()
  )
  returning id into v_transaction_id;

  update public.wallets
     set balance = v_new_balance
   where id = v_wallet.id
     and user_id = p_user_id;

  if not found then
    raise exception 'Wallet balance update failed';
  end if;

  delete from public.telegram_pending_actions
   where id = v_action.id
     and user_id = p_user_id
     and telegram_user_id = p_telegram_user_id;

  if not found then
    raise exception 'Pending action could not be consumed';
  end if;

  v_undo_token := replace(gen_random_uuid()::text, '-', '') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  v_undo_expires_at := now() + interval '30 seconds';

  insert into public.telegram_undo_tokens (
    undo_token,
    user_id,
    telegram_user_id,
    transaction_id,
    wallet_id,
    type,
    amount,
    expires_at
  )
  values (
    v_undo_token,
    p_user_id,
    p_telegram_user_id,
    v_transaction_id,
    v_wallet.id,
    v_type,
    v_amount,
    v_undo_expires_at
  );

  return jsonb_build_object(
    'success', true,
    'transaction_id', v_transaction_id,
    'type', v_type,
    'amount', v_amount,
    'wallet_id', v_wallet.id,
    'new_balance', v_new_balance,
    'undo_token', v_undo_token,
    'undo_expires_at', v_undo_expires_at
  );
end;
$$;

revoke all on function public.save_telegram_transaction_instant(uuid, uuid, bigint)
  from public, anon, authenticated;
grant execute on function public.save_telegram_transaction_instant(uuid, uuid, bigint)
  to service_role;