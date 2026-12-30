-- Keep the profile owner predicate explicit for both old and new row values.
-- This matches the already-applied Expensa-Test migration 20261230161648.
ALTER POLICY "Users can update own profile"
ON public.profiles
WITH CHECK ((SELECT auth.uid()) = id);
