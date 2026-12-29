-- Replace deprecated auth.role() checks in server-only Telegram RPCs.
-- The JWT role claim is the canonical PostgREST/Supabase role source.
-- Preserve SECURITY DEFINER, pinned search_path, and existing service_role-only checks.
do $$
declare
  r record;
  v_definition text;
  v_count integer;
begin
  select count(*)
    into v_count
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prokind = 'f'
     and pg_get_functiondef(p.oid) like '%auth.role()%';

  if v_count <> 7 then
    raise exception 'Expected 7 deprecated auth.role functions, found %; aborting', v_count;
  end if;

  for r in
    select p.oid
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind = 'f'
       and pg_get_functiondef(p.oid) like '%auth.role()%'
     order by p.oid
  loop
    v_definition := replace(
      pg_get_functiondef(r.oid),
      'auth.role()',
      '(select auth.jwt() ->> ''role'')'
    );
    execute v_definition;
  end loop;
end;
$$;
