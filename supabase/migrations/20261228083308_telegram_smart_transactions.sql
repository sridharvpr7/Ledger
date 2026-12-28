-- EXPENSA Migration 0008: Dynamic Telegram Categories, Confirmation Preference, Instant Save & 30s Undo
-- Sequential additive migration. Does NOT modify 0007_atomic_telegram_confirmation.sql or prior migrations.

-- 1. Add transaction_confirmation_enabled to existing telegram_notification_preferences (default ON)
alter table public.telegram_notification_preferences
  add column if not exists transaction_confirmation_enabled boolean not null default true;

-- 2. Add reversal tracking to transactions (preserves history instead of hard-deleting)
alter table public.transactions
  add column if not exists is_reversed boolean not null default false,
  add column if not exists reversed_at timestamptz;

create index if not exists idx_transactions_user_active_occurred
  on public.transactions(user_id, occurred_at desc)
  where is_reversed = false;

-- 3. Time-limited single-use Undo tokens for instant Telegram transactions
create table if not exists public.telegram_undo_tokens (
  id uuid primary key default gen_random_uuid(),
  undo_token text not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  telegram_user_id bigint not null,
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  wallet_id uuid not null references public.wallets(id) on delete cascade,
  type text not null check (type in ('income', 'expense')),
  amount numeric(14, 2) not null check (amount > 0),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_telegram_undo_tokens_lookup
  on public.telegram_undo_tokens(undo_token, user_id);

alter table public.telegram_undo_tokens enable row level security;

drop policy if exists "Users view own telegram_undo_tokens" on public.telegram_undo_tokens;
create policy "Users view own telegram_undo_tokens"
  on public.telegram_undo_tokens
  for select
  using (auth.uid() = user_id);

-- 4. Atomic Instant Save RPC (Confirmation OFF) + 30-second Undo Token creation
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
  select *
    into v_wallet
    from public.wallets
   where user_id = p_user_id
   order by sort_order, id
   limit 1
   for update;

  if not found then
    raise exception 'No wallet found. Create a wallet before saving.';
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

-- 5. Atomic 30-second Undo RPC
create or replace function public.undo_telegram_transaction(
  p_undo_token text,
  p_user_id uuid,
  p_telegram_user_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_undo public.telegram_undo_tokens%rowtype;
  v_tx public.transactions%rowtype;
  v_wallet public.wallets%rowtype;
  v_new_balance numeric;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Unauthorized';
  end if;

  if coalesce(trim(p_undo_token), '') = '' or p_user_id is null or p_telegram_user_id is null then
    return jsonb_build_object('success', false, 'code', 'INVALID', 'message', 'Invalid undo request.');
  end if;

  -- Lock undo token row
  select *
    into v_undo
    from public.telegram_undo_tokens
   where undo_token = p_undo_token
     and user_id = p_user_id
     and telegram_user_id = p_telegram_user_id
   for update;

  if not found then
    return jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Undo record not found or not authorized.');
  end if;

  if v_undo.consumed_at is not null then
    return jsonb_build_object('success', false, 'code', 'ALREADY_REVERSED', 'message', 'This transaction has already been reversed.');
  end if;

  if v_undo.expires_at <= now() then
    return jsonb_build_object('success', false, 'code', 'EXPIRED', 'message', 'Undo period has expired.');
  end if;

  -- Lock original transaction
  select *
    into v_tx
    from public.transactions
   where id = v_undo.transaction_id
     and user_id = p_user_id
   for update;

  if not found or coalesce(v_tx.is_reversed, false) then
    return jsonb_build_object('success', false, 'code', 'ALREADY_REVERSED', 'message', 'This transaction has already been reversed.');
  end if;

  -- Lock associated wallet
  select *
    into v_wallet
    from public.wallets
   where id = v_undo.wallet_id
     and user_id = p_user_id
   for update;

  if not found then
    raise exception 'Associated wallet not found';
  end if;

  v_new_balance :=
    v_wallet.balance +
    case when v_undo.type = 'income' then -v_undo.amount else v_undo.amount end;

  if v_new_balance > 999999999999.99 or v_new_balance < -999999999999.99 then
    raise exception 'Wallet balance limit exceeded during reversal';
  end if;

  update public.transactions
     set is_reversed = true,
         reversed_at = now()
   where id = v_tx.id
     and user_id = p_user_id;

  update public.wallets
     set balance = v_new_balance
   where id = v_wallet.id
     and user_id = p_user_id;

  update public.telegram_undo_tokens
     set consumed_at = now()
   where id = v_undo.id;

  return jsonb_build_object(
    'success', true,
    'transaction_id', v_tx.id,
    'wallet_id', v_wallet.id,
    'new_balance', v_new_balance
  );
end;
$$;

revoke all on function public.undo_telegram_transaction(text, uuid, bigint)
  from public, anon, authenticated;
grant execute on function public.undo_telegram_transaction(text, uuid, bigint)
  to service_role;
