-- Browser clients never need PostgreSQL TRUNCATE privileges.
-- RLS does not protect against TRUNCATE, so remove this privilege from every
-- current public table while preserving all other table grants.
DO $$
DECLARE
  v_table record;
BEGIN
  FOR v_table IN
    SELECT n.nspname, c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
    ORDER BY c.relname
  LOOP
    EXECUTE format(
      'REVOKE TRUNCATE ON TABLE %I.%I FROM anon, authenticated',
      v_table.nspname,
      v_table.relname
    );
  END LOOP;
END
$$;
