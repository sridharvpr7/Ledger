-- Enforce authorization for every bill payment-state or paid_at transition.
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
