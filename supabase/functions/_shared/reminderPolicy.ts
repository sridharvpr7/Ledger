export type ReminderPreferences = {
  remindersEnabled: boolean;
  billReminders: boolean;
  pushNotificationsEnabled: boolean;
};

const BILL_CATEGORIES = new Set([
  'electricity_bill',
  'water_bill',
  'credit_card_payment',
  'emi',
  'subscription_renewal',
]);

export function getReminderPreferenceSkipReason(
  category: string,
  preferences: ReminderPreferences | undefined,
): string | null {
  if (!preferences) return 'User profile unavailable; delivery suppressed';
  if (!preferences.remindersEnabled) return 'All reminders are disabled in user preferences';
  if (BILL_CATEGORIES.has(category) && !preferences.billReminders) {
    return 'Bill reminders are disabled in user preferences';
  }
  return null;
}

export function computeNextReminderDate(isoDate: string, repeat: string): string | null {
  if (repeat === 'none') return null;
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return null;
  if (repeat === 'daily') date.setUTCDate(date.getUTCDate() + 1);
  else if (repeat === 'weekly') date.setUTCDate(date.getUTCDate() + 7);
  else if (repeat === 'monthly') date.setUTCMonth(date.getUTCMonth() + 1);
  else if (repeat === 'yearly') date.setUTCFullYear(date.getUTCFullYear() + 1);
  else return null;
  return date.toISOString();
}

export function getRequestedReminderChannels(reminder: {
  notify_in_app: boolean;
  notify_push: boolean;
}): Array<'in_app' | 'push'> {
  return [
    ...(reminder.notify_in_app ? ['in_app' as const] : []),
    ...(reminder.notify_push ? ['push' as const] : []),
  ];
}

export function isDuplicateDeliveryError(error: { code?: string } | null | undefined): boolean {
  return error?.code === '23505';
}

/** Only terminal channel states allow the reminder occurrence to advance. */
export function isReminderDeliveryTerminal(status: string | null | undefined): boolean {
  return status === 'sent' || status === 'skipped';
}
