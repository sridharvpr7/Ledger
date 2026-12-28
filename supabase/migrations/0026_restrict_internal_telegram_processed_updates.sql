-- Keep the internal Telegram update-deduplication table out of the client API.
-- RLS is enabled with no client policies, but table-level grants should also
-- follow least privilege so anon/authenticated cannot address it directly.
REVOKE ALL PRIVILEGES ON TABLE public.telegram_processed_updates
  FROM PUBLIC, anon, authenticated;

-- The server-side webhook/worker uses the service role for deduplication.
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.telegram_processed_updates
  TO service_role;
