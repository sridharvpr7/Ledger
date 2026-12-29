-- Prevent direct creation of bills that are already marked paid.
create or replace function public.reject_paid_bill_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status = 'paid' or new.paid_at is not null then
    raise exception 'Bills cannot be inserted in a paid state';
  end if;
  return new;
end;
$$;

revoke all on function public.reject_paid_bill_insert() from public, anon, authenticated, service_role;
drop trigger if exists reject_paid_bill_insert on public.bills;
create trigger reject_paid_bill_insert
before insert on public.bills
for each row execute function public.reject_paid_bill_insert();
