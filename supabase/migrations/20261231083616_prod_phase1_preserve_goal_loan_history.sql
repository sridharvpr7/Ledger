-- Additive Production counterpart of the Test-verified financial history guards.
-- These guards preserve history on ordinary parent deletion while allowing
-- Auth-user deletion cascades after the Auth row has been removed.

CREATE OR REPLACE FUNCTION public.keep_goal_history_intact()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.goal_transactions
    WHERE goal_id = OLD.id
  ) AND EXISTS (
    SELECT 1 FROM auth.users WHERE id = OLD.user_id
  ) THEN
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

CREATE OR REPLACE FUNCTION public.keep_loan_history_intact()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.loan_transactions
    WHERE loan_id = OLD.id
      AND user_id = OLD.user_id
  ) AND EXISTS (
    SELECT 1 FROM auth.users WHERE id = OLD.user_id
  ) THEN
    RAISE EXCEPTION 'Loans with repayment or adjustment history cannot be deleted';
  END IF;
  RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION public.keep_loan_history_intact() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS keep_loan_history_intact ON public.loans;
CREATE TRIGGER keep_loan_history_intact
BEFORE DELETE ON public.loans
FOR EACH ROW EXECUTE FUNCTION public.keep_loan_history_intact();
