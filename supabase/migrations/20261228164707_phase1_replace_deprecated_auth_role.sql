create or replace function public.delete_saving_challenge(p_goal uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth', 'expensa_private'
as $function$
declare
  savings_wallet uuid;
  wallet_balance numeric;
  wallet_delta numeric;
begin
  if p_goal is null or p_user is null then
    raise exception 'Challenge and user are required';
  end if;

  -- Only the owning user or trusted service role may invoke this operation.
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role'
     and (select auth.uid()) is distinct from p_user then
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
$function$;
