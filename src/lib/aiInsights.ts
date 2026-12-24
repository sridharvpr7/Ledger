import type { LedgerDataset } from '../types/ledger';
import { formatMoney, toMonthKey } from './format';
import {
  compute30DayForecast,
  computeBudgetProgress,
  computeMonthlySummary,
  computeNetWorth,
  computeSpendingBreakdown,
} from './finance';

export interface InsightCardData {
  id: string;
  title: string;
  body: string;
  tone: 'neutral' | 'positive' | 'warning';
}

export function generateInsights(data: LedgerDataset, monthKey: string): InsightCardData[] {
  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;
  const monthTx = data.transactions.filter((t) => toMonthKey(t.occurredAt) === monthKey);
  const expenses = monthTx.filter((t) => t.type === 'expense');
  const summary = computeMonthlySummary(data.transactions, monthKey);
  const budgets = computeBudgetProgress(data.budgets, data.transactions, data.categories, monthKey);
  const forecast = compute30DayForecast(data, monthKey);

  const cards: InsightCardData[] = [];

  if (expenses.length > 0) {
    const largest = [...expenses].sort((a, b) => b.amount - a.amount)[0];
    const avg = expenses.reduce((s, e) => s + e.amount, 0) / expenses.length;
    const pctOfSpend = summary.expenses > 0 ? Math.round((largest.amount / summary.expenses) * 100) : 0;
    const ratioNote =
      largest.amount > avg * 2 ? 'This is more than twice your average expense. Check the entry.' : 'This is your largest single outlay this month.';
    cards.push({
      id: 'spending-patterns',
      title: 'Spending patterns',
      body: `${largest.description} was the largest expense at ${formatMoney(largest.amount, currency, { masked })} (${pctOfSpend}% of spending). ${ratioNote}`,
      tone: largest.amount > avg * 2 ? 'warning' : 'neutral',
    });
  } else {
    cards.push({
      id: 'spending-patterns',
      title: 'Spending patterns',
      body: 'No expense entries recorded for this month yet. Add an expense to see pattern analysis.',
      tone: 'neutral',
    });
  }

  const nearOrOver = budgets.filter((b) => b.status !== 'healthy').sort((a, b) => b.percentage - a.percentage);
  if (nearOrOver.length > 0) {
    const top = nearOrOver[0];
    cards.push({
      id: 'budget-check',
      title: 'Budget check',
      body:
        top.status === 'over'
          ? `${top.category?.name ?? 'Category'} exceeded its budget (${top.percentage}%). Over by ${formatMoney(top.spent - top.budget.amount, currency, { masked })}.`
          : `${top.category?.name ?? 'Category'} has used ${top.percentage}% of its budget. Keep remaining spending below ${formatMoney(top.remaining, currency, { masked })}.`,
      tone: 'warning',
    });
  } else if (budgets.length > 0) {
    cards.push({
      id: 'budget-check',
      title: 'Budget check',
      body: 'All active category budgets are currently within healthy limits.',
      tone: 'positive',
    });
  }

  const unpaidBills = data.bills.filter((b) => b.status !== 'paid');
  const activeSubs = data.subscriptions.filter((s) => s.status === 'active');
  const totalUnpaidBills = unpaidBills.reduce((s, b) => s + b.amount, 0);
  const names = [...unpaidBills.map((b) => b.name), ...activeSubs.map((s) => s.name)].slice(0, 6);
  cards.push({
    id: 'upcoming-obligations',
    title: 'Upcoming obligations',
    body:
      unpaidBills.length + activeSubs.length > 0
        ? `${formatMoney(totalUnpaidBills, currency, { masked })} in unpaid bills plus ${activeSubs.length} active subscriptions (${names.join(', ')}).`
        : 'No unpaid bills or active subscriptions on record.',
    tone: unpaidBills.some((b) => b.status === 'overdue') ? 'warning' : 'neutral',
  });

  const remainingAfterBills = Math.max(0, summary.netCashFlow - totalUnpaidBills);
  const tenPctSavings = remainingAfterBills * 0.1;
  cards.push({
    id: 'savings-outlook',
    title: 'Savings outlook',
    body:
      summary.netCashFlow > 0
        ? `After allowing for upcoming bills, setting aside 10% of remaining cash flow would add ${formatMoney(tenPctSavings, currency, { masked })} to savings.`
        : `Net cash flow is currently ${formatMoney(summary.netCashFlow, currency, { masked })}. Trim discretionary categories to rebuild surplus.`,
    tone: summary.netCashFlow > 0 ? 'positive' : 'warning',
  });

  cards.push({
    id: 'cash-forecast',
    title: '30-day cash forecast',
    body: `Starting from ${formatMoney(forecast.startingBalance, currency, { masked })}, accounting for ${formatMoney(forecast.scheduledBillsAndSubs, currency, { masked })} in upcoming bills & subscriptions, projected balance is ${formatMoney(forecast.projectedBalance, currency, { masked })}.`,
    tone: forecast.projectedBalance >= forecast.startingBalance ? 'positive' : 'neutral',
  });

  return cards;
}

