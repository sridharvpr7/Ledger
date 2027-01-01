import { describe, expect, it } from 'vitest';
import { computeLoanRepaymentBreakdown } from '../lib/loanCalculator';

describe('loan repayment principal and interest accounting', () => {
  const reducingAnnualLoan = {
    remainingAmount: 1000,
    interestRate: 12,
    interestRatePeriod: 'annual' as const,
    calculationMethod: 'reducing_balance' as const,
  };

  it('reduces outstanding principal only by the principal component', () => {
    const result = computeLoanRepaymentBreakdown(reducingAnnualLoan, 100);

    // One month's interest at 12% annual on 1,000 is 10.
    expect(result).toEqual({
      principalAmount: 90,
      interestAmount: 10,
      nextRemainingBalance: 910,
    });
  });

  it('keeps the full payment as principal for a zero-interest loan', () => {
    const result = computeLoanRepaymentBreakdown({
      ...reducingAnnualLoan,
      interestRate: 0,
      calculationMethod: 'zero_interest',
    }, 100);

    expect(result).toEqual({
      principalAmount: 100,
      interestAmount: 0,
      nextRemainingBalance: 900,
    });
  });

  it('does not reduce principal when the payment is fully consumed by interest', () => {
    const result = computeLoanRepaymentBreakdown(reducingAnnualLoan, 5);

    expect(result).toEqual({
      principalAmount: 0,
      interestAmount: 5,
      nextRemainingBalance: 1000,
    });
  });
});
