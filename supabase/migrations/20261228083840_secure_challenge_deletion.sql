-- 0024: Replace forgeable challenge-deletion GUC with private, transaction-scoped authorization.
-- This migration is additive: it hardens the trigger/RPC introduced by 0013/0020/0021.
-- Apply in Test first; do not apply to Production without explicit approval.

create schema if not exists expensa_private;
revoke all on schema expensa_private from public, anon, authenticated, service_role;

create table if not exists expensa_private.challenge_deletion_authorizations (
  transaction_id uuid not null,
  user_id uuid not null,
  backend_pid integer not null,
  transaction_xid bigint not null,
  primary key (transaction_id, backend_pid, transaction_xid)
);

revoke all on table expensa_private.challenge_deletion_authorizations
  from public, anon, authenticated, service_role;

-- The trigger consumes one private authorization row per linked challenge payment.
-- A client-settable PostgreSQL GUC is deliberately not used as an authorization signal.
create or replace function public.keep_financial_payment_intact()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, expensa_private
as $$
begin
  if old.financial_record_id is not null then
    if tg_op = 'DELETE'
       and old.financial_record_kind = 'challenge' then
      delete from expensa_private.challenge_deletion_authorizations
       where transaction_id = old.id
         and user_id = old.user_id
         and backend_pid = pg_backend_pid()
         and transaction_xid = txid_current();

      if found then
        return old;
      end if;
    end if;

    -- Preserve account-erasure cascades introduced in 0021. Ordinary linked
    -- payment edits/deletes remain blocked while the owning auth account exists.
    if tg_op = 'DELETE'
       and not exists (select 1 from auth.users where id = old.user_id) then
      return old;
    end if;

    raise exception 'Linked payment transactions cannot be edited or deleted';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function public.delete_saving_challenge(p_goal uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth, expensa_private
as $$
declare
  savings_wallet uuid;
  wallet_balance numeric;
  wallet_delta numeric;
begin
  if p_goal is null or p_user is null then
    raise exception 'Challenge and user are required';
  end if;

  -- This RPC is callable by the owning authenticated user or trusted service role only.
  if coalesce(auth.role(), '') <> 'service_role'
     and auth.uid() is distinct from p_user then
    raise exception 'Unauthorized';
  end if;

  select challenge_wallet_id
    into savings_wallet
    from public.goals
   where id = p_goal
     and user_id = p_user
     and challenge_data is not null
   for update;

  if not found then
    return;
  end if;
  if savings_wallet is null then
    raise exception 'Challenge wallet not found';
  end if;

  -- Keep the same deterministic wallet lock ordering as ledger transfers.
  perform 1
    from public.wallets
   where user_id = p_user
     and id in (
       select savings_wallet
       union
       select wallet_id
         from public.transactions
        where user_id = p_user
          and financial_record_id = p_goal
          and financial_record_kind = 'challenge'
       union
       select to_wallet_id
         from public.transactions
        where user_id = p_user
          and financial_record_id = p_goal
          and financial_record_kind = 'challenge'
     )
   order by id
   for update;

  select balance
    into wallet_balance
    from public.wallets
   where id = savings_wallet
     and user_id = p_user;
  if not found then
    raise exception 'Challenge wallet not found';
  end if;

  if exists (
    select 1
      from public.transactions
     where user_id = p_user
       and (wallet_id = savings_wallet or to_wallet_id = savings_wallet)
       and (financial_record_id is distinct from p_goal
         or financial_record_kind is distinct from 'challenge')
  ) then
    raise exception 'Move unrelated transactions out of the challenge wallet before deleting';
  end if;

  if exists (
    select 1
      from public.transactions
     where user_id = p_user
       and financial_record_id = p_goal
       and financial_record_kind = 'challenge'
       and (type <> 'transfer'
         or to_wallet_id is null
         or (wallet_id <> savings_wallet and to_wallet_id <> savings_wallet))
  ) then
    raise exception 'Challenge transaction history is inconsistent';
  end if;

  select coalesce(sum(case when wallet_id = savings_wallet then amount else -amount end), 0)
    into wallet_delta
    from public.transactions
   where user_id = p_user
     and financial_record_id = p_goal
     and financial_record_kind = 'challenge';

  if wallet_balance + wallet_delta <> 0 then
    raise exception 'Challenge wallet balance needs reconciliation before deleting';
  end if;

  update public.wallets w
     set balance = w.balance + d.delta
    from (
      select wallet_id, sum(delta) as delta
        from (
          select wallet_id, amount as delta
            from public.transactions
           where user_id = p_user
             and financial_record_id = p_goal
             and financial_record_kind = 'challenge'
          union all
          select to_wallet_id, -amount
            from public.transactions
           where user_id = p_user
             and financial_record_id = p_goal
             and financial_record_kind = 'challenge'
        ) changes
       group by wallet_id
    ) d
   where w.id = d.wallet_id
     and w.user_id = p_user;

  -- Authorize exactly the rows being deleted, for this backend and transaction.
  insert into expensa_private.challenge_deletion_authorizations
    (transaction_id, user_id, backend_pid, transaction_xid)
  select id, user_id, pg_backend_pid(), txid_current()
    from public.transactions
   where user_id = p_user
     and financial_record_id = p_goal
     and financial_record_kind = 'challenge'
  on conflict do nothing;

  delete from public.transactions
   where user_id = p_user
     and financial_record_id = p_goal
     and financial_record_kind = 'challenge';

  -- Defensive cleanup; normally every authorization row is consumed by its trigger.
  delete from expensa_private.challenge_deletion_authorizations
   where user_id = p_user
     and backend_pid = pg_backend_pid()
     and transaction_xid = txid_current();

  delete from public.goals
   where id = p_goal
     and user_id = p_user;

  delete from public.wallets
   where id = savings_wallet
     and user_id = p_user;
end;
$$;

revoke all on function public.delete_saving_challenge(uuid, uuid) from public, anon;
grant execute on function public.delete_saving_challenge(uuid, uuid) to authenticated, service_role;
