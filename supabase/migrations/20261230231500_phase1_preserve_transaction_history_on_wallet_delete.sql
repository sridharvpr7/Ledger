-- Preserve financial history if a wallet is deleted outside the application UI.
-- The app already blocks wallet deletion when transactions exist; enforce the
-- same invariant at the database boundary so direct API deletes cannot cascade
-- and erase transaction history.

begin;

alter table public.transactions
  drop constraint if exists transactions_wallet_owner_fkey;

alter table public.transactions
  add constraint transactions_wallet_owner_fkey
  foreign key (wallet_id, user_id)
  references public.wallets (id, user_id)
  on delete restrict;

comment on constraint transactions_wallet_owner_fkey on public.transactions is
  'Prevents wallet deletion while transaction history references the wallet.';

commit;
