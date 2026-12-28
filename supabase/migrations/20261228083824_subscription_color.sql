-- Additive migration: add color column to public.subscriptions
-- Preserves all existing subscription rows with safe default '#A791FF'.

alter table public.subscriptions
  add column if not exists color text not null default '#A791FF';
