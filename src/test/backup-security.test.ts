import { describe, expect, it } from 'vitest';
import { createBlankUserData } from '../data/defaultData';
import { exportLedgerJSON, parseLedgerBackupJSON } from '../lib/backup';
import type { LedgerDataset } from '../types/ledger';

describe('backup import/export security regressions', () => {
  it('never exports a PIN hash and disables local unlock flags in a backup', () => {
    const dataset = createBlankUserData({
      pinHash: 'sensitive-pin-hash',
      pinEnabled: true,
      biometricEnabled: true,
    });

    const exported = JSON.parse(exportLedgerJSON(dataset)) as {
      data: { profile: Record<string, unknown> };
    };

    expect(exported.data.profile).not.toHaveProperty('pinHash');
    expect(exported.data.profile.pinEnabled).toBe(false);
    expect(exported.data.profile.biometricEnabled).toBe(false);

    const restored = parseLedgerBackupJSON(JSON.stringify(exported));
    expect(restored.profile.pinHash).toBeUndefined();
    expect(restored.profile.pinEnabled).toBe(false);
    expect(restored.profile.biometricEnabled).toBe(false);
  });

  it('strips imported PIN hashes and disables local unlock factors from untrusted backups', () => {
    const dataset = createBlankUserData({
      pinHash: 'attacker-controlled-hash',
      pinEnabled: true,
      biometricEnabled: true,
    });
    const restored = parseLedgerBackupJSON(JSON.stringify({
      app: 'LEDGER',
      version: 1,
      data: dataset,
    }));

    expect(restored.profile.pinHash).toBeUndefined();
    expect(restored.profile.pinEnabled).toBe(false);
    expect(restored.profile.biometricEnabled).toBe(false);
  });

  it('rejects null and array roots as malformed backup data', () => {
    expect(() => parseLedgerBackupJSON('null')).toThrow('Invalid Ledger backup file format.');
    expect(() => parseLedgerBackupJSON('[]')).toThrow('Invalid Ledger backup file format.');
  });

  it('accepts a legacy bare dataset and supplies defaults for optional collections', () => {
    const { budgets, goals, assetsLiabilities, investments, subscriptions, bills, loans,
      notifications, reminders, pushSubscriptions, reminderDeliveryLogs, receiptScans,
      ...requiredData } = createBlankUserData();

    const legacy = parseLedgerBackupJSON(JSON.stringify(requiredData));
    expect(legacy.wallets).toHaveLength(1);
    expect(legacy.categories.length).toBeGreaterThan(0);
    expect(legacy.transactions).toEqual([]);
    expect(legacy.budgets).toEqual([]);
    expect(legacy.goals).toEqual([]);
    expect(legacy.assetsLiabilities).toEqual([]);
    expect(legacy.investments).toEqual([]);
    expect(legacy.subscriptions).toEqual([]);
    expect(legacy.bills).toEqual([]);
    expect(legacy.loans).toEqual([]);
    expect(legacy.notifications).toEqual([]);
    expect(legacy.reminders).toEqual([]);
    expect(legacy.pushSubscriptions).toEqual([]);
    expect(legacy.reminderDeliveryLogs).toEqual([]);
    expect(legacy.receiptScans).toEqual([]);

    // Keep the fixture's type relationship explicit without relying on optional fields.
    expect(requiredData.profile.fullName).toBeTruthy();
    void (requiredData as unknown as LedgerDataset);
    void [budgets, goals, assetsLiabilities, investments, subscriptions, bills, loans,
      notifications, reminders, pushSubscriptions, reminderDeliveryLogs, receiptScans];
  });

  it('rejects malformed backup data instead of returning a partial dataset', () => {
    expect(() => parseLedgerBackupJSON(JSON.stringify({
      profile: { fullName: 'Test User' },
      wallets: [],
      categories: [],
    }))).toThrow('Invalid Ledger backup file format.');
    expect(() => parseLedgerBackupJSON('{not-json')).toThrow();
  });
});
