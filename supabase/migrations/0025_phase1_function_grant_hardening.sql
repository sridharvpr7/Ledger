-- 0025: Tighten API execution grants and pin helper-function search paths.
-- Additive hardening only. Apply to Expensa-Test first; Production requires separate approval.

-- Trigger-only helpers do not need to be directly callable through PostgREST.
alter function public.keep_financial_payment_intact()
  set search_path = pg_catalog, public, auth, expensa_private;
revoke all on function public.keep_financial_payment_intact()
  from public, anon, authenticated;

alter function public.handle_updated_at()
  set search_path = pg_catalog, public;
revoke all on function public.handle_updated_at()
  from public, anon, authenticated;

-- Wallet transfer is an authenticated-user operation. The function also checks auth.uid()
-- and scopes both wallet updates to that user.
alter function public.transfer_between_wallets(uuid, uuid, numeric, text, timestamptz)
  set search_path = pg_catalog, public, auth;
revoke all on function public.transfer_between_wallets(uuid, uuid, numeric, text, timestamptz)
  from public, anon;
grant execute on function public.transfer_between_wallets(uuid, uuid, numeric, text, timestamptz)
  to authenticated, service_role;

-- Legacy five-argument overload is retained for backwards compatibility, but must not be
-- exposed to anonymous callers. Pin its search_path while preserving authenticated access.
alter function public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric)
  set search_path = pg_catalog, public;
revoke all on function public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric)
  from public, anon;
grant execute on function public.apply_goal_contribution(uuid, uuid, uuid, uuid, numeric)
  to authenticated, service_role;
