-- Recurring wallet-to-wallet transfers with atomic, retry-safe occurrences.
create table if not exists public.recurring_wallet_transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  from_wallet_id uuid not null references public.wallets(id) on delete restrict,
  to_wallet_id uuid not null references public.wallets(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  currency text not null check (currency in ('INR','USD','EUR','GBP')),
  timezone text not null default 'Asia/Kolkata',
  description text not null default 'Recurring wallet transfer',
  cadence text not null check (cadence in ('daily','weekly','monthly','yearly')),
  start_at timestamptz not null,
  next_run_at timestamptz,
  end_at timestamptz,
  status text not null default 'active' check (status in ('active','paused','cancelled','completed')),
  allow_negative boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recurring_wallet_transfer_distinct_wallets check (from_wallet_id <> to_wallet_id),
  constraint recurring_wallet_transfer_end_after_start check (end_at is null or end_at >= start_at),
  constraint recurring_wallet_transfer_active_has_next_run check (status <> 'active' or next_run_at is not null)
);

create index if not exists idx_recurring_wallet_transfers_due
  on public.recurring_wallet_transfers(next_run_at)
  where status = 'active' and next_run_at is not null;
create index if not exists idx_recurring_wallet_transfers_user
  on public.recurring_wallet_transfers(user_id, created_at desc);

drop trigger if exists recurring_wallet_transfers_updated_at on public.recurring_wallet_transfers;
create trigger recurring_wallet_transfers_updated_at
  before update on public.recurring_wallet_transfers
  for each row execute function public.handle_updated_at();

alter table public.recurring_wallet_transfers enable row level security;
drop policy if exists "Users manage own recurring wallet transfers" on public.recurring_wallet_transfers;
create policy "Users manage own recurring wallet transfers"
  on public.recurring_wallet_transfers for all
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.wallets w
      where w.id = from_wallet_id and w.user_id = (select auth.uid()) and w.currency = recurring_wallet_transfers.currency
    )
    and exists (
      select 1 from public.wallets w
      where w.id = to_wallet_id and w.user_id = (select auth.uid()) and w.currency = currency
    )
  );
revoke all on public.recurring_wallet_transfers from anon;
grant select, insert, update, delete on public.recurring_wallet_transfers to authenticated;

create table if not exists public.recurring_wallet_transfer_occurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  schedule_id uuid references public.recurring_wallet_transfers(id) on delete set null,
  transaction_id uuid references public.transactions(id) on delete set null,
  idempotency_key text not null,
  scheduled_for timestamptz not null,
  amount numeric(14,2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  currency text not null check (currency in ('INR','USD','EUR','GBP')),
  status text not null check (status in ('executed','failed')),
  error_message text,
  retry_after timestamptz,
  created_at timestamptz not null default now(),
  constraint recurring_transfer_occurrence_user_key unique (user_id, idempotency_key)
);

create index if not exists idx_recurring_transfer_occurrences_schedule
  on public.recurring_wallet_transfer_occurrences(user_id, schedule_id, scheduled_for desc);
create index if not exists idx_recurring_transfer_occurrences_transaction
  on public.recurring_wallet_transfer_occurrences(transaction_id)
  where transaction_id is not null;

alter table public.recurring_wallet_transfer_occurrences enable row level security;
drop policy if exists "Users view own recurring transfer occurrences" on public.recurring_wallet_transfer_occurrences;
create policy "Users view own recurring transfer occurrences"
  on public.recurring_wallet_transfer_occurrences for select
  using ((select auth.uid()) = user_id);
revoke all on public.recurring_wallet_transfer_occurrences from anon, authenticated;
grant select on public.recurring_wallet_transfer_occurrences to authenticated;

