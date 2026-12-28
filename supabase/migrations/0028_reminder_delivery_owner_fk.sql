-- Enforce tenant ownership for reminder delivery history.
-- Preflight on Expensa-Test confirmed no duplicate parent keys, orphan logs,
-- or cross-owner reminder links.

ALTER TABLE public.user_reminders
  ADD CONSTRAINT user_reminders_id_user_id_key
  UNIQUE (id, user_id);

ALTER TABLE public.reminder_delivery_logs
  DROP CONSTRAINT reminder_delivery_logs_reminder_id_fkey;

ALTER TABLE public.reminder_delivery_logs
  ADD CONSTRAINT reminder_delivery_logs_reminder_owner_fkey
  FOREIGN KEY (reminder_id, user_id)
  REFERENCES public.user_reminders (id, user_id)
  ON DELETE CASCADE;

COMMENT ON CONSTRAINT reminder_delivery_logs_reminder_owner_fkey
  ON public.reminder_delivery_logs
  IS 'Ensures reminder delivery history can only reference a reminder owned by the same user.';
