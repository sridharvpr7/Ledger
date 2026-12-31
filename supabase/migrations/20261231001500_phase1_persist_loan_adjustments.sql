-- Allow a balance adjustment to decrease principal while keeping the
-- transaction amount itself positive for a readable history record.
alter table public.loan_transactions
  drop constraint if exists loan_transactions_principal_amount_check;

alter table public.loan_transactions
  add constraint loan_transactions_principal_amount_check
  check (principal_amount >= 0 or tx_type = 'adjustment') not valid;

alter table public.loan_transactions
  validate constraint loan_transactions_principal_amount_check;

create or replace function public.apply_loan_adjustment(
  p_id uuid,
  p_loan uuid,
  p_tx_type text,
  p_amount numeric,
  p_description text default null
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_user uuid := (select auth.uid());
  v_loan public.loans%rowtype;
  v_delta numeric;
  v_abs numeric;
  v_remaining numeric;
  v_existing public.loan_transactions%rowtype;
begin
  if v_user is null or p_id is null or p_loan is null
     or p_tx_type is null or p_tx_type not in ('interest','adjustment')
     or p_amount is null or p_amount = 'NaN'::numeric
     or abs(p_amount) > 999999999999.99
     or round(p_amount,2) <> p_amount
     or p_amount = 0
     or (p_tx_type = 'interest' and p_amount < 0) then
    raise exception 'Invalid loan adjustment';
  end if;

  select * into v_loan from public.loans
    where id=p_loan and user_id=v_user for update;
  if not found then raise exception 'Loan not found'; end if;

  select * into v_existing from public.loan_transactions
    where id=p_id and user_id=v_user for update;
  if found then
    if v_existing.loan_id is distinct from p_loan
       or v_existing.tx_type is distinct from p_tx_type
       or v_existing.amount is distinct from abs(p_amount)
       or v_existing.principal_amount is distinct from
          (case when p_tx_type='adjustment' then p_amount else 0 end)
       or v_existing.interest_amount is distinct from
          (case when p_tx_type='interest' then p_amount else 0 end) then
      raise exception 'Adjustment ID already exists with different values';
    end if;
    return;
  end if;

  v_delta := p_amount;
  v_abs := abs(p_amount);
  v_remaining := round(v_loan.remaining_amount + v_delta,2);
  if v_remaining < 0 then
    raise exception 'Adjustment cannot reduce the remaining balance below zero';
  end if;

  update public.loans set remaining_amount=v_remaining
    where id=p_loan and user_id=v_user;

  insert into public.loan_transactions(
    id,user_id,loan_id,wallet_id,tx_type,amount,principal_amount,
    interest_amount,remaining_balance,description,occurred_at
  ) values (
    p_id,v_user,p_loan,null,p_tx_type,v_abs,
    case when p_tx_type='adjustment' then p_amount else 0 end,
    case when p_tx_type='interest' then p_amount else 0 end,
    v_remaining,nullif(btrim(coalesce(p_description,'')),''),
    statement_timestamp()
  );
end;
$$;

revoke all on function public.apply_loan_adjustment(uuid,uuid,text,numeric,text)
  from public, anon;
grant execute on function public.apply_loan_adjustment(uuid,uuid,text,numeric,text)
  to authenticated, service_role;
