-- Replace the deprecated auth.role() check in the challenge deletion SECURITY DEFINER RPC.
-- This migration is intentionally ordered after 20261228083840_secure_challenge_deletion.sql.
-- It is idempotent for environments where the function already uses auth.jwt().
-- The function body is read from the installed definition so its financial and
-- private authorization logic is preserved verbatim; only identity expressions change.

do $migration$
declare
  v_function oid := to_regprocedure('public.delete_saving_challenge(uuid,uuid)');
  v_definition text;
begin
  if v_function is null then
    raise exception 'Expected public.delete_saving_challenge(uuid,uuid) before role-claim hardening';
  end if;

  v_definition := pg_get_functiondef(v_function);

  v_definition := replace(
    v_definition,
    $old$coalesce(auth.role(), '') <> 'service_role'$old$,
    $new$coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role'$new$
  );
  v_definition := replace(
    v_definition,
    $old$auth.uid() is distinct from p_user$old$,
    $new$(select auth.uid()) is distinct from p_user$new$
  );

  if position('auth.role()' in v_definition) > 0 then
    raise exception 'Deprecated auth.role() remains in delete_saving_challenge';
  end if;
  if position('auth.jwt()' in v_definition) = 0 then
    raise exception 'Expected JWT role claim check was not found in delete_saving_challenge';
  end if;

  execute v_definition;
end
$migration$;

revoke all on function public.delete_saving_challenge(uuid, uuid) from public, anon;
grant execute on function public.delete_saving_challenge(uuid, uuid) to authenticated, service_role;
