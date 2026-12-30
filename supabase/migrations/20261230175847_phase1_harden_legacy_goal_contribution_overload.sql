CREATE OR REPLACE FUNCTION public.apply_goal_contribution(
  p_id uuid,
  p_user uuid,
  p_goal uuid,
  p_wallet uuid,
  p_amount numeric
) RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
BEGIN
  -- Compatibility overload for older clients. Delegate to the current guarded
  -- implementation so this signature cannot bypass ownership or overdraft rules.
  PERFORM public.apply_goal_contribution(
    p_id, p_user, p_goal, p_wallet, p_amount, false
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric)
  IS 'Legacy compatibility overload delegates to the current guarded six-argument RPC; negative-balance protection is always enforced.';
