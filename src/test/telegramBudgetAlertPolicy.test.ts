import { describe, expect, it } from 'vitest';
import { getBudgetAlertThreshold } from '../lib/telegramBudgetAlertPolicy';

describe('Telegram budget alert threshold policy', () => {
  it('returns the highest crossed threshold', () => {
    expect(getBudgetAlertThreshold(50, 100)).toBe(50);
    expect(getBudgetAlertThreshold(76, 100)).toBe(75);
    expect(getBudgetAlertThreshold(92, 100)).toBe(90);
    expect(getBudgetAlertThreshold(100, 100)).toBe(100);
    expect(getBudgetAlertThreshold(100.5, 100)).toBe(101);
  });

  it('does not return an alert below the first threshold', () => {
    expect(getBudgetAlertThreshold(49, 100)).toBeNull();
  });

  it('rejects invalid or non-positive limits', () => {
    expect(getBudgetAlertThreshold(10, 0)).toBeNull();
    expect(getBudgetAlertThreshold(10, -100)).toBeNull();
    expect(getBudgetAlertThreshold(Number.NaN, 100)).toBeNull();
    expect(getBudgetAlertThreshold(-1, 100)).toBeNull();
  });
});
