-- Trusted database scheduler for recurring wallet transfers.
create extension if not exists pg_cron with schema pg_catalog;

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
  if v_user is null and v_role <> 'service_role' and session_user <> 'postgres' then
    raise exception 'Authentication required';
  end if;
  if p_schedule_id is null or p_scheduled_for is null then
    raise exception 'Schedule and occurrence time are required';
  end if;
  select * into v_schedule from public.recurring_wallet_transfers where id = p_schedule_id for update;
  if not found then raise exception 'Recurring transfer not found'; end if;
  if v_user is not null and v_schedule.user_id <> v_user then raise exception 'Unauthorized'; end if;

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
  if v_schedule.status <> 'active' then return jsonb_build_object('status',v_schedule.status); end if;
  if v_schedule.next_run_at is null or p_scheduled_for <> v_schedule.next_run_at then
    raise exception 'Occurrence does not match the schedule next-run time';
  end if;
  if p_scheduled_for > statement_timestamp() then raise exception 'Cannot execute a future occurrence'; end if;
  if not exists (
    select 1 from public.wallets source
    join public.wallets destination on destination.id = v_schedule.to_wallet_id
    where source.id = v_schedule.from_wallet_id
      and source.user_id = v_schedule.user_id
      and destination.user_id = v_schedule.user_id
      and source.currency = v_schedule.currency
      and destination.currency = v_schedule.currency
  ) then raise exception 'Source and destination wallets must belong to the user and use the schedule currency'; end if;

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
        'id',v_tx_id,'user_id',v_schedule.user_id,'type','transfer',
        'amount',v_schedule.amount,'description',v_schedule.description,
        'wallet_id',v_schedule.from_wallet_id,'to_wallet_id',v_schedule.to_wallet_id,
        'occurred_at',p_scheduled_for,'memo','Recurring transfer',
        'is_recurring',true,'recurring_interval',v_schedule.cadence,
        'allow_negative',v_schedule.allow_negative
      ), false, null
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
      set next_run_at = case when v_schedule.end_at is not null and v_next > v_schedule.end_at then null else v_next end,
          status = case when v_schedule.end_at is not null and v_next > v_schedule.end_at then 'completed' else 'active' end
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
      set status='failed', amount=excluded.amount, currency=excluded.currency,
          error_message=excluded.error_message, retry_after=excluded.retry_after;
    return jsonb_build_object('status','failed','error',v_error,'retry_after',statement_timestamp() + interval '5 minutes');
  end;
end;
$$;

create or replace function public.process_due_recurring_wallet_transfers(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_schedule record;
  v_result jsonb;
  v_processed integer := 0;
  v_executed integer := 0;
  v_failed integer := 0;
begin
  if session_user <> 'postgres'
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'Unauthorized scheduler invocation';
  end if;
  for v_schedule in
    select id, next_run_at
    from public.recurring_wallet_transfers
    where status='active' and next_run_at is not null and next_run_at <= statement_timestamp()
    order by next_run_at
    limit greatest(1, least(coalesce(p_limit,100),500))
    for update skip locked
  loop
    v_result := public.execute_recurring_wallet_transfer(v_schedule.id, v_schedule.next_run_at);
    v_processed := v_processed + 1;
    if v_result->>'status' = 'executed' then v_executed := v_executed + 1;
    elsif v_result->>'status' = 'failed' then v_failed := v_failed + 1;
    end if;
  end loop;
  return jsonb_build_object('processed',v_processed,'executed',v_executed,'failed',v_failed);
end;
$$;

revoke all on function public.process_due_recurring_wallet_transfers(integer) from public, anon, authenticated;
grant execute on function public.process_due_recurring_wallet_transfers(integer) to service_role;

do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id from cron.job
    where jobname = 'expensa-process-recurring-wallet-transfers';
  if v_job_id is not null then perform cron.unschedule(v_job_id); end if;
  perform cron.schedule(
    'expensa-process-recurring-wallet-transfers',
    '*/5 * * * *',
    'select public.process_due_recurring_wallet_transfers();'
  );
end;
$$;
