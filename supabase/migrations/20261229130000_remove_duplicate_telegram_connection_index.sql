-- Remove a redundant non-unique index. The unique constraint already
-- provides the same leading key (telegram_user_id), so this index adds
-- write/storage overhead without an additional lookup path.
DO $$
BEGIN
  IF to_regclass('public.telegram_connections_telegram_user_id_key') IS NULL THEN
    RAISE EXCEPTION 'Expected unique telegram_user_id index is missing; refusing to remove the secondary index';
  END IF;
END
$$;

DROP INDEX IF EXISTS public.idx_telegram_connections_tg_user;
