-- Cover the five foreign keys added by subscription payment history and recurring transfers.
-- This migration is additive and safe to re-run.
CREATE INDEX IF NOT EXISTS idx_subscription_payments_subscription_id
  ON public.subscription_payments (subscription_id);
CREATE INDEX IF NOT EXISTS idx_subscription_payments_wallet_id
  ON public.subscription_payments (wallet_id);
CREATE INDEX IF NOT EXISTS idx_recurring_wallet_transfers_from_wallet_id
  ON public.recurring_wallet_transfers (from_wallet_id);
CREATE INDEX IF NOT EXISTS idx_recurring_wallet_transfers_to_wallet_id
  ON public.recurring_wallet_transfers (to_wallet_id);
CREATE INDEX IF NOT EXISTS idx_recurring_wallet_transfer_occurrences_schedule_id
  ON public.recurring_wallet_transfer_occurrences (schedule_id);
