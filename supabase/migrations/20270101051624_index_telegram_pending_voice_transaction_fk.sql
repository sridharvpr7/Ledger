-- Cover the transaction_id foreign key for pending voice draft cleanup and lookups.
create index if not exists idx_telegram_pending_voice_transaction_id
  on public.telegram_pending_voice_transactions(transaction_id)
  where transaction_id is not null;
