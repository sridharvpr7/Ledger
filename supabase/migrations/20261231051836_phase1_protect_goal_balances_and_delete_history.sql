-- Keep goal balances and contribution history behind owner-checked RPCs.
REVOKE UPDATE ON TABLE public.goals FROM PUBLIC, anon, authenticated;
GRANT UPDATE (name, icon, color, target_amount, target_date, description, image_url)
  ON TABLE public.goals TO authenticated;
REVOKE DELETE ON TABLE public.goals FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.keep_goal_history_intact()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.goal_transactions WHERE goal_id = OLD.id)
     AND EXISTS (SELECT 1 FROM auth.users WHERE id = OLD.user_id) THEN
    RAISE EXCEPTION 'Goal contribution history cannot be deleted';
  END IF;
  RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION public.keep_goal_history_intact() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS keep_goal_history_intact ON public.goals;
CREATE TRIGGER keep_goal_history_intact
BEFORE DELETE ON public.goals
FOR EACH ROW EXECUTE FUNCTION public.keep_goal_history_intact();

CREATE OR REPLACE FUNCTION public.delete_empty_goal(p_goal uuid, p_user uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := coalesce(auth.jwt() ->> 'role', nullif(current_setting('role', true), ''), '');
  g public.goals%rowtype;
BEGIN
  IF p_user IS NULL OR (v_role <> 'service_role' AND v_uid IS DISTINCT FROM p_user) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  SELECT * INTO g
  FROM public.goals
  WHERE id = p_goal AND user_id = p_user
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF g.current_amount <> 0 THEN
    RAISE EXCEPTION 'Funded goals cannot be deleted';
  END IF;
  DELETE FROM public.goals WHERE id = p_goal AND user_id = p_user;
END;
$function$;
REVOKE ALL ON FUNCTION public.delete_empty_goal(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_empty_goal(uuid, uuid) TO authenticated, service_role;

ALTER FUNCTION public.apply_saving_challenge(uuid, jsonb) RENAME TO apply_saving_challenge_impl;
REVOKE ALL ON FUNCTION public.apply_saving_challenge_impl(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.apply_saving_challenge(p_user uuid, p_action jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := coalesce(auth.jwt() ->> 'role', nullif(current_setting('role', true), ''), '');
BEGIN
  IF p_user IS NULL OR (v_role <> 'service_role' AND v_uid IS DISTINCT FROM p_user) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  RETURN public.apply_saving_challenge_impl(p_user, p_action);
END;
$function$;
REVOKE ALL ON FUNCTION public.apply_saving_challenge(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_saving_challenge(uuid, jsonb) TO authenticated, service_role;

COMMENT ON FUNCTION public.apply_saving_challenge(uuid, jsonb)
  IS 'Owner-checked SECURITY DEFINER wrapper for atomic saving-challenge operations.';

NOTIFY pgrst, 'reload schema';
