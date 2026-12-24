import type { InvestmentTxRecord } from '../types/market';

export interface HoldingCalculationResult {
  unitsHeld: number;
  investedValue: number;
  averageCostPerUnit: number;
  currentValue: number | null;
  profitLoss: number | null;
  returnPct: number | null;
  realizedPnL: number;
  totalFees: number;
}

/**
 * Computes stock or mutual fund holding metrics from dated buy/sell/SIP/redemption transactions.
 * Handles partial sales/redemptions, fees, zero quantities, and missing current prices.
 */
export function calculateHoldingFromTransactions(
  transactions: InvestmentTxRecord[],
  latestPrice: number | null | undefined,
): HoldingCalculationResult {
  const ordered = [...transactions].sort((a, b) => a.txDate.localeCompare(b.txDate));

  let unitsHeld = 0;
  let investedValue = 0;
  let realizedPnL = 0;
  let totalFees = 0;

  for (const tx of ordered) {
    if (!Number.isFinite(tx.units) || tx.units <= 0 || !Number.isFinite(tx.pricePerUnit) || tx.pricePerUnit < 0) {
      continue;
    }
    const fee = Number.isFinite(tx.fees) && tx.fees > 0 ? tx.fees : 0;
    totalFees += fee;

    if (tx.kind === 'buy' || tx.kind === 'purchase' || tx.kind === 'sip' || tx.kind === 'additional_purchase') {
      const cost = tx.units * tx.pricePerUnit + fee;
      unitsHeld += tx.units;
      investedValue += cost;
    } else if (tx.kind === 'sell' || tx.kind === 'redemption') {
      if (unitsHeld <= 0) continue;
      const unitsToSell = Math.min(unitsHeld, tx.units);
      const avgCost = investedValue / unitsHeld;
      const costBasisSold = avgCost * unitsToSell;
      const proceeds = unitsToSell * tx.pricePerUnit - fee;

      realizedPnL += proceeds - costBasisSold;
      unitsHeld -= unitsToSell;
      investedValue = Math.max(0, investedValue - costBasisSold);
    }
  }

  const averageCostPerUnit = unitsHeld > 0 ? investedValue / unitsHeld : 0;
  const hasValidPrice = typeof latestPrice === 'number' && Number.isFinite(latestPrice) && latestPrice > 0;

  if (unitsHeld <= 0) {
    return {
      unitsHeld: 0,
      investedValue: 0,
      averageCostPerUnit: 0,
      currentValue: 0,
      profitLoss: 0,
      returnPct: 0,
      realizedPnL: round2(realizedPnL),
      totalFees: round2(totalFees),
    };
  }

  if (!hasValidPrice) {
    return {
      unitsHeld: round4(unitsHeld),
      investedValue: round2(investedValue),
      averageCostPerUnit: round2(averageCostPerUnit),
      currentValue: null,
      profitLoss: null,
      returnPct: null,
      realizedPnL: round2(realizedPnL),
      totalFees: round2(totalFees),
    };
  }

  const currentValue = unitsHeld * latestPrice;
  const profitLoss = currentValue - investedValue;
  const returnPct = investedValue > 0 ? (profitLoss / investedValue) * 100 : 0;

  return {
    unitsHeld: round4(unitsHeld),
    investedValue: round2(investedValue),
    averageCostPerUnit: round2(averageCostPerUnit),
    currentValue: round2(currentValue),
    profitLoss: round2(profitLoss),
    returnPct: round2(returnPct),
    realizedPnL: round2(realizedPnL),
    totalFees: round2(totalFees),
  };
}

export interface DatedCashFlow {
  date: string; // YYYY-MM-DD
  amount: number; // Negative for outflows (investments), positive for inflows (redemptions/current value)
}

/**
 * Computes annualized XIRR from dated cash flows using Newton-Raphson.
 * Returns null if cash flows lack both positive and negative entries or fail to converge.
 */
export function computeXirr(cashFlows: DatedCashFlow[]): number | null {
  if (cashFlows.length < 2) return null;
  const hasPos = cashFlows.some((c) => c.amount > 0);
  const hasNeg = cashFlows.some((c) => c.amount < 0);
  if (!hasPos || !hasNeg) return null;

  const parsed = cashFlows
    .map((c) => ({ time: Date.parse(c.date), amount: c.amount }))
    .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.amount))
    .sort((a, b) => a.time - b.time);

  if (parsed.length < 2) return null;
  const t0 = parsed[0].time;
  const MS_PER_YEAR = 365 * 24 * 60 * 60 * 1000;

  const npv = (rate: number) =>
    parsed.reduce((sum, cf) => {
      const years = (cf.time - t0) / MS_PER_YEAR;
      return sum + cf.amount / Math.pow(1 + rate, years);
    }, 0);

  const dNpv = (rate: number) =>
    parsed.reduce((sum, cf) => {
      const years = (cf.time - t0) / MS_PER_YEAR;
      if (years === 0) return sum;
      return sum - (years * cf.amount) / Math.pow(1 + rate, years + 1);
    }, 0);

  let rate = 0.12;
  for (let i = 0; i < 60; i++) {
    const f = npv(rate);
    const df = dNpv(rate);
    if (!Number.isFinite(f) || !Number.isFinite(df) || Math.abs(df) < 1e-10) break;
    const next = rate - f / df;
    if (!Number.isFinite(next) || next <= -0.999) break;
    if (Math.abs(next - rate) < 1e-6) {
      return round2(next * 100);
    }
    rate = next;
  }

  return null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
