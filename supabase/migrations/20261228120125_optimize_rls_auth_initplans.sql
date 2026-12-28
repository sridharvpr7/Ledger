ALTER POLICY "Users manage own assets_liabilities" ON public."assets_liabilities"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own bills" ON public."bills"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own budgets" ON public."budgets"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own categories" ON public."categories"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own goal_transactions" ON public."goal_transactions"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own goals" ON public."goals"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own investment tracking settings" ON public."investment_tracking_settings"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own investments" ON public."investments"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own loan_transactions" ON public."loan_transactions"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own loans" ON public."loans"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own notifications" ON public."notifications"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users can insert own profile" ON public."profiles"
WITH CHECK ((( SELECT auth.uid() AS uid) = id));

ALTER POLICY "Users can update own profile" ON public."profiles"
USING ((( SELECT auth.uid() AS uid) = id));

ALTER POLICY "Users can view own profile" ON public."profiles"
USING ((( SELECT auth.uid() AS uid) = id));

ALTER POLICY "Users manage own push_subscriptions" ON public."push_subscriptions"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users insert own reminder_delivery_logs" ON public."reminder_delivery_logs"
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users view own reminder_delivery_logs" ON public."reminder_delivery_logs"
USING ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own subscriptions" ON public."subscriptions"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users view own telegram_alert_logs" ON public."telegram_alert_logs"
USING ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users delete own telegram_connections" ON public."telegram_connections"
USING ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users view own telegram_connections" ON public."telegram_connections"
USING ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own telegram_link_tokens" ON public."telegram_link_tokens"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own telegram_notification_preferences" ON public."telegram_notification_preferences"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own telegram_pending_actions" ON public."telegram_pending_actions"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own telegram_pending_receipts" ON public."telegram_pending_receipts"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users view own telegram_undo_tokens" ON public."telegram_undo_tokens"
USING ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own transactions" ON public."transactions"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own mutual fund transactions" ON public."user_mutual_fund_transactions"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own user_reminders" ON public."user_reminders"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own stock transactions" ON public."user_stock_transactions"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own stock watchlists" ON public."user_stock_watchlists"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER POLICY "Users manage own wallets" ON public."wallets"
USING ((( SELECT auth.uid() AS uid) = user_id))
WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));