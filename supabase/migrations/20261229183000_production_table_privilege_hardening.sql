-- Harden direct client privileges on Production tables whose RLS policies are
-- intentionally read-only or expose only a limited subset of operations.
-- This migration is deliberately fail-closed and changes no row data.

DO $$
DECLARE
  v_required text[] := ARRAY[
    'amfi_sync_status',
    'market_symbols',
    'mutual_fund_nav_history',
    'mutual_fund_schemes',
    'telegram_alert_logs',
    'telegram_undo_tokens',
    'profiles',
    'reminder_delivery_logs',
    'telegram_connections'
  ];
  v_missing text[];
  v_unprotected text[];
  v_unexpected_policy text[];
BEGIN
  SELECT array_agg(t.name ORDER BY t.name)
    INTO v_missing
  FROM unnest(v_required) AS t(name)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = t.name
      AND c.relkind IN ('r', 'p')
  );

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Production privilege hardening aborted; missing tables: %', v_missing;
  END IF;

  SELECT array_agg(t.name ORDER BY t.name)
    INTO v_unprotected
  FROM unnest(v_required) AS t(name)
  JOIN pg_class c ON c.relname = t.name
  JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
  WHERE NOT c.relrowsecurity;

  IF v_unprotected IS NOT NULL THEN
    RAISE EXCEPTION 'Production privilege hardening aborted; RLS is disabled on: %', v_unprotected;
  END IF;

  -- These six tables must remain read-only for browser clients.
  SELECT array_agg(c.relname ORDER BY c.relname)
    INTO v_unexpected_policy
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_policy p ON p.polrelid = c.oid
  WHERE n.nspname = 'public'
    AND c.relname = ANY(ARRAY[
      'amfi_sync_status',
      'market_symbols',
      'mutual_fund_nav_history',
      'mutual_fund_schemes',
      'telegram_alert_logs',
      'telegram_undo_tokens'
    ])
    AND p.polcmd <> 'r';

  IF v_unexpected_policy IS NOT NULL THEN
    RAISE EXCEPTION 'Production privilege hardening aborted; unexpected write policies on: %', v_unexpected_policy;
  END IF;

  -- Delivery logs are append-only; Telegram connection creation/update is server-only.
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname='public' AND c.relname='reminder_delivery_logs' AND p.polcmd='a'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname='public' AND c.relname='telegram_connections' AND p.polcmd='d'
  ) THEN
    RAISE EXCEPTION 'Production privilege hardening aborted; limited-write policy inventory differs from expectations';
  END IF;
END
$$;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE
  public.amfi_sync_status,
  public.market_symbols,
  public.mutual_fund_nav_history,
  public.mutual_fund_schemes,
  public.telegram_alert_logs,
  public.telegram_undo_tokens
FROM anon, authenticated;

-- New objects created by the Production migration owner must default to
-- no browser-role access; each future table/function/sequence gets explicit grants.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

REVOKE DELETE ON TABLE public.profiles FROM anon, authenticated;
REVOKE UPDATE, DELETE ON TABLE public.reminder_delivery_logs FROM anon, authenticated;
REVOKE INSERT, UPDATE ON TABLE public.telegram_connections FROM anon, authenticated;