export function answerLedgerQuestion(question: string, data: LedgerDataset, monthKey: string): string {
  const q = question.toLowerCase();
  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;
  const summary = computeMonthlySummary(data.transactions, monthKey);
  const breakdown = computeSpendingBreakdown(data.transactions, data.categories, monthKey);
  const budgets = computeBudgetProgress(data.budgets, data.transactions, data.categories, monthKey);
  const netWorth = computeNetWorth(data.wallets, data.investments, data.assetsLiabilities, data.loans);

  if (q.includes('spend') || q.includes('most') || q.includes('category')) {
    if (breakdown.length === 0) {
      return 'You have not recorded any expenses for this month yet.';
    }
    const top = breakdown[0];
    const second = breakdown[1];
    return `Your highest spending category is ${top.name} at ${formatMoney(top.amount, currency, { masked })} (${top.percentage}% of ${formatMoney(summary.expenses, currency, { masked })})${
      second ? `, followed by ${second.name} at ${formatMoney(second.amount, currency, { masked })} (${second.percentage}%)` : ''
    }.`;
  }

  if (q.includes('bill') || q.includes('due') || q.includes('overdue')) {
    const unpaid = data.bills.filter((b) => b.status !== 'paid');
    if (unpaid.length === 0) return 'All bills are currently paid!';
    const overdue = unpaid.filter((b) => b.status === 'overdue');
    const dueToday = unpaid.filter((b) => b.status === 'due_today');
    const total = unpaid.reduce((s, b) => s + b.amount, 0);
    return `You have ${unpaid.length} unpaid bills totaling ${formatMoney(total, currency, { masked })}. ${
      overdue.length ? `Overdue: ${overdue.map((b) => `${b.name} (${formatMoney(b.amount, currency, { masked })})`).join(', ')}. ` : ''
    }${dueToday.length ? `Due today: ${dueToday.map((b) => `${b.name} (${formatMoney(b.amount, currency, { masked })})`).join(', ')}.` : ''}`;
  }

  if (q.includes('save') || q.includes('saving') || q.includes('budget')) {
    const tight = budgets.filter((b) => b.status !== 'healthy');
    const tip = tight.length
      ? `Watch ${tight.map((b) => `${b.category?.name ?? 'Category'} (${b.percentage}% used)`).join(', ')}.`
      : 'Your category budgets are on track.';
    return `Your current monthly net cash flow is ${formatMoney(summary.netCashFlow, currency, { masked })} (${summary.savingsRate}% of income retained). ${tip}`;
  }

  if (q.includes('net worth') || q.includes('asset') || q.includes('wealth')) {
    return `Your total net worth is ${formatMoney(netWorth.netWorth, currency, { masked })} (${formatMoney(netWorth.totalAssets, currency, { masked })} in assets minus ${formatMoney(netWorth.totalLiabilities, currency, { masked })} in liabilities).`;
  }

  return `This month: ${formatMoney(summary.income, currency, { masked })} in income, ${formatMoney(summary.expenses, currency, { masked })} in expenses, and ${formatMoney(summary.netCashFlow, currency, { masked })} net cash flow. Ask about your top spending, due bills, savings rate, or net worth for specifics.`;
}
