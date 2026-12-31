-- Loan history is a financial ledger, not a user-editable child list.
-- All writes must flow through atomic RPCs that update the parent loan balance.
revoke insert, update, delete on table public.loan_transactions
  from public, anon, authenticated;
grant select on table public.loan_transactions to authenticated;
