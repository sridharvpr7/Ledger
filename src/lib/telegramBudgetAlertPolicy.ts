export type BudgetAlertThreshold = 50 | 75 | 90 | 100 | 101;

/** Return the highest crossed budget threshold, or null when no alert is due. */
export function getBudgetAlertThreshold(
  spent: number,
  limit: number,
): BudgetAlertThreshold | null {
  if (!Number.isFinite(spent) || !Number.isFinite(limit) || limit <= 0 || spent < 0) {
    return null;
  }

  const rawPercentage = (spent / limit) * 100;
  if (rawPercentage > 100) return 101;

  const percentage = Math.round(rawPercentage);
  if (percentage >= 100) return 100;
  if (percentage >= 90) return 90;
  if (percentage >= 75) return 75;
  if (percentage >= 50) return 50;
  return null;
}
