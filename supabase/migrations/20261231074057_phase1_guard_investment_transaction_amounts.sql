-- Enforce the same non-negative amount rules at the database boundary.
-- Zero totals are valid for tracking-only records with zero price and zero fees.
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
