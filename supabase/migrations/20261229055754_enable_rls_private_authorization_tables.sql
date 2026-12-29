-- Defense in depth for internal one-transaction authorization records.
-- These tables remain inaccessible to anon/authenticated via schema/table grants.
-- The SECURITY DEFINER functions are owned by postgres (BYPASSRLS); do not FORCE RLS.
ALTER TABLE expensa_private.challenge_deletion_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE expensa_private.financial_payment_authorizations ENABLE ROW LEVEL SECURITY;
