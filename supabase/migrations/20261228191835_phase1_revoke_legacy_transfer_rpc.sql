-- The app's wallet-transfer flow writes through apply_ledger_transaction.
-- This older SECURITY DEFINER RPC has no application call sites and performs
-- direct balance mutations without the newer ledger validation/locking path.
-- Keep service_role access for controlled maintenance, but remove the
-- authenticated API surface so signed-in clients cannot bypass that path.
begin;

revoke execute on function public.transfer_between_wallets(
  uuid, uuid, numeric, text, timestamptz
) from authenticated;

comment on function public.transfer_between_wallets(
  uuid, uuid, numeric, text, timestamptz
) is
  'Legacy RPC retained for controlled service_role maintenance only. Authenticated EXECUTE revoked; application wallet transfers use apply_ledger_transaction.';

commit;
