CREATE INDEX IF NOT EXISTS idx_budgets_category_owner_fk ON public.budgets (category_id, user_id);
CREATE INDEX IF NOT EXISTS idx_goal_transactions_goal_owner_fk ON public.goal_transactions (goal_id, user_id);
CREATE INDEX IF NOT EXISTS idx_loan_transactions_loan_owner_fk ON public.loan_transactions (loan_id, user_id);
CREATE INDEX IF NOT EXISTS idx_telegram_alert_logs_budget_owner_fk ON public.telegram_alert_logs (budget_id, user_id);