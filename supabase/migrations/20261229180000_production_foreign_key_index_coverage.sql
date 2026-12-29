-- Production-specific FK index coverage.
-- The captured Production schema has 17 single-column foreign keys without
-- a valid leading-column index. Target tables are currently small (<= 96 kB
-- total relation size in the read-only inventory), so ordinary transactional
-- CREATE INDEX is preferred over a concurrent build that cannot run here.
-- Fail closed if the missing-index inventory changes.

begin;

do $$
declare
  v_missing integer;
begin
  select count(*)
    into v_missing
    from pg_constraint fk
   where fk.contype = 'f'
     and fk.connamespace = 'public'::regnamespace
     and cardinality(fk.conkey) = 1
     and not exists (
       select 1
         from pg_index i
        where i.indrelid = fk.conrelid
          and i.indisvalid
          and i.indisready
          and i.indkey[0] = fk.conkey[1]
     );

  if v_missing <> 17 then
    raise exception
      'Expected 17 Production single-column foreign keys without a valid leading-column index; found %. Refusing schema drift.',
      v_missing;
  end if;
end
$$;

create index bills_category_id_fk_idx on public.bills (category_id);
create index bills_wallet_id_fk_idx on public.bills (wallet_id);
create index budgets_category_id_fk_idx on public.budgets (category_id);
create index loans_wallet_id_fk_idx on public.loans (wallet_id);
create index subscriptions_category_id_fk_idx on public.subscriptions (category_id);
create index subscriptions_wallet_id_fk_idx on public.subscriptions (wallet_id);
create index telegram_alert_logs_budget_id_fk_idx on public.telegram_alert_logs (budget_id);
create index telegram_pending_actions_user_id_fk_idx on public.telegram_pending_actions (user_id);
create index telegram_pending_receipts_transaction_id_fk_idx on public.telegram_pending_receipts (transaction_id);
create index telegram_undo_tokens_transaction_id_fk_idx on public.telegram_undo_tokens (transaction_id);
create index telegram_undo_tokens_user_id_fk_idx on public.telegram_undo_tokens (user_id);
create index telegram_undo_tokens_wallet_id_fk_idx on public.telegram_undo_tokens (wallet_id);
create index transactions_category_id_fk_idx on public.transactions (category_id);
create index transactions_to_wallet_id_fk_idx on public.transactions (to_wallet_id);
create index transactions_wallet_id_fk_idx on public.transactions (wallet_id);
create index user_mutual_fund_transactions_user_id_fk_idx on public.user_mutual_fund_transactions (user_id);
create index user_stock_transactions_user_id_fk_idx on public.user_stock_transactions (user_id);

commit;
