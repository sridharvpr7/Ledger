-- Remove unnecessary table-level powers left by default grants.
-- Preserve authenticated SELECT/INSERT on goals and metadata-only UPDATE.
REVOKE ALL ON TABLE public.goals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.goals TO authenticated;
GRANT UPDATE (name, icon, color, target_amount, target_date, description, image_url)
  ON TABLE public.goals TO authenticated;

REVOKE ALL ON TABLE public.goal_transactions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.goal_transactions TO authenticated;
