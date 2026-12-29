-- Restore the atomic receipt confirmation contract while retaining a safe legacy wrapper.
-- Derived from the canonical negative-balance-protection implementation.
create or replace function public.confirm_telegram_receipt(
  p_receipt_id uuid,
  p_user_id uuid,
  p_telegram_user_id bigint default null,
  p_wallet_id uuid default null,
  p_category_id uuid default null,
  p_merchant text default null,
  p_amount numeric default null,
  p_date date default null,
  p_memo text default null,
  p_allow_negative boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_receipt public.telegram_pending_receipts%rowtype;
  v_wallet public.wallets%rowtype;
  v_category_id uuid;
  v_amount numeric;
  v_merchant text;
  v_date date;
  v_transaction_id uuid;
  v_suggested_category text;
begin
  if (select auth.jwt() ->> 'role') is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;

  select *
  into v_receipt
  from public.telegram_pending_receipts
  where id = p_receipt_id
    and user_id = p_user_id
    and (
      (
        p_telegram_user_id is not null
        and telegram_user_id = p_telegram_user_id
        and source = 'telegram'
      )
      or
      (
        p_telegram_user_id is null
        and telegram_user_id is null
        and source in ('web', 'android')
      )
    )
  for update;

  if not found then
    raise exception 'Receipt not found';
  end if;

  if v_receipt.status = 'confirmed'
     and v_receipt.transaction_id is not null then
    return jsonb_build_object(
      'success', true,
      'already_confirmed', true,
      'transaction_id', v_receipt.transaction_id
    );
  end if;

  if v_receipt.status not in ('pending', 'editing') then
    raise exception 'Receipt is not confirmable';
  end if;

  if v_receipt.expires_at is not null
     and v_receipt.expires_at <= now() then
    raise exception 'Receipt expired';
  end if;

  v_amount := coalesce(
    p_amount,
    nullif(v_receipt.extracted_data->>'amount', '')::numeric
  );

  if v_amount is null
     or v_amount <= 0
     or v_amount > 999999999999.99
     or v_amount <> round(v_amount, 2) then
    raise exception 'Invalid receipt amount';
  end if;

  v_merchant := coalesce(
    nullif(trim(p_merchant), ''),
    nullif(trim(v_receipt.extracted_data->>'merchant'), ''),
    'Receipt Expense'
  );

  v_date := coalesce(
    p_date,
    nullif(v_receipt.extracted_data->>'date', '')::date,
    current_date
  );

  if p_wallet_id is not null then
    select *
    into v_wallet
    from public.wallets
    where id = p_wallet_id
      and user_id = p_user_id
    for update;
  else
    select *
    into v_wallet
    from public.wallets
    where user_id = p_user_id
    order by sort_order, created_at
    limit 1
    for update;
  end if;

  if not found then
    raise exception 'Wallet not found';
  end if;

  if v_wallet.type <> 'credit_card'
     and (v_wallet.balance - v_amount) < 0
     and not coalesce(p_allow_negative, false) then
    raise exception 'Negative balance confirmation required';
  end if;

  v_suggested_category :=
    nullif(trim(v_receipt.extracted_data->>'suggestedCategory'), '');

  if p_category_id is not null then
    select id into v_category_id
    from public.categories
    where id = p_category_id
      and user_id = p_user_id
      and type = 'expense';

    if not found then
      raise exception 'Invalid expense category';
    end if;
  elsif v_suggested_category is not null then
    select id into v_category_id
    from public.categories
    where user_id = p_user_id
      and type = 'expense'
      and lower(name) like '%' || lower(v_suggested_category) || '%'
    order by sort_order
    limit 1;
  end if;

  insert into public.transactions (
    user_id,
    type,
    amount,
    description,
    category_id,
    wallet_id,
    occurred_at,
    memo
  )
  values (
    p_user_id,
    'expense',
    v_amount,
    v_merchant,
    v_category_id,
    v_wallet.id,
    v_date::timestamp + interval '12 hours',
    coalesce(
      nullif(trim(p_memo), ''),
      nullif(
        concat_ws(
          ' · ',
          nullif(v_receipt.extracted_data->>'paymentMethod', ''),
          nullif(v_receipt.extracted_data->>'notes', '')
        ),
        ''
      )
    )
  )
  returning id into v_transaction_id;

  update public.wallets
  set balance = balance - v_amount,
      updated_at = now()
  where id = v_wallet.id
    and user_id = p_user_id;

  update public.telegram_pending_receipts
  set status = 'confirmed',
      transaction_id = v_transaction_id,
      editing_field = null,
      updated_at = now()
  where id = v_receipt.id;

  return jsonb_build_object(
    'success', true,
    'already_confirmed', false,
    'transaction_id', v_transaction_id,
    'amount', v_amount,
    'wallet_id', v_wallet.id
  );
end;
$$;

revoke all on function public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text, boolean)
  from public, anon, authenticated;
grant execute on function public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text, boolean)
  to service_role;


-- Compatibility wrapper for older webhook deployments. Legacy callers cannot
-- approve overdrafts, so they always use the protected implementation with
-- p_allow_negative=false.
create or replace function public.confirm_telegram_receipt(
  p_receipt_id uuid,
  p_user_id uuid,
  p_telegram_user_id bigint default null,
  p_wallet_id uuid default null,
  p_category_id uuid default null,
  p_merchant text default null,
  p_amount numeric default null,
  p_date date default null,
  p_memo text default null
)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public
as $$
  select public.confirm_telegram_receipt(
    p_receipt_id, p_user_id, p_telegram_user_id, p_wallet_id,
    p_category_id, p_merchant, p_amount, p_date, p_memo, false
  );
$$;

revoke all on function public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text)
  from public, anon, authenticated;
grant execute on function public.confirm_telegram_receipt(uuid, uuid, bigint, uuid, uuid, text, numeric, date, text)
  to service_role;
