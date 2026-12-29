-- Production-specific financial numeric hardening.
-- Production currently has 24 numeric columns and no NaN rejection constraints.
-- A read-only audit confirmed zero existing NaN values before this migration.
-- The exact inventory guard prevents applying this to a schema-drifted target.

begin;

do $$
declare
  v_numeric_columns integer;
  v_existing_guards integer;
begin
  select count(*)
    into v_numeric_columns
    from information_schema.columns
   where table_schema = 'public'
     and data_type in ('numeric', 'decimal', 'real', 'double precision');

  select count(*)
    into v_existing_guards
    from pg_constraint
   where connamespace = 'public'::regnamespace
     and contype = 'c'
     and conname like '%_not_nan';

  if v_numeric_columns <> 24 or v_existing_guards <> 0 then
    raise exception
      'Expected 24 Production numeric columns and zero existing _not_nan checks; found % columns and % checks. Refusing schema drift.',
      v_numeric_columns, v_existing_guards;
  end if;
end
$$;

alter table public.assets_liabilities add constraint assets_liabilities_value_not_nan check (value <> 'NaN'::numeric) not valid;
alter table public.bills add constraint bills_amount_not_nan check (amount <> 'NaN'::numeric) not valid;
alter table public.budgets add constraint budgets_amount_not_nan check (amount <> 'NaN'::numeric) not valid;
alter table public.goals add constraint goals_target_amount_not_nan check (target_amount <> 'NaN'::numeric) not valid;
alter table public.goals add constraint goals_current_amount_not_nan check (current_amount <> 'NaN'::numeric) not valid;
alter table public.investments add constraint investments_invested_amount_not_nan check (invested_amount <> 'NaN'::numeric) not valid;
alter table public.investments add constraint investments_current_value_not_nan check (current_value <> 'NaN'::numeric) not valid;
alter table public.loans add constraint loans_total_amount_not_nan check (total_amount <> 'NaN'::numeric) not valid;
alter table public.loans add constraint loans_remaining_amount_not_nan check (remaining_amount <> 'NaN'::numeric) not valid;
alter table public.mutual_fund_nav_history add constraint mutual_fund_nav_history_nav_not_nan check (nav <> 'NaN'::numeric) not valid;
alter table public.mutual_fund_schemes add constraint mutual_fund_schemes_latest_nav_not_nan check (latest_nav <> 'NaN'::numeric) not valid;
alter table public.subscriptions add constraint subscriptions_amount_not_nan check (amount <> 'NaN'::numeric) not valid;
alter table public.telegram_undo_tokens add constraint telegram_undo_tokens_amount_not_nan check (amount <> 'NaN'::numeric) not valid;
alter table public.transactions add constraint transactions_amount_not_nan check (amount <> 'NaN'::numeric) not valid;
alter table public.user_mutual_fund_transactions add constraint user_mutual_fund_transactions_units_not_nan check (units <> 'NaN'::numeric) not valid;
alter table public.user_mutual_fund_transactions add constraint user_mutual_fund_transactions_nav_not_nan check (nav <> 'NaN'::numeric) not valid;
alter table public.user_mutual_fund_transactions add constraint user_mutual_fund_transactions_fees_not_nan check (fees <> 'NaN'::numeric) not valid;
alter table public.user_mutual_fund_transactions add constraint user_mutual_fund_transactions_total_amount_not_nan check (total_amount <> 'NaN'::numeric) not valid;
alter table public.user_reminders add constraint user_reminders_amount_not_nan check (amount <> 'NaN'::numeric) not valid;
alter table public.user_stock_transactions add constraint user_stock_transactions_quantity_not_nan check (quantity <> 'NaN'::numeric) not valid;
alter table public.user_stock_transactions add constraint user_stock_transactions_price_not_nan check (price <> 'NaN'::numeric) not valid;
alter table public.user_stock_transactions add constraint user_stock_transactions_fees_not_nan check (fees <> 'NaN'::numeric) not valid;
alter table public.user_stock_transactions add constraint user_stock_transactions_total_amount_not_nan check (total_amount <> 'NaN'::numeric) not valid;
alter table public.wallets add constraint wallets_balance_not_nan check (balance <> 'NaN'::numeric) not valid;

alter table public.assets_liabilities validate constraint assets_liabilities_value_not_nan;
alter table public.bills validate constraint bills_amount_not_nan;
alter table public.budgets validate constraint budgets_amount_not_nan;
alter table public.goals validate constraint goals_target_amount_not_nan;
alter table public.goals validate constraint goals_current_amount_not_nan;
alter table public.investments validate constraint investments_invested_amount_not_nan;
alter table public.investments validate constraint investments_current_value_not_nan;
alter table public.loans validate constraint loans_total_amount_not_nan;
alter table public.loans validate constraint loans_remaining_amount_not_nan;
alter table public.mutual_fund_nav_history validate constraint mutual_fund_nav_history_nav_not_nan;
alter table public.mutual_fund_schemes validate constraint mutual_fund_schemes_latest_nav_not_nan;
alter table public.subscriptions validate constraint subscriptions_amount_not_nan;
alter table public.telegram_undo_tokens validate constraint telegram_undo_tokens_amount_not_nan;
alter table public.transactions validate constraint transactions_amount_not_nan;
alter table public.user_mutual_fund_transactions validate constraint user_mutual_fund_transactions_units_not_nan;
alter table public.user_mutual_fund_transactions validate constraint user_mutual_fund_transactions_nav_not_nan;
alter table public.user_mutual_fund_transactions validate constraint user_mutual_fund_transactions_fees_not_nan;
alter table public.user_mutual_fund_transactions validate constraint user_mutual_fund_transactions_total_amount_not_nan;
alter table public.user_reminders validate constraint user_reminders_amount_not_nan;
alter table public.user_stock_transactions validate constraint user_stock_transactions_quantity_not_nan;
alter table public.user_stock_transactions validate constraint user_stock_transactions_price_not_nan;
alter table public.user_stock_transactions validate constraint user_stock_transactions_fees_not_nan;
alter table public.user_stock_transactions validate constraint user_stock_transactions_total_amount_not_nan;
alter table public.wallets validate constraint wallets_balance_not_nan;

commit;
