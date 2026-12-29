-- PRODUCTION-SPECIFIC REVIEWED REMEDIATION DRAFT — NOT APPLIED.
-- Target: mjtibponumrybuddbtph (Production) ONLY.
-- Keep outside supabase/migrations: this must never be replayed on Expensa-Test.
-- Preconditions were observed read-only on 2026-12-29:
--   transfer_between_wallets(uuid,uuid,numeric,text,timestamptz) is SECURITY DEFINER,
--   owner postgres, search_path=public, and EXECUTE is granted to PUBLIC, anon,
--   authenticated, service_role.
--   handle_updated_at() is a trigger function with no pinned search_path.
--
-- This migration deliberately does not replace any function body and does not
-- alter the six legacy service-role-only Telegram functions. Their exact
-- definitions and grants are retained.

BEGIN;

DO $preflight$
DECLARE
  v_transfer oid;
  v_trigger oid;
BEGIN
  SELECT to_regprocedure(
    'public.transfer_between_wallets(uuid,uuid,numeric,text,timestamptz)'
  )::oid INTO v_transfer;

  IF v_transfer IS NOT NULL AND NOT (
    SELECT p.prosecdef FROM pg_proc p WHERE p.oid = v_transfer
  ) THEN
    RAISE EXCEPTION 'Preflight failed: transfer function is no longer SECURITY DEFINER';
  END IF;

  IF v_transfer IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: expected Production transfer SECURITY DEFINER signature not found';
  END IF;

  IF NOT has_function_privilege('anon', v_transfer, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', v_transfer, 'EXECUTE') THEN
    RAISE EXCEPTION 'Preflight failed: transfer EXECUTE grants differ from reviewed Production state';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = v_transfer
      AND r.rolname = 'postgres'
      AND p.proconfig @> ARRAY['search_path=public']
  ) THEN
    RAISE EXCEPTION 'Preflight failed: transfer owner/search_path differ from reviewed Production state';
  END IF;

  SELECT p.oid INTO v_trigger
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'handle_updated_at'
    AND pg_get_function_identity_arguments(p.oid) = ''
    AND p.prorettype = 'trigger'::regtype;

  IF v_trigger IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: expected public.handle_updated_at() trigger function not found';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid = v_trigger
      AND p.proconfig IS NOT NULL
      AND EXISTS (SELECT 1 FROM unnest(p.proconfig) s WHERE s LIKE 'search_path=%')
  ) THEN
    RAISE EXCEPTION 'Preflight failed: handle_updated_at search_path has changed since review';
  END IF;
END;
$preflight$;

-- Keep the RPC available to signed-in users and trusted backend requests,
-- but remove inherited and explicit anonymous access.
REVOKE EXECUTE ON FUNCTION public.transfer_between_wallets(
  uuid, uuid, numeric, text, timestamptz
) FROM PUBLIC, anon;

-- Pin all schemas referenced by the SECURITY DEFINER transfer body.
ALTER FUNCTION public.transfer_between_wallets(
  uuid, uuid, numeric, text, timestamptz
) SET search_path = pg_catalog, public, auth;

-- Trigger body only assigns NEW.updated_at; pin a safe built-in/application path.
ALTER FUNCTION public.handle_updated_at()
SET search_path = pg_catalog, public;

DO $verify$
DECLARE
  v_transfer oid;
  v_trigger oid;
BEGIN
  SELECT 'public.transfer_between_wallets(uuid,uuid,numeric,text,timestamptz)'::regprocedure
    INTO v_transfer;
  SELECT 'public.handle_updated_at()'::regprocedure INTO v_trigger;

  IF has_function_privilege('anon', v_transfer, 'EXECUTE') THEN
    RAISE EXCEPTION 'Verification failed: anon can still execute transfer_between_wallets';
  END IF;
  IF NOT has_function_privilege('authenticated', v_transfer, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_transfer, 'EXECUTE') THEN
    RAISE EXCEPTION 'Verification failed: required transfer grants were lost';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid = v_transfer
      AND p.proconfig @> ARRAY['search_path=pg_catalog, public, auth']
  ) THEN
    RAISE EXCEPTION 'Verification failed: transfer search_path is not pinned as expected';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid = v_trigger
      AND p.proconfig @> ARRAY['search_path=pg_catalog, public']
  ) THEN
    RAISE EXCEPTION 'Verification failed: handle_updated_at search_path is not pinned';
  END IF;
END;
$verify$;

COMMIT;

-- Post-commit review (run separately, read-only):
-- 1. Confirm anon EXECUTE=false, authenticated=true, service_role=true on transfer.
-- 2. Confirm function definitions are otherwise unchanged.
-- 3. Confirm all existing triggers using handle_updated_at still fire in a
--    disposable restore/Test environment before any Production application.
-- 4. Re-run Production security advisor and verify both findings are cleared.
