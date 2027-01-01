-- Voice-generated Telegram transaction drafts. A draft is never a financial transaction.
create table if not exists public.telegram_pending_voice_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  telegram_user_id bigint not null,
  telegram_update_id bigint not null,
  telegram_message_id bigint,
  original_transcription text not null,
  detected_language text,
  draft jsonb not null,
  status text not null default 'pending'
    check (status in ('pending', 'awaiting_details', 'confirmed', 'cancelled', 'expired', 'failed')),
  transaction_id uuid references public.transactions(id) on delete set null,
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint telegram_pending_voice_update_unique unique (telegram_user_id, telegram_update_id),
  constraint telegram_pending_voice_transcription_length check (
    char_length(original_transcription) between 1 and 4000
  ),
  constraint telegram_pending_voice_draft_object check (jsonb_typeof(draft) = 'object')
);

create index if not exists idx_telegram_pending_voice_user_status_expiry
  on public.telegram_pending_voice_transactions (user_id, status, expires_at);

alter table public.telegram_pending_voice_transactions enable row level security;
revoke all on table public.telegram_pending_voice_transactions from anon, authenticated;
grant all on table public.telegram_pending_voice_transactions to service_role;

create or replace function public.confirm_telegram_voice_transaction(
  p_pending_id uuid,
  p_user_id uuid,
  p_telegram_user_id bigint
) returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
declare
  v_pending public.telegram_pending_voice_transactions%rowtype;
  v_wallet public.wallets%rowtype;
  v_type text;
  v_amount numeric;
  v_currency text;
  v_description text;
  v_category_id uuid;
  v_wallet_id uuid;
  v_date date;
  v_timezone text;
  v_transaction_id uuid;
  v_new_balance numeric;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'Unauthorized';
  end if;
  if p_pending_id is null or p_user_id is null or p_telegram_user_id is null then
    raise exception 'Invalid confirmation details';
  end if;

  select * into v_pending
    from public.telegram_pending_voice_transactions
   where id = p_pending_id
     and user_id = p_user_id
     and telegram_user_id = p_telegram_user_id
   for update;

  if not found then
    raise exception 'Pending voice transaction not found or not authorized';
  end if;

  if v_pending.status = 'confirmed' and v_pending.transaction_id is not null then
    return jsonb_build_object(
      'success', true, 'already_confirmed', true,
      'transaction_id', v_pending.transaction_id
    );
  end if;
  if v_pending.status <> 'pending' then
    raise exception 'Voice transaction is no longer pending';
  end if;
  if v_pending.expires_at <= now() then
    update public.telegram_pending_voice_transactions
       set status = 'expired', updated_at = now()
     where id = v_pending.id;
    raise exception 'Voice transaction confirmation expired';
  end if;

  v_type := v_pending.draft ->> 'transaction_type';
  if v_type not in ('income', 'expense') then
    raise exception 'Transaction type requires clarification';
  end if;
  if jsonb_typeof(v_pending.draft -> 'amount') is distinct from 'number' then
    raise exception 'Transaction amount requires clarification';
  end if;
  v_amount := (v_pending.draft ->> 'amount')::numeric;
  if v_amount <= 0 or v_amount > 999999999999.99 or v_amount <> round(v_amount, 2) then
    raise exception 'Invalid transaction amount';
  end if;

  v_description := trim(coalesce(v_pending.draft ->> 'description', ''));
  if v_description = '' or char_length(v_description) > 500 then
    raise exception 'Transaction description requires clarification';
  end if;
  v_currency := coalesce(v_pending.draft ->> 'currency', '');
  if v_currency not in ('INR', 'USD', 'EUR', 'GBP') then
    raise exception 'Invalid transaction currency';
  end if;
  if coalesce(v_pending.draft ->> 'transaction_date', '') !~ '^\\d{4}-\\d{2}-\\d{2}$' then
    raise exception 'Transaction date requires clarification';
  end if;
  v_date := (v_pending.draft ->> 'transaction_date')::date;
  if to_char(v_date, 'YYYY-MM-DD') <> v_pending.draft ->> 'transaction_date' then
    raise exception 'Invalid transaction date';
  end if;

  v_category_id := nullif(v_pending.draft ->> 'category_id', '')::uuid;
  if v_category_id is not null and not exists (
    select 1 from public.categories
     where id = v_category_id and user_id = p_user_id and type = v_type
  ) then
    raise exception 'Selected category is not owned by this user';
  end if;

  if coalesce(v_pending.draft ->> 'wallet_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'A valid wallet must be selected';
  end if;
  v_wallet_id := (v_pending.draft ->> 'wallet_id')::uuid;

  select * into v_wallet
    from public.wallets
   where id = v_wallet_id and user_id = p_user_id
   for update;
  if not found then
    raise exception 'Selected wallet not found or not owned by user';
  end if;
  if v_wallet.currency <> v_currency then
    raise exception 'Selected wallet currency does not match the transaction currency';
  end if;

  v_new_balance := v_wallet.balance +
    case when v_type = 'income' then v_amount else -v_amount end;
  if v_new_balance > 999999999999.99 or v_new_balance < -999999999999.99 then
    raise exception 'Wallet balance limit exceeded';
  end if;
  if v_wallet.type <> 'credit_card' and v_type = 'expense' and v_new_balance < 0 then
    raise exception 'Negative balance confirmation required';
  end if;

  select coalesce(timezone, 'UTC') into v_timezone
    from public.profiles where id = p_user_id;
  v_timezone := coalesce(v_timezone, 'UTC');

  insert into public.transactions (
    user_id, type, amount, description, category_id, wallet_id, occurred_at, memo
  ) values (
    p_user_id, v_type, v_amount, v_description, v_category_id, v_wallet.id,
    v_date::timestamp at time zone v_timezone,
    'Telegram voice: ' || v_pending.original_transcription
  ) returning id into v_transaction_id;

  update public.wallets
     set balance = v_new_balance, updated_at = now()
   where id = v_wallet.id and user_id = p_user_id;
  if not found then
    raise exception 'Wallet balance update failed';
  end if;

  update public.telegram_pending_voice_transactions
     set status = 'confirmed', transaction_id = v_transaction_id, updated_at = now()
   where id = v_pending.id and status = 'pending';
  if not found then
    raise exception 'Pending voice transaction could not be consumed';
  end if;

  return jsonb_build_object(
    'success', true, 'already_confirmed', false,
    'transaction_id', v_transaction_id, 'type', v_type,
    'amount', v_amount, 'currency', v_currency,
    'wallet_id', v_wallet.id, 'new_balance', v_new_balance
  );
end;
$function$;

revoke all on function public.confirm_telegram_voice_transaction(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.confirm_telegram_voice_transaction(uuid, uuid, bigint) to service_role;
