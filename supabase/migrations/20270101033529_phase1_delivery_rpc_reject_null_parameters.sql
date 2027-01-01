-- Reject NULL arguments explicitly: SQL three-valued logic otherwise lets NULL
-- bypass the existing PL/pgSQL range checks.
create or replace function public.claim_reminder_delivery(
  p_user_id uuid, p_reminder_id uuid, p_scheduled_for timestamptz,
  p_channel text, p_lease_seconds integer default 180
)
returns table(delivery_id uuid, delivery_claim_token uuid, delivery_attempt_count integer)
language plpgsql security definer set search_path = ''
as $$
declare v_token uuid := pg_catalog.gen_random_uuid();
begin
  if p_user_id is null or p_reminder_id is null or p_scheduled_for is null
     or p_channel is null or p_channel not in ('in_app','push')
     or p_lease_seconds is null or p_lease_seconds < 30 or p_lease_seconds > 900 then
    raise exception 'Invalid reminder delivery claim parameters';
  end if;
  return query
  insert into public.reminder_delivery_logs
    (user_id, reminder_id, scheduled_for, channel, status, attempt_count, claim_token, claimed_at, next_attempt_at, error_message)
  values (p_user_id, p_reminder_id, p_scheduled_for, p_channel, 'processing', 1, v_token, pg_catalog.now(), null, null)
  on conflict (reminder_id, scheduled_for, channel) do update
    set status='processing', attempt_count=public.reminder_delivery_logs.attempt_count+1,
        claim_token=v_token, claimed_at=pg_catalog.now(), next_attempt_at=null, error_message=null
    where (public.reminder_delivery_logs.status='failed'
       or (public.reminder_delivery_logs.status='processing'
           and public.reminder_delivery_logs.claimed_at < pg_catalog.now() - pg_catalog.make_interval(secs => p_lease_seconds)))
      and public.reminder_delivery_logs.attempt_count < 8
      and (public.reminder_delivery_logs.next_attempt_at is null or public.reminder_delivery_logs.next_attempt_at <= pg_catalog.now())
    returning id, claim_token, attempt_count;
end; $$;

create or replace function public.finalize_reminder_delivery(
  p_delivery_id uuid, p_claim_token uuid, p_status text,
  p_error_message text default null, p_retry_after_seconds integer default 60
)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if p_delivery_id is null or p_claim_token is null or p_status is null
     or p_status not in ('sent','failed','skipped') or p_retry_after_seconds is null
     or p_retry_after_seconds < 1 or p_retry_after_seconds > 3600 then
    raise exception 'Invalid reminder delivery finalization parameters';
  end if;
  update public.reminder_delivery_logs
     set status=p_status,
         error_message=case when p_status='failed' then left(coalesce(p_error_message,'Delivery failed'),1000) else null end,
         next_attempt_at=case when p_status='failed' then pg_catalog.now()+pg_catalog.make_interval(secs => p_retry_after_seconds) else null end,
         finalized_at=pg_catalog.now(),
         delivered_at=case when p_status='sent' then pg_catalog.now() else delivered_at end,
         claim_token=null, claimed_at=null
   where id=p_delivery_id and claim_token=p_claim_token and status='processing';
  get diagnostics v_rows = row_count;
  return v_rows=1;
end; $$;

create or replace function public.claim_telegram_budget_alert(
  p_user_id uuid, p_budget_id uuid, p_threshold integer, p_budget_period text,
  p_lease_seconds integer default 180
)
returns table(alert_id uuid, alert_claim_token uuid, alert_attempt_count integer)
language plpgsql security definer set search_path = ''
as $$
declare v_token uuid := pg_catalog.gen_random_uuid();
begin
  if p_user_id is null or p_budget_id is null or p_budget_period is null
     or p_threshold is null or p_threshold not in (50,75,90,100,101)
     or p_lease_seconds is null or p_lease_seconds < 30 or p_lease_seconds > 900 then
    raise exception 'Invalid Telegram alert claim parameters';
  end if;
  return query
  insert into public.telegram_alert_logs
    (user_id, budget_id, threshold, budget_period, status, attempt_count, claim_token, claimed_at, next_attempt_at, error_message)
  values (p_user_id, p_budget_id, p_threshold, p_budget_period, 'processing', 1, v_token, pg_catalog.now(), null, null)
  on conflict (user_id, budget_id, threshold, budget_period) do update
    set status='processing', attempt_count=public.telegram_alert_logs.attempt_count+1,
        claim_token=v_token, claimed_at=pg_catalog.now(), next_attempt_at=null, error_message=null
    where (public.telegram_alert_logs.status='failed'
       or (public.telegram_alert_logs.status='processing'
           and public.telegram_alert_logs.claimed_at < pg_catalog.now() - pg_catalog.make_interval(secs => p_lease_seconds)))
      and public.telegram_alert_logs.attempt_count < 8
      and (public.telegram_alert_logs.next_attempt_at is null or public.telegram_alert_logs.next_attempt_at <= pg_catalog.now())
    returning id, claim_token, attempt_count;
end; $$;

create or replace function public.finalize_telegram_budget_alert(
  p_alert_id uuid, p_claim_token uuid, p_status text,
  p_error_message text default null, p_retry_after_seconds integer default 60
)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if p_alert_id is null or p_claim_token is null or p_status is null
     or p_status not in ('sent','failed','skipped') or p_retry_after_seconds is null
     or p_retry_after_seconds < 1 or p_retry_after_seconds > 3600 then
    raise exception 'Invalid Telegram alert finalization parameters';
  end if;
  update public.telegram_alert_logs
     set status=p_status,
         error_message=case when p_status='failed' then left(coalesce(p_error_message,'Telegram delivery failed'),1000) else null end,
         next_attempt_at=case when p_status='failed' then pg_catalog.now()+pg_catalog.make_interval(secs => p_retry_after_seconds) else null end,
         finalized_at=pg_catalog.now(),
         sent_at=case when p_status='sent' then pg_catalog.now() else sent_at end,
         claim_token=null, claimed_at=null
   where id=p_alert_id and claim_token=p_claim_token and status='processing';
  get diagnostics v_rows = row_count;
  return v_rows=1;
end; $$;

revoke all on function public.claim_reminder_delivery(uuid,uuid,timestamptz,text,integer) from public, anon, authenticated;
revoke all on function public.finalize_reminder_delivery(uuid,uuid,text,text,integer) from public, anon, authenticated;
revoke all on function public.claim_telegram_budget_alert(uuid,uuid,integer,text,integer) from public, anon, authenticated;
revoke all on function public.finalize_telegram_budget_alert(uuid,uuid,text,text,integer) from public, anon, authenticated;
grant execute on function public.claim_reminder_delivery(uuid,uuid,timestamptz,text,integer) to service_role;
grant execute on function public.finalize_reminder_delivery(uuid,uuid,text,text,integer) to service_role;
grant execute on function public.claim_telegram_budget_alert(uuid,uuid,integer,text,integer) to service_role;
grant execute on function public.finalize_telegram_budget_alert(uuid,uuid,text,text,integer) to service_role;
