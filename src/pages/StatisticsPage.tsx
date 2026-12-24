import { useState } from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatMoney } from '../lib/format';
import {
  computeCashFlowSeries,
  computeMonthlySummary,
  computeSpendingBreakdown,
  computeTotalBalance,
} from '../lib/finance';
import { CashFlowAreaChart, DonutChart } from '../components/ui/Charts';

type PeriodTab = 'Day' | 'Week' | 'Month' | 'Year' | 'Custom';

export function StatisticsPage() {
  const { data, selectedMonth } = useLedger();
  const [period, setPeriod] = useState<PeriodTab>('Month');
  const [chartType, setChartType] = useState<'Area' | 'Bar'>('Area');

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;

  const summary = computeMonthlySummary(data.transactions, selectedMonth);
  const breakdown = computeSpendingBreakdown(data.transactions, data.categories, selectedMonth);
  const cashFlowSeries = computeCashFlowSeries(data.transactions, selectedMonth, 6);
  const totalWalletBalance = computeTotalBalance(data.wallets);

  const walletSlices = data.wallets.map((w) => ({
    label: w.name,
    value: Math.max(0, w.balance),
    percentage: totalWalletBalance > 0 ? Math.round((Math.max(0, w.balance) / totalWalletBalance) * 100) : 0,
    color: w.color,
  }));

  return (
    <div className="space-y-5">
      {/* Period Selector */}
      <div
        className="grid grid-cols-5 p-1 rounded-2xl gap-1"
        style={{ background: 'var(--panel)', border: '1px solid var(--edge)' }}
      >
        {(['Day', 'Week', 'Month', 'Year', 'Custom'] as PeriodTab[]).map((tab) => {
          const active = period === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setPeriod(tab)}
              className="rounded-xl text-[13px] min-h-[40px]"
              style={{
                background: active ? 'var(--accent-solid)' : 'transparent',
                color: active ? '#FFFFFF' : 'var(--muted)',
              }}
            >
              {tab}
            </button>
          );
        })}
      </div>

      {/* KPI Strip */}
      <section className="ledger-card p-5 grid grid-cols-3 gap-4">
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Income
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(summary.income, currency, { masked })}
          </div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Expenses
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(summary.expenses, currency, { masked })}
          </div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Net cash flow
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(summary.netCashFlow, currency, { masked })}
          </div>
        </div>
      </section>

      {/* Financial Health Banner */}
      <section className="ledger-card p-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-[16px]">Financial health</h2>
          <p className="text-[13px] mt-0.5" style={{ color: 'var(--muted)' }}>
            {summary.savingsRate}% of income retained · {period} view
          </p>
        </div>
        <div
          className="flex items-center gap-1.5 text-[14px] font-semibold tabular-nums"
          style={{ color: summary.netCashFlow >= 0 ? 'var(--pos)' : 'var(--neg)' }}
        >
          {summary.netCashFlow >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
          <span>{formatMoney(summary.netCashFlow, currency, { masked })}</span>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 ledger-card p-5 md:p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2>Cash flow</h2>
              <div className="flex items-center gap-4 mt-1 text-[12px]">
                <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--muted)' }}>
                  <span className="w-2 h-2 rounded-full bg-[#A791FF]" /> Income
                </span>
                <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--muted)' }}>
                  <span className="w-2 h-2 rounded-full bg-[#44D9AA]" /> Expenses
                </span>
              </div>
            </div>
            <select
              aria-label="Chart style"
              value={chartType}
              onChange={(e) => setChartType(e.target.value as 'Area' | 'Bar')}
              className="ledger-field w-auto min-w-[96px] min-h-[36px] text-[13px]"
            >
              <option value="Area">Area</option>
              <option value="Bar">Bar</option>
            </select>
          </div>
          {chartType === 'Area' ? (
            <CashFlowAreaChart data={cashFlowSeries} currency={currency} masked={masked} />
          ) : (
            <div className="grid grid-cols-6 gap-3 items-end h-[200px] pt-6">
              {cashFlowSeries.map((pt) => {
                const maxV = Math.max(1, ...cashFlowSeries.flatMap((p) => [p.income, p.expenses]));
                const incH = Math.max(4, Math.round((pt.income / maxV) * 140));
                const expH = Math.max(4, Math.round((pt.expenses / maxV) * 140));
                return (
                  <div key={pt.monthKey} className="flex flex-col items-center gap-2">
                    <div className="flex items-end gap-1.5 h-[145px]">
                      <div className="w-3 rounded-t-md bg-[#A791FF]" style={{ height: incH }} />
                      <div className="w-3 rounded-t-md bg-[#44D9AA]" style={{ height: expH }} />
                    </div>
                    <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
                      {pt.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 ledger-card p-5 md:p-6">
          <h2 className="mb-4">Spending breakdown</h2>
          <DonutChart
            slices={breakdown.map((b) => ({
              label: b.name,
              value: b.amount,
              percentage: b.percentage,
              color: b.color,
            }))}
            centerValue={formatMoney(summary.expenses, currency, { masked })}
            emptyText="No spending recorded."
          />
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 ledger-card p-5 md:p-6">
          <h2 className="mb-4">Wallet distribution</h2>
          <DonutChart
            slices={walletSlices}
            centerLabel="Total"
            centerValue={formatMoney(totalWalletBalance, currency, { masked })}
            emptyText="No wallets configured."
          />
        </section>

        <section className="lg:col-span-6 ledger-card p-5 md:p-6">
          <h2 className="mb-4">Activity history</h2>
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {cashFlowSeries.map((pt) => (
              <div key={pt.monthKey} className="py-2.5 flex items-center justify-between text-[13.5px]">
                <span className="font-medium">{pt.label}</span>
                <div className="flex items-center gap-4 tabular-nums">
                  <span style={{ color: 'var(--pos)' }}>
                    +{formatMoney(pt.income, currency, { masked })}
                  </span>
                  <span style={{ color: 'var(--neg)' }}>
                    -{formatMoney(pt.expenses, currency, { masked })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
