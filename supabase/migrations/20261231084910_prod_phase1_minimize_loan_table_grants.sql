-- Remove unnecessary authenticated table powers while preserving current main-client paths.
-- Loan history INSERT remains temporarily available for the current direct adjustment
-- UI; PR #67 migrates that client to apply_loan_adjustment before INSERT is revoked.
REVOKE ALL ON TABLE public.loans FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.loans TO authenticated;

REVOKE ALL ON TABLE public.loan_transactions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.loan_transactions TO authenticated;
