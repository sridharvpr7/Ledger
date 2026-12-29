-- Production-specific RLS initplan optimization.
-- Captured Production currently has 30 public policies using auth.uid().
-- The ordered feature catch-up also introduces exactly two history-table policies
-- (goal_transactions and loan_transactions), so 30 or that known 32-policy state
-- is accepted. Any other inventory fails closed.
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

  if v_count not in (30, 32) then
    raise exception
      'Expected 30 Production auth.uid() policies, or 32 after goal/loan history catch-up; found %. Refusing schema-drifted RLS optimization.',
      v_count;
  end if;

  if v_count = 32 and (
    (select count(*)
       from pg_policies
      where schemaname = 'public'
        and (
          (tablename = 'goal_transactions' and policyname = 'Users manage own goal_transactions')
          or
          (tablename = 'loan_transactions' and policyname = 'Users manage own loan_transactions')
        )
        and (
          coalesce(qual, '') like '%auth.uid()%'
          or coalesce(with_check, '') like '%auth.uid()%'
        )
    ) <> 2
  ) then
    raise exception
      'The two expected goal/loan history policies are not present; refusing schema-drifted RLS optimization';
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
      v_using := replace(v_policy.qual, 'auth.uid()', '(select auth.uid())');
      v_clauses := v_clauses || format(' USING (%s)', v_using);
    end if;

    if v_policy.with_check is not null then
      v_check := replace(v_policy.with_check, 'auth.uid()', '(select auth.uid())');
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
