-- Deleting a wallet also removes schedules that can no longer execute.
-- Occurrence history remains; schedule_id is set to NULL by its existing FK.
alter table public.recurring_wallet_transfers
  drop constraint if exists recurring_wallet_transfers_from_wallet_id_fkey,
  drop constraint if exists recurring_wallet_transfers_to_wallet_id_fkey;

alter table public.recurring_wallet_transfers
  add constraint recurring_wallet_transfers_from_wallet_id_fkey
    foreign key (from_wallet_id) references public.wallets(id) on delete cascade,
  add constraint recurring_wallet_transfers_to_wallet_id_fkey
    foreign key (to_wallet_id) references public.wallets(id) on delete cascade;
