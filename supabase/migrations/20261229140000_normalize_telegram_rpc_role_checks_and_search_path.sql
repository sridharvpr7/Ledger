-- Normalize the legacy Production Telegram SECURITY DEFINER RPCs.
-- Expensa-Test may already have the role-check migration applied.
DO $$
DECLARE
  r record;
  v_expected_names text[] := ARRAY[
    'apply_telegram_transaction_action',
    'confirm_telegram_receipt',
    'confirm_telegram_transaction',
    'create_ai_category_safe',
    'save_telegram_transaction_instant',
    'undo_telegram_transaction'
  ];
  v_name_count integer;
  v_legacy_count integer;
BEGIN
  SELECT count(DISTINCT p.proname)
    INTO v_name_count
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.prokind = 'f'
     AND p.proname = ANY(v_expected_names);

  IF v_name_count <> 6 THEN
    RAISE EXCEPTION 'Expected six Telegram RPC names, found %; aborting', v_name_count;
  END IF;

  SELECT count(*)
    INTO v_legacy_count
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.prokind = 'f'
     AND p.proname = ANY(v_expected_names)
     AND pg_get_functiondef(p.oid) LIKE '%auth.role()%';

  IF v_legacy_count NOT IN (0, 6) THEN
    RAISE EXCEPTION 'Expected either zero or six legacy auth.role() checks, found %; aborting', v_legacy_count;
  END IF;

  -- A zero count is the expected already-hardened Test state.
  IF v_legacy_count = 6 THEN
    FOR r IN
      SELECT p.oid, p.oid::regprocedure AS signature
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.prokind = 'f'
         AND p.proname = ANY(v_expected_names)
         AND pg_get_functiondef(p.oid) LIKE '%auth.role()%'
       ORDER BY p.proname
    LOOP
      EXECUTE replace(
        pg_get_functiondef(r.oid),
        'auth.role()',
        '(select auth.jwt() ->> ''role'')'
      );
      EXECUTE format(
        'ALTER FUNCTION %s SET search_path = pg_catalog, public',
        r.signature
      );
    END LOOP;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname = ANY(v_expected_names)
       AND (
         NOT p.prosecdef
         OR has_function_privilege('anon', p.oid, 'EXECUTE')
         OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
         OR NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
         OR pg_get_functiondef(p.oid) LIKE '%auth.role()%'
       )
  ) THEN
    RAISE EXCEPTION 'Telegram RPC security postcondition failed; aborting';
  END IF;
END;
$$;
