-- Production-specific RLS initplan optimization.
-- Captured Production currently has 30 public policies using auth.uid().
-- This migration is deliberately guarded: it must fail closed if the target
-- schema has drifted, rather than silently applying to a different policy set.
-- It preserves each policy's table, name, command, roles, and ownership logic.

begin;

do $$
declare
  v_policy record;
  v_count integer;
  v_using text;
  v_check text;
  v_clauses text;
begin
  select count(*)
    into v_count
    from pg_policies
   where schemaname = 'public'
     and (
       coalesce(qual, '') like '%auth.uid()%'
       or coalesce(with_check, '') like '%auth.uid()%'
     );

  if v_count <> 30 then
    raise exception
      'Expected exactly 30 Production auth.uid() policies; found %. Refusing schema-drifted RLS optimization.',
      v_count;
  end if;

  for v_policy in
    select tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and (
         coalesce(qual, '') like '%auth.uid()%'
         or coalesce(with_check, '') like '%auth.uid()%'
       )
     order by tablename, policyname
  loop
    v_clauses := '';

    if v_policy.qual is not null then
      v_using := regexp_replace(
        v_policy.qual,
        'auth\.uid\(\)',
        '(select auth.uid())',
        'g'
      );
      v_clauses := v_clauses || format(' USING (%s)', v_using);
    end if;

    if v_policy.with_check is not null then
      v_check := regexp_replace(
        v_policy.with_check,
        'auth\.uid\(\)',
        '(select auth.uid())',
        'g'
      );
      v_clauses := v_clauses || format(' WITH CHECK (%s)', v_check);
    end if;

    execute format(
      'ALTER POLICY %I ON %I.%I%s',
      v_policy.policyname,
      'public',
      v_policy.tablename,
      v_clauses
    );
  end loop;
end
$$;

commit;
