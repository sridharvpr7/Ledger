-- Parent loan balances may only change through the atomic financial RPCs.
revoke update on table public.loans from public, anon, authenticated;

-- A loan with any repayment, interest or adjustment history must not be deleted
-- while its owner account exists. Account-erasure cascades remain allowed.
create or replace function public.keep_loan_history_intact()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
begin
  if exists (select 1 from auth.users where id=old.user_id)
     and exists (
       select 1 from public.loan_transactions
       where loan_id=old.id and user_id=old.user_id
     ) then
    raise exception 'Loans with repayment or adjustment history cannot be deleted';
  end if;
  return old;
end;
$function$;

revoke all on function public.keep_loan_history_intact() from public, anon, authenticated;
drop trigger if exists keep_loan_history_intact on public.loans;
create trigger keep_loan_history_intact
before delete on public.loans
for each row execute function public.keep_loan_history_intact();
