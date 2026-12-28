-- Enforce tenant ownership at the database FK layer.
-- Existing rows were audited and contain no cross-owner references.
-- Composite SET NULL column lists preserve the non-null user_id on child rows.

-- Parent keys used by tenant-scoped composite foreign keys.
ALTER TABLE public.wallets
  ADD CONSTRAINT wallets_id_user_id_key UNIQUE (id, user_id);
ALTER TABLE public.categories
  ADD CONSTRAINT categories_id_user_id_key UNIQUE (id, user_id);
ALTER TABLE public.goals
  ADD CONSTRAINT goals_id_user_id_key UNIQUE (id, user_id);
ALTER TABLE public.loans
  ADD CONSTRAINT loans_id_user_id_key UNIQUE (id, user_id);
ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_id_user_id_key UNIQUE (id, user_id);
ALTER TABLE public.budgets
  ADD CONSTRAINT budgets_id_user_id_key UNIQUE (id, user_id);

-- Transactions must only reference wallets/categories owned by the same user.
ALTER TABLE public.transactions
  DROP CONSTRAINT transactions_wallet_id_fkey,
  DROP CONSTRAINT transactions_to_wallet_id_fkey,
  DROP CONSTRAINT transactions_category_id_fkey;
ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_wallet_owner_fkey
    FOREIGN KEY (wallet_id, user_id)
    REFERENCES public.wallets (id, user_id) ON DELETE CASCADE,
  ADD CONSTRAINT transactions_to_wallet_owner_fkey
    FOREIGN KEY (to_wallet_id, user_id)
    REFERENCES public.wallets (id, user_id) ON DELETE SET NULL (to_wallet_id),
  ADD CONSTRAINT transactions_category_owner_fkey
    FOREIGN KEY (category_id, user_id)
    REFERENCES public.categories (id, user_id) ON DELETE SET NULL (category_id);

-- Budgets, bills, and subscriptions.
ALTER TABLE public.budgets
  DROP CONSTRAINT budgets_category_id_fkey;
ALTER TABLE public.budgets
  ADD CONSTRAINT budgets_category_owner_fkey
    FOREIGN KEY (category_id, user_id)
    REFERENCES public.categories (id, user_id) ON DELETE CASCADE;

ALTER TABLE public.bills
  DROP CONSTRAINT bills_category_id_fkey,
  DROP CONSTRAINT bills_wallet_id_fkey;
ALTER TABLE public.bills
  ADD CONSTRAINT bills_category_owner_fkey
    FOREIGN KEY (category_id, user_id)
    REFERENCES public.categories (id, user_id) ON DELETE SET NULL (category_id),
  ADD CONSTRAINT bills_wallet_owner_fkey
    FOREIGN KEY (wallet_id, user_id)
    REFERENCES public.wallets (id, user_id) ON DELETE SET NULL (wallet_id);

ALTER TABLE public.subscriptions
  DROP CONSTRAINT subscriptions_category_id_fkey,
  DROP CONSTRAINT subscriptions_wallet_id_fkey;
ALTER TABLE public.subscriptions
  ADD CONSTRAINT subscriptions_category_owner_fkey
    FOREIGN KEY (category_id, user_id)
    REFERENCES public.categories (id, user_id) ON DELETE SET NULL (category_id),
  ADD CONSTRAINT subscriptions_wallet_owner_fkey
    FOREIGN KEY (wallet_id, user_id)
    REFERENCES public.wallets (id, user_id) ON DELETE SET NULL (wallet_id);

-- Saving goals and loans.
ALTER TABLE public.goals
  DROP CONSTRAINT goals_challenge_wallet_id_fkey;
ALTER TABLE public.goals
  ADD CONSTRAINT goals_challenge_wallet_owner_fkey
    FOREIGN KEY (challenge_wallet_id, user_id)
    REFERENCES public.wallets (id, user_id)
    DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE public.loans
  DROP CONSTRAINT loans_wallet_id_fkey;
ALTER TABLE public.loans
  ADD CONSTRAINT loans_wallet_owner_fkey
    FOREIGN KEY (wallet_id, user_id)
    REFERENCES public.wallets (id, user_id) ON DELETE SET NULL (wallet_id);

-- Goal and loan history must remain within the same user's records.
ALTER TABLE public.goal_transactions
  DROP CONSTRAINT goal_transactions_goal_id_fkey,
  DROP CONSTRAINT goal_transactions_wallet_id_fkey;
ALTER TABLE public.goal_transactions
  ADD CONSTRAINT goal_transactions_goal_owner_fkey
    FOREIGN KEY (goal_id, user_id)
    REFERENCES public.goals (id, user_id) ON DELETE CASCADE,
  ADD CONSTRAINT goal_transactions_wallet_owner_fkey
    FOREIGN KEY (wallet_id, user_id)
    REFERENCES public.wallets (id, user_id) ON DELETE SET NULL (wallet_id);

ALTER TABLE public.loan_transactions
  DROP CONSTRAINT loan_transactions_loan_id_fkey,
  DROP CONSTRAINT loan_transactions_wallet_id_fkey;
ALTER TABLE public.loan_transactions
  ADD CONSTRAINT loan_transactions_loan_owner_fkey
    FOREIGN KEY (loan_id, user_id)
    REFERENCES public.loans (id, user_id) ON DELETE CASCADE,
  ADD CONSTRAINT loan_transactions_wallet_owner_fkey
    FOREIGN KEY (wallet_id, user_id)
    REFERENCES public.wallets (id, user_id) ON DELETE SET NULL (wallet_id);

-- Telegram-side rows are also tenant-scoped; prevent cross-owner references.
ALTER TABLE public.telegram_alert_logs
  DROP CONSTRAINT telegram_alert_logs_budget_id_fkey;
ALTER TABLE public.telegram_alert_logs
  ADD CONSTRAINT telegram_alert_logs_budget_owner_fkey
    FOREIGN KEY (budget_id, user_id)
    REFERENCES public.budgets (id, user_id) ON DELETE CASCADE;

ALTER TABLE public.telegram_pending_receipts
  DROP CONSTRAINT telegram_pending_receipts_transaction_id_fkey;
ALTER TABLE public.telegram_pending_receipts
  ADD CONSTRAINT telegram_pending_receipts_transaction_owner_fkey
    FOREIGN KEY (transaction_id, user_id)
    REFERENCES public.transactions (id, user_id) ON DELETE SET NULL (transaction_id);

ALTER TABLE public.telegram_undo_tokens
  DROP CONSTRAINT telegram_undo_tokens_transaction_id_fkey,
  DROP CONSTRAINT telegram_undo_tokens_wallet_id_fkey;
ALTER TABLE public.telegram_undo_tokens
  ADD CONSTRAINT telegram_undo_tokens_transaction_owner_fkey
    FOREIGN KEY (transaction_id, user_id)
    REFERENCES public.transactions (id, user_id) ON DELETE CASCADE,
  ADD CONSTRAINT telegram_undo_tokens_wallet_owner_fkey
    FOREIGN KEY (wallet_id, user_id)
    REFERENCES public.wallets (id, user_id) ON DELETE CASCADE;

-- Remove pg_temp from SECURITY DEFINER search paths. Function bodies already
-- schema-qualify application objects, so pg_catalog + public is sufficient.
ALTER FUNCTION public.confirm_telegram_receipt(
  uuid, uuid, bigint, uuid, uuid, text, numeric, date, text
) SET search_path TO pg_catalog, public;

ALTER FUNCTION public.apply_telegram_transaction_action(
  uuid, uuid, bigint
) SET search_path TO pg_catalog, public;
