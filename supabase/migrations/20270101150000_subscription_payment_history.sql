-- Durable subscription payment events. Only confirmed/manual payments are recorded.
create table if not exists public.subscription_payments (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  wallet_id uuid references public.wallets(id) on delete set null,
  transaction_id uuid references public.transactions(id) on delete set null,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null check (currency in ('INR','USD','EUR','GBP')),
  paid_at timestamptz not null,
  idempotency_key text not null check (length(trim(idempotency_key)) between 8 and 160),
  status text not null default 'paid' check (status in ('paid','reversed')),
  reversed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscription_payments_user_idempotency_unique unique (user_id, idempotency_key),
  constraint subscription_payments_transaction_unique unique (transaction_id),
  constraint subscription_payments_reversal_consistent check (
    (status = 'paid' and reversed_at is null) or
    (status = 'reversed' and reversed_at is not null)
  )
);

create index if not exists idx_subscription_payments_user_paid_at
  on public.subscription_payments(user_id, paid_at desc);
create index if not exists idx_subscription_payments_subscription
  on public.subscription_payments(user_id, subscription_id);

alter table public.subscription_payments enable row level security;
drop policy if exists "Users manage own subscription payments" on public.subscription_payments;
create policy "Users manage own subscription payments"
  on public.subscription_payments for select
  using ((select auth.uid()) = user_id);

drop trigger if exists subscription_payments_updated_at on public.subscription_payments;
create trigger subscription_payments_updated_at
  before update on public.subscription_payments
  for each row execute function public.handle_updated_at();

revoke insert, update, delete, truncate, references, trigger
  on public.subscription_payments from anon, authenticated;
grant select on public.subscription_payments to authenticated;

create or replace function public.record_subscription_payment(
  p_payment_id uuid,
  p_subscription_id uuid,
  p_wallet_id uuid,
  p_amount numeric,
  p_currency text,
  p_paid_at timestamptz,
  p_idempotency_key text,
  p_transaction jsonb
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := auth.uid();
  v_existing public.subscription_payments%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_transaction_id uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_payment_id is null or p_subscription_id is null or p_wallet_id is null
     or p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2)
     or p_currency not in ('INR','USD','EUR','GBP') or p_paid_at is null
     or p_idempotency_key is null or length(trim(p_idempotency_key)) not between 8 and 160
     or p_transaction is null then
    raise exception 'Invalid subscription payment';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':' || p_idempotency_key, 0));
  select * into v_existing from public.subscription_payments
    where user_id = v_user and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.id <> p_payment_id or v_existing.subscription_id is distinct from p_subscription_id
       or v_existing.wallet_id is distinct from p_wallet_id or v_existing.amount <> p_amount
       or v_existing.currency <> p_currency or v_existing.paid_at <> p_paid_at then
      raise exception 'Idempotency key was already used for a different payment';
    end if;
    return v_existing.id;
  end if;

  select * into v_subscription from public.subscriptions
    where id = p_subscription_id and user_id = v_user for update;
  if not found then raise exception 'Subscription not found'; end if;
  if v_subscription.status <> 'active' then raise exception 'Cancelled subscriptions cannot be paid'; end if;
  if not exists (select 1 from public.wallets where id = p_wallet_id and user_id = v_user) then
    raise exception 'Wallet not found';
  end if;

  v_transaction_id := nullif(p_transaction->>'id','')::uuid;
  if v_transaction_id is null or nullif(p_transaction->>'user_id','')::uuid is distinct from v_user
     or nullif(p_transaction->>'wallet_id','')::uuid is distinct from p_wallet_id
     or nullif(p_transaction->>'type','') <> 'expense'
     or nullif(p_transaction->>'amount','')::numeric <> p_amount
     or nullif(p_transaction->>'occurred_at','')::timestamptz is distinct from p_paid_at then
    raise exception 'Canonical transaction does not match subscription payment';
  end if;

  perform public.apply_ledger_transaction(p_transaction, false, null);

  insert into public.subscription_payments(
    id,user_id,subscription_id,wallet_id,transaction_id,amount,currency,paid_at,idempotency_key
  ) values (
    p_payment_id,v_user,p_subscription_id,p_wallet_id,v_transaction_id,p_amount,p_currency,p_paid_at,trim(p_idempotency_key)
  );
  return p_payment_id;
end;
$$;

create or replace function public.reverse_subscription_payment(p_payment_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := auth.uid();
  v_payment public.subscription_payments%rowtype;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_payment from public.subscription_payments
    where id = p_payment_id and user_id = v_user for update;
  if not found then raise exception 'Subscription payment not found'; end if;
  if v_payment.status = 'reversed' then return; end if;
  if v_payment.transaction_id is not null then
    perform public.apply_ledger_transaction(
      jsonb_build_object('id',v_payment.transaction_id,'user_id',v_user), true, null
    );
  end if;
  update public.subscription_payments
    set status='reversed', reversed_at=statement_timestamp()
    where id=p_payment_id and user_id=v_user;
end;
$$;

revoke all on function public.record_subscription_payment(uuid,uuid,uuid,numeric,text,timestamptz,text,jsonb) from public, anon;
revoke all on function public.reverse_subscription_payment(uuid) from public, anon;
grant execute on function public.record_subscription_payment(uuid,uuid,uuid,numeric,text,timestamptz,text,jsonb) to authenticated;
grant execute on function public.reverse_subscription_payment(uuid) to authenticated;
