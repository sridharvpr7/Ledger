import { describe, expect, it } from 'vitest';
import { computeLoanRepaymentBreakdown } from '../lib/loanCalculator';

describe('loan repayment principal and interest accounting', () => {
  const reducingAnnualLoan = {
    totalAmount: 1000,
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


  it('allocates flat interest using the original principal rather than the remaining balance', () => {
    const result = computeLoanRepaymentBreakdown({
      ...reducingAnnualLoan,
      remainingAmount: 800,
      interestRate: 2,
      interestRatePeriod: 'monthly',
      calculationMethod: 'flat',
    }, 100);

    // Flat interest is 2% of the original 1,000 principal per month.
    expect(result).toEqual({
      principalAmount: 80,
      interestAmount: 20,
      nextRemainingBalance: 720,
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

  it('does not reduce principal below zero when a payment exceeds the outstanding balance', () => {
    const result = computeLoanRepaymentBreakdown({
      ...reducingAnnualLoan,
      interestRate: 0,
      calculationMethod: 'zero_interest',
    }, 1500);

    expect(result).toEqual({
      principalAmount: 1000,
      interestAmount: 0,
      nextRemainingBalance: 0,
    });
  });
});
