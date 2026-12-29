-- Phase 1: make financial payment linkage and bill-paid transitions RPC-only.
-- Authorization is transaction-scoped and cannot be forged through user-controlled GUCs.

create table if not exists expensa_private.financial_payment_authorizations (
  transaction_id uuid not null,
  user_id uuid not null,
  record_id uuid not null,
  record_kind text not null check (record_kind in ('bill', 'loan')),
  backend_pid integer not null,
  transaction_xid bigint not null,
  primary key (transaction_id, backend_pid, transaction_xid)
);

revoke all on table expensa_private.financial_payment_authorizations from public, anon, authenticated, service_role;

create or replace function public.guard_financial_payment_writes()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, expensa_private
as $$
declare
  v_authorized boolean := false;
begin
  if tg_table_name = 'transactions' then
    if tg_op = 'INSERT' then
      if new.financial_record_id is not null or new.financial_record_kind is not null then
        raise exception 'Financial payment links can only be created by the payment RPC';
      end if;
      return new;
    end if;

    if old.financial_record_id is distinct from new.financial_record_id
       or old.financial_record_kind is distinct from new.financial_record_kind then
      select exists (
        select 1 from expensa_private.financial_payment_authorizations a
        where a.transaction_id = new.id
          and a.user_id = new.user_id
          and a.record_id = new.financial_record_id
          and a.record_kind = new.financial_record_kind
          and a.backend_pid = pg_backend_pid()
          and a.transaction_xid = txid_current()
      ) into v_authorized;
      if not v_authorized then
        raise exception 'Financial payment links can only be changed by the payment RPC';
      end if;
    end if;
    return new;
  elsif tg_table_name = 'bills' then
    if tg_op = 'INSERT' then
      if new.status = 'paid' or new.paid_at is not null then
        raise exception 'Bills cannot be inserted in a paid state';
      end if;
      return new;
    end if;
    if old.status is distinct from new.status or old.paid_at is distinct from new.paid_at then
      select exists (
          select 1 from expensa_private.financial_payment_authorizations a
          where a.user_id = new.user_id
            and a.record_id = new.id
            and a.record_kind = 'bill'
            and a.backend_pid = pg_backend_pid()
            and a.transaction_xid = txid_current()
      ) into v_authorized;
      if not v_authorized then
        raise exception 'Bill payment state can only be changed by the payment RPC';
      end if;
    end if;
    return new;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_financial_payment_writes() from public, anon, authenticated, service_role;

drop trigger if exists guard_financial_payment_transaction_writes on public.transactions;
create trigger guard_financial_payment_transaction_writes
before insert or update of financial_record_id, financial_record_kind on public.transactions
for each row execute function public.guard_financial_payment_writes();

drop trigger if exists guard_financial_payment_bill_writes on public.bills;
create trigger guard_financial_payment_bill_writes
before insert or update of status, paid_at on public.bills
for each row execute function public.guard_financial_payment_writes();

create or replace function public.apply_financial_payment(
  p_kind text, p_record_id uuid, p_transaction jsonb, p_loan_history jsonb
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth, expensa_private
as $$
declare
  v_user uuid := (p_transaction->>'user_id')::uuid;
  v_tx_id uuid := (p_transaction->>'id')::uuid;
  v_amount numeric := (p_transaction->>'amount')::numeric;
  v_bill public.bills%rowtype;
  v_loan public.loans%rowtype;
  v_existing public.transactions%rowtype;
begin
  if v_user is null or v_tx_id is null or v_amount is null or v_amount <= 0
     or (select auth.uid()) is distinct from v_user then
    raise exception 'Invalid payment';
  end if;

  if p_kind = 'bill' then
    select * into v_bill from public.bills
      where id = p_record_id and user_id = v_user for update;
    if not found then raise exception 'Bill not found'; end if;
  elsif p_kind = 'loan' then
    select * into v_loan from public.loans
      where id = p_record_id and user_id = v_user for update;
    if not found then raise exception 'Loan not found'; end if;
  else
    raise exception 'Unknown payment type';
  end if;

  select * into v_existing from public.transactions
    where id = v_tx_id and user_id = v_user for update;
  if found then
    if v_existing.financial_record_id is distinct from p_record_id
       or v_existing.financial_record_kind is distinct from p_kind then
      raise exception 'Payment ID is already linked to a different financial record';
    end if;
    perform public.apply_ledger_transaction(p_transaction, false, null);
    if p_kind = 'loan' and not exists (
      select 1 from public.loan_transactions where id = v_tx_id and user_id = v_user
    ) then
      raise exception 'Loan payment history is missing; manual reconciliation required';
    end if;
    return;
  end if;

  if p_kind = 'bill' then
    if v_bill.status = 'paid' or v_bill.amount <> v_amount
       or p_transaction->>'type' <> 'expense' then
      raise exception 'Bill changed or is already paid';
    end if;
  else
    if v_amount > v_loan.remaining_amount or
       p_transaction->>'type' <> (case when v_loan.direction = 'owed_by_me' then 'expense' else 'income' end) then
      raise exception 'Repayment exceeds the remaining balance or has changed direction';
    end if;
    if p_loan_history is null
       or (p_loan_history->>'id')::uuid is distinct from v_tx_id
       or (p_loan_history->>'loan_id')::uuid is distinct from p_record_id
       or (p_loan_history->>'user_id')::uuid is distinct from v_user
       or (p_loan_history->>'amount')::numeric is distinct from v_amount
       or p_loan_history->>'tx_type' is distinct from 'repayment'
       or (p_loan_history->>'principal_amount')::numeric < 0
       or (p_loan_history->>'interest_amount')::numeric < 0
       or round((p_loan_history->>'principal_amount')::numeric
              + (p_loan_history->>'interest_amount')::numeric, 2) <> round(v_amount, 2)
       or (p_loan_history->>'remaining_balance')::numeric < 0 then
      raise exception 'Invalid loan repayment history';
    end if;
  end if;

  perform public.apply_ledger_transaction(p_transaction, false, null);

  insert into expensa_private.financial_payment_authorizations (
    transaction_id, user_id, record_id, record_kind, backend_pid, transaction_xid
  ) values (v_tx_id, v_user, p_record_id, p_kind, pg_backend_pid(), txid_current());

  update public.transactions set financial_record_id = p_record_id, financial_record_kind = p_kind
    where id = v_tx_id and user_id = v_user;

  if p_kind = 'bill' then
    update public.bills set status = 'paid', paid_at = (p_transaction->>'occurred_at')::timestamptz
      where id = p_record_id and user_id = v_user;
  else
    update public.loans set remaining_amount = remaining_amount - v_amount
      where id = p_record_id and user_id = v_user;
    insert into public.loan_transactions (
      id, user_id, loan_id, wallet_id, tx_type, amount, principal_amount,
      interest_amount, remaining_balance, description, occurred_at
    ) values (
      v_tx_id, v_user, p_record_id, nullif(p_loan_history->>'wallet_id','')::uuid,
      'repayment', v_amount, (p_loan_history->>'principal_amount')::numeric,
      (p_loan_history->>'interest_amount')::numeric,
      (p_loan_history->>'remaining_balance')::numeric,
      p_loan_history->>'description', (p_loan_history->>'occurred_at')::timestamptz
    );
  end if;

  delete from expensa_private.financial_payment_authorizations
   where transaction_id = v_tx_id
     and user_id = v_user
     and backend_pid = pg_backend_pid()
     and transaction_xid = txid_current();
end;
$$;

revoke all on function public.apply_financial_payment(text, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.apply_financial_payment(text, uuid, jsonb, jsonb) to authenticated, service_role;
