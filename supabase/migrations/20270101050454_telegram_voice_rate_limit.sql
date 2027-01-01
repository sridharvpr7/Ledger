create table if not exists public.telegram_voice_rate_limits (
  telegram_user_id bigint not null,
  telegram_update_id bigint not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (telegram_user_id, telegram_update_id)
);
create index if not exists idx_telegram_voice_rate_limits_user_created
  on public.telegram_voice_rate_limits(user_id, created_at desc);
alter table public.telegram_voice_rate_limits enable row level security;
revoke all on table public.telegram_voice_rate_limits from public, anon, authenticated;
grant all on table public.telegram_voice_rate_limits to service_role;

create or replace function public.claim_telegram_voice_request(
  p_user_id uuid,
  p_telegram_user_id bigint,
  p_telegram_update_id bigint
) returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
declare
  v_count integer;
  v_oldest timestamptz;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'Unauthorized';
  end if;
  if p_user_id is null or p_telegram_user_id is null or p_telegram_update_id is null then
    raise exception 'Invalid voice rate-limit request';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_telegram_user_id::text, 0));
  delete from public.telegram_voice_rate_limits
   where telegram_user_id = p_telegram_user_id
     and created_at < now() - interval '1 day';

  select count(*)::integer, min(created_at)
    into v_count, v_oldest
    from public.telegram_voice_rate_limits
   where telegram_user_id = p_telegram_user_id
     and created_at > now() - interval '1 minute';

  if v_count >= 5 then
    return jsonb_build_object(
      'allowed', false,
      'retry_after_seconds', greatest(1, ceil(extract(epoch from (v_oldest + interval '1 minute' - now())))::integer)
    );
  end if;

  insert into public.telegram_voice_rate_limits(telegram_user_id, telegram_update_id, user_id)
  values(p_telegram_user_id, p_telegram_update_id, p_user_id)
  on conflict (telegram_user_id, telegram_update_id) do nothing;

  return jsonb_build_object('allowed', true, 'remaining', greatest(0, 4 - v_count));
end;
$function$;
revoke all on function public.claim_telegram_voice_request(uuid,bigint,bigint) from public, anon, authenticated;
grant execute on function public.claim_telegram_voice_request(uuid,bigint,bigint) to service_role;