create or replace function public.execute_recurring_wallet_transfer(
  p_schedule_id uuid,
  p_scheduled_for timestamptz
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := auth.uid();
  v_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_schedule public.recurring_wallet_transfers%rowtype;
  v_existing public.recurring_wallet_transfer_occurrences%rowtype;
  v_key text;
  v_tx_id uuid;
  v_next timestamptz;
  v_error text;
begin
  if v_user is null and v_role <> 'service_role' then
    raise exception 'Authentication required';
  end if;
  if p_schedule_id is null or p_scheduled_for is null then
    raise exception 'Schedule and occurrence time are required';
  end if;

  select * into v_schedule
    from public.recurring_wallet_transfers
    where id = p_schedule_id
    for update;
  if not found then raise exception 'Recurring transfer not found'; end if;
  if v_user is not null and v_schedule.user_id <> v_user then
    raise exception 'Unauthorized';
  end if;

  v_key := v_schedule.id::text || ':' ||
    to_char(p_scheduled_for at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  select * into v_existing from public.recurring_wallet_transfer_occurrences
    where user_id = v_schedule.user_id and idempotency_key = v_key;
  if found and v_existing.status = 'executed' then
    return jsonb_build_object('status','executed','occurrence_id',v_existing.id,
      'transaction_id',v_existing.transaction_id,'idempotent',true);
  end if;
  if found and v_existing.retry_after is not null and v_existing.retry_after > statement_timestamp() then
    return jsonb_build_object('status','retry_wait','retry_after',v_existing.retry_after);
  end if;
  if v_schedule.status <> 'active' then
    return jsonb_build_object('status',v_schedule.status);
  end if;
  if v_schedule.next_run_at is null or p_scheduled_for <> v_schedule.next_run_at then
    raise exception 'Occurrence does not match the schedule next-run time';
  end if;
  if p_scheduled_for > statement_timestamp() then
    raise exception 'Cannot execute a future occurrence';
  end if;
  if not exists (
    select 1 from public.wallets source
    join public.wallets destination on destination.id = v_schedule.to_wallet_id
    where source.id = v_schedule.from_wallet_id
      and source.user_id = v_schedule.user_id
      and destination.user_id = v_schedule.user_id
      and source.currency = v_schedule.currency
      and destination.currency = v_schedule.currency
  ) then
    raise exception 'Source and destination wallets must belong to the user and use the schedule currency';
  end if;

  v_tx_id := gen_random_uuid();
  v_next := case v_schedule.cadence
    when 'daily' then ((p_scheduled_for at time zone v_schedule.timezone) + interval '1 day') at time zone v_schedule.timezone
    when 'weekly' then ((p_scheduled_for at time zone v_schedule.timezone) + interval '1 week') at time zone v_schedule.timezone
    when 'monthly' then ((p_scheduled_for at time zone v_schedule.timezone) + interval '1 month') at time zone v_schedule.timezone
    when 'yearly' then ((p_scheduled_for at time zone v_schedule.timezone) + interval '1 year') at time zone v_schedule.timezone
  end;

  begin
    perform public.apply_ledger_transaction(
      jsonb_build_object(
        'id',v_tx_id,
        'user_id',v_schedule.user_id,
        'type','transfer',
        'amount',v_schedule.amount,
        'description',v_schedule.description,
        'wallet_id',v_schedule.from_wallet_id,
        'to_wallet_id',v_schedule.to_wallet_id,
        'occurred_at',p_scheduled_for,
        'memo','Recurring transfer',
        'is_recurring',true,
        'recurring_interval',v_schedule.cadence,
        'allow_negative',v_schedule.allow_negative
      ),
      false,
      null
    );

    insert into public.recurring_wallet_transfer_occurrences(
      user_id,schedule_id,transaction_id,idempotency_key,scheduled_for,amount,currency,status
    ) values (
      v_schedule.user_id,v_schedule.id,v_tx_id,v_key,p_scheduled_for,
      v_schedule.amount,v_schedule.currency,'executed'
    )
    on conflict (user_id,idempotency_key) do update
      set status='executed', transaction_id=excluded.transaction_id,
          amount=excluded.amount, currency=excluded.currency,
          error_message=null, retry_after=null;

    update public.recurring_wallet_transfers
      set next_run_at = case
            when v_schedule.end_at is not null and v_next > v_schedule.end_at then null
            else v_next
          end,
          status = case
            when v_schedule.end_at is not null and v_next > v_schedule.end_at then 'completed'
            else 'active'
          end
      where id=v_schedule.id;

    return jsonb_build_object('status','executed','transaction_id',v_tx_id,'idempotent',false);
  exception when others then
    v_error := left(sqlerrm,1000);
    insert into public.recurring_wallet_transfer_occurrences(
      user_id,schedule_id,idempotency_key,scheduled_for,amount,currency,status,error_message,retry_after
    ) values (
      v_schedule.user_id,v_schedule.id,v_key,p_scheduled_for,
      v_schedule.amount,v_schedule.currency,'failed',v_error,statement_timestamp() + interval '5 minutes'
    )
    on conflict (user_id,idempotency_key) do update
      set status='failed', error_message=excluded.error_message,
          retry_after=excluded.retry_after;
    return jsonb_build_object('status','failed','error',v_error,'retry_after',statement_timestamp() + interval '5 minutes');
  end;
end;
$$;

revoke all on function public.execute_recurring_wallet_transfer(uuid,timestamptz) from public, anon;
grant execute on function public.execute_recurring_wallet_transfer(uuid,timestamptz) to authenticated, service_role;