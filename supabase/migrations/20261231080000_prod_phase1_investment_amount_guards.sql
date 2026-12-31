-- Production-specific counterpart to the Test-verified investment amount guards.
-- Read-only preflight on 2026-12-31 confirmed both target tables were empty.
-- Keep zero-value tracking rows valid while rejecting negative fees/totals.
ALTER TABLE public.user_mutual_fund_transactions
  ADD CONSTRAINT user_mutual_fund_transactions_fees_nonnegative
  CHECK (fees >= 0);

ALTER TABLE public.user_mutual_fund_transactions
  ADD CONSTRAINT user_mutual_fund_transactions_total_amount_nonnegative
  CHECK (total_amount >= 0);

ALTER TABLE public.user_stock_transactions
  ADD CONSTRAINT user_stock_transactions_fees_nonnegative
  CHECK (fees >= 0);

ALTER TABLE public.user_stock_transactions
  ADD CONSTRAINT user_stock_transactions_total_amount_nonnegative
  CHECK (total_amount >= 0);
