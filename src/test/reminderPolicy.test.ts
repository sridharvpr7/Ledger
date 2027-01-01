import { describe, expect, it } from 'vitest';
import {
  computeNextReminderDate,
  getReminderPreferenceSkipReason,
  getRequestedReminderChannels,
  isDuplicateDeliveryError,
  isReminderDeliveryTerminal,
} from '../../supabase/functions/_shared/reminderPolicy';

describe('reminder preference policy', () => {
  it('suppresses every reminder when the global preference is disabled', () => {
    expect(getReminderPreferenceSkipReason('custom', {
      remindersEnabled: false, billReminders: true, pushNotificationsEnabled: true,
    })).toBe('All reminders are disabled in user preferences');
  });

  it('suppresses bill categories when bill reminders are disabled', () => {
    expect(getReminderPreferenceSkipReason('electricity_bill', {
      remindersEnabled: true, billReminders: false, pushNotificationsEnabled: true,
    })).toBe('Bill reminders are disabled in user preferences');
  });

  it('does not suppress non-bill reminders when bill reminders are disabled', () => {
    expect(getReminderPreferenceSkipReason('custom', {
      remindersEnabled: true, billReminders: false, pushNotificationsEnabled: true,
    })).toBeNull();
  });

  it('fails closed when the profile is missing', () => {
    expect(getReminderPreferenceSkipReason('custom', undefined)).toBe(
      'User profile unavailable; delivery suppressed',
    );
  });

  it('selects only the channels enabled on the reminder', () => {
    expect(getRequestedReminderChannels({ notify_in_app: true, notify_push: false })).toEqual(['in_app']);
    expect(getRequestedReminderChannels({ notify_in_app: false, notify_push: true })).toEqual(['push']);
    expect(getRequestedReminderChannels({ notify_in_app: false, notify_push: false })).toEqual([]);
  });
});

describe('recurring reminder schedule', () => {
  const date = '2026-12-27T09:00:00.000Z';

  it('advances daily, weekly, monthly and yearly schedules in UTC', () => {
    expect(computeNextReminderDate(date, 'daily')).toBe('2026-12-28T09:00:00.000Z');
    expect(computeNextReminderDate(date, 'weekly')).toBe('2027-01-03T09:00:00.000Z');
    expect(computeNextReminderDate(date, 'monthly')).toBe('2027-01-27T09:00:00.000Z');
    expect(computeNextReminderDate(date, 'yearly')).toBe('2027-12-27T09:00:00.000Z');
  });

  it('returns null for one-time, invalid and unsupported schedules', () => {
    expect(computeNextReminderDate(date, 'none')).toBeNull();
    expect(computeNextReminderDate('not-a-date', 'daily')).toBeNull();
    expect(computeNextReminderDate(date, 'unknown')).toBeNull();
  });

  it('identifies unique-key conflicts without swallowing other database errors', () => {
    expect(isDuplicateDeliveryError({ code: '23505' })).toBe(true);
    expect(isDuplicateDeliveryError({ code: '42501' })).toBe(false);
    expect(isDuplicateDeliveryError(null)).toBe(false);
  });
});

describe('reminder delivery completion policy', () => {
  it('advances only when every requested channel is terminal', () => {
    expect(isReminderDeliveryTerminal('sent')).toBe(true);
    expect(isReminderDeliveryTerminal('skipped')).toBe(true);
    expect(isReminderDeliveryTerminal('failed')).toBe(false);
    expect(isReminderDeliveryTerminal('processing')).toBe(false);
    expect(isReminderDeliveryTerminal(null)).toBe(false);
    expect(isReminderDeliveryTerminal(undefined)).toBe(false);
  });
});
