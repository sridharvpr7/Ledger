import type {
  ReminderCategory,
  ReminderDeliveryLog,
  ReminderRepeatFrequency,
  UserReminder,
} from '../types/ledger';

export const REMINDER_CATEGORY_LABELS: Record<ReminderCategory, string> = {
  electricity_bill: 'Electricity bill',
  water_bill: 'Water bill',
  credit_card_payment: 'Credit card payment',
  emi: 'EMI',
  subscription_renewal: 'Subscription renewal',
  budget_alert: 'Budget alerts',
  savings_goal: 'Savings goals',
  custom: 'Custom reminders',
};

export const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

export function detectUserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

/**
 * Converts a local YYYY-MM-DD + HH:mm in the given IANA timezone to a UTC ISO string.
 * Falls back to local Date parsing if Intl timeZoneName offset parsing is unavailable.
 */
export function computeTriggerTimestamp(
  dueDate: string,
  reminderTime: string,
  timezone: string,
): string {
  const [y, m, d] = dueDate.split('-').map(Number);
  const [hh, mm] = (reminderTime || '09:00').split(':').map(Number);
  if (!y || !m || !d) return new Date().toISOString();

  const approxUtc = new Date(Date.UTC(y, m - 1, d, hh || 0, mm || 0, 0));
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(approxUtc);

    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const tzYear = get('year');
    const tzMonth = get('month');
    const tzDay = get('day');
    const tzHour = get('hour') === 24 ? 0 : get('hour');
    const tzMin = get('minute');
    const tzAsUtc = Date.UTC(tzYear, tzMonth - 1, tzDay, tzHour, tzMin, 0);
    const offsetMs = tzAsUtc - approxUtc.getTime();
    return new Date(approxUtc.getTime() - offsetMs).toISOString();
  } catch {
    return new Date(y, m - 1, d, hh || 0, mm || 0, 0).toISOString();
  }
}

export function advanceDueDate(dueDate: string, repeat: ReminderRepeatFrequency): string {
  if (repeat === 'none') return dueDate;
  const [y, m, d] = dueDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (repeat === 'daily') dt.setUTCDate(dt.getUTCDate() + 1);
  else if (repeat === 'weekly') dt.setUTCDate(dt.getUTCDate() + 7);
  else if (repeat === 'monthly') dt.setUTCMonth(dt.getUTCMonth() + 1);
  else if (repeat === 'yearly') dt.setUTCFullYear(dt.getUTCFullYear() + 1);
  return dt.toISOString().slice(0, 10);
}

export function computeNextReminderSchedule(
  reminder: Pick<UserReminder, 'dueDate' | 'reminderTime' | 'timezone' | 'repeatFrequency'>,
): { nextDueDate: string; nextTriggerAt: string | null } {
  if (reminder.repeatFrequency === 'none') {
    return { nextDueDate: reminder.dueDate, nextTriggerAt: null };
  }
  const nextDueDate = advanceDueDate(reminder.dueDate, reminder.repeatFrequency);
  const nextTriggerAt = computeTriggerTimestamp(
    nextDueDate,
    reminder.reminderTime,
    reminder.timezone,
  );
  return { nextDueDate, nextTriggerAt };
}

export function isReminderOverdue(reminder: UserReminder, now = new Date()): boolean {
  if (!reminder.isActive || reminder.status === 'completed' || reminder.status === 'dismissed') {
    return false;
  }
  const targetIso =
    reminder.status === 'snoozed' && reminder.snoozedUntil
      ? reminder.snoozedUntil
      : reminder.nextTriggerAt ??
        computeTriggerTimestamp(reminder.dueDate, reminder.reminderTime, reminder.timezone);
  return new Date(targetIso).getTime() < now.getTime();
}

export function computeSnoozeUntil(minutes: number, now = new Date()): string {
  return new Date(now.getTime() + minutes * 60_000).toISOString();
}

export function hasDuplicateDelivery(
  logs: ReminderDeliveryLog[],
  reminderId: string,
  scheduledFor: string,
  channel: 'push' | 'in_app',
): boolean {
  return logs.some(
    (l) =>
      l.reminderId === reminderId &&
      l.scheduledFor === scheduledFor &&
      l.channel === channel &&
      l.status === 'sent',
  );
}
