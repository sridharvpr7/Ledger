-- Preserve the legacy 9-argument RPC signature while enforcing the
-- negative-balance guard added to the 10-argument implementation.
-- Older Edge Function versions may still call the 9-argument overload.

CREATE OR REPLACE FUNCTION public.confirm_telegram_receipt(
  p_receipt_id uuid,
  p_user_id uuid,
  p_telegram_user_id bigint DEFAULT NULL,
  p_wallet_id uuid DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_merchant text DEFAULT NULL,
  p_amount numeric DEFAULT NULL,
  p_date date DEFAULT NULL,
  p_memo text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.confirm_telegram_receipt(
    p_receipt_id,
    p_user_id,
    p_telegram_user_id,
    p_wallet_id,
    p_category_id,
    p_merchant,
    p_amount,
    p_date,
    p_memo,
    false
  );
$$;

REVOKE ALL ON FUNCTION public.confirm_telegram_receipt(
  uuid, uuid, bigint, uuid, uuid, text, numeric, date, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.confirm_telegram_receipt(
  uuid, uuid, bigint, uuid, uuid, text, numeric, date, text
) TO service_role;
