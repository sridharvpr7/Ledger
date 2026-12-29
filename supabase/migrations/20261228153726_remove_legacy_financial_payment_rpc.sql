-- Remove the legacy three-argument entry point so callers cannot bypass history validation.
drop function if exists public.apply_financial_payment(text, uuid, jsonb);
