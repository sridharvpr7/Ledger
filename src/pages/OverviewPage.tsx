import { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Eye,
  EyeOff,
  Sparkles,
  TrendingUp,
  ChartNoAxesCombined,
  BriefcaseBusiness,
  Wallet as WalletIcon,
} from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatDayMonth, formatMoney, formatTimeShort } from '../lib/format';
import {
  computeBudgetProgress,
  computeCashFlowSeries,
  computeMonthlySummary,
  computeNetWorth,
  computeSpendingBreakdown,
  computeTotalBalance,
  computeInvestmentSummary,
} from '../lib/finance';
import { generateInsights } from '../lib/aiInsights';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { CashFlowAreaChart, DonutChart } from '../components/ui/Charts';
import type { TransactionType } from '../types/ledger';

export function OverviewPage({
  onQuickTransaction,
  onOpenAddWallet,
}: {
  onQuickTransaction: (type: TransactionType) => void;
  onOpenAddWallet: () => void;
}) {
  const { data, selectedMonth, setRoute, updateProfile } = useLedger();
  const [cashFlowRange, setCashFlowRange] = useState<3 | 6 | 12>(6);

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;

  const totalBalance = computeTotalBalance(data.wallets);
  const summary = computeMonthlySummary(data.transactions, selectedMonth);
  const cashFlowSeries = computeCashFlowSeries(data.transactions, selectedMonth, cashFlowRange);
  const breakdown = computeSpendingBreakdown(data.transactions, data.categories, selectedMonth);
  const budgets = computeBudgetProgress(data.budgets, data.transactions, data.categories, selectedMonth);
  const netWorth = computeNetWorth(
    data.wallets,
    data.investments,
    data.assetsLiabilities,
    data.loans,
  );
  const insights = generateInsights(data, selectedMonth);
  const portfolio = computeInvestmentSummary(data.investments);

  const catMap = new Map(data.categories.map((c) => [c.id, c]));
  const walletMap = new Map(data.wallets.map((w) => [w.id, w]));

  const recentTx = [...data.transactions]
    .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
    .slice(0, 5);

  const upcomingBills = data.bills.filter((b) => b.status !== 'paid').slice(0, 4);

  return (
    <div className="space-y-5">
      {/* Row 1: Hero Gradient Balance Card + My Wallets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div
          className="lg:col-span-8 rounded-[22px] p-6 md:p-7 text-white relative overflow-hidden flex flex-col justify-between min-h-[215px]"
          style={{
            background: 'linear-gradient(125deg, #7455F2 0%, #5B3BE0 45%, #3B249E 100%)',
          }}
        >
          {/* Decorative wave SVG */}
          <svg
            viewBox="0 0 400 220"
            className="absolute right-0 bottom-0 w-[320px] h-[220px] opacity-30 pointer-events-none"
            fill="none"
          >
            {Array.from({ length: 20 }).map((_, i) => (
              <path
                key={i}
                d={`M ${40 + i * 7} 220 Q ${190 + i * 4} ${70 + i * 4}, 400 ${20 + i * 9}`}
                stroke="#E0D7FF"
                strokeWidth="1.1"
              />
            ))}
          </svg>

          <div className="relative z-10">
            <div className="flex items-center gap-2 text-white/85 text-[13px] font-medium">
              <span>Total balance</span>
              <button
                type="button"
                onClick={() => updateProfile({ maskAmounts: !masked })}
                aria-label={masked ? 'Show amounts' : 'Hide amounts'}
                className="min-h-0 w-7 h-7 rounded-lg hover:bg-white/15 text-white/90"
              >
                {masked ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            <div className="text-[34px] md:text-[42px] font-bold tracking-tight tabular-nums mt-1">
              {formatMoney(totalBalance, currency, { masked })}
            </div>

            <div className="inline-flex items-center gap-2 mt-2">
              <span className="text-[12px] text-white/80">Across your wallets</span>
            </div>
          </div>

          <div className="relative z-10 grid grid-cols-3 gap-4 pt-6 mt-4 border-t border-white/15">
            <div>
              <div className="flex items-center gap-1 text-[12px] text-white/80">
                <ArrowDownLeft size={13} /> Income
              </div>
              <div className="text-[16px] md:text-[18px] font-semibold tabular-nums mt-0.5">
                {formatMoney(summary.income, currency, { masked })}
              </div>
            </div>
            <div>
              <div className="flex items-center gap-1 text-[12px] text-white/80">
                <ArrowUpRight size={13} /> Expenses
              </div>
              <div className="text-[16px] md:text-[18px] font-semibold tabular-nums mt-0.5">
                {formatMoney(summary.expenses, currency, { masked })}
              </div>
            </div>
            <div>
              <div className="flex items-center gap-1 text-[12px] text-white/80">
                <TrendingUp size={13} /> Net cash flow
              </div>
              <div className="text-[16px] md:text-[18px] font-semibold tabular-nums mt-0.5">
                {formatMoney(summary.netCashFlow, currency, { masked })}
              </div>
            </div>
          </div>
        </div>

        {/* My Wallets */}
        <section className="lg:col-span-4 ledger-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <h2>My wallets</h2>
            <button
              type="button"
              onClick={() => setRoute('wallets')}
              className="min-h-0 text-[13px] font-medium"
              style={{ color: 'var(--accent)' }}
            >
              View all <ArrowRight size={14} />
            </button>
          </div>
          <div className="space-y-2.5">
            {data.wallets.slice(0, 3).map((wallet) => (
              <button
                key={wallet.id}
                type="button"
                onClick={() => setRoute('wallets')}
                className="w-full justify-between px-3 py-2.5 rounded-2xl transition-colors hover:bg-white/[0.03]"
                style={{ border: '1px solid var(--edge)' }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <CategoryIcon icon={wallet.icon} color={wallet.color} boxSize={36} size={16} />
                  <span className="text-[14px] font-medium truncate">{wallet.name}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[14px] font-semibold tabular-nums">
                    {formatMoney(wallet.balance, currency, { masked })}
                  </span>
                  <ChevronRight size={15} style={{ color: 'var(--muted)' }} />
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Row 2: Quick Actions */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => onQuickTransaction('income')}
          className="ledger-card px-4 py-3.5 justify-start md:justify-center gap-3 hover:border-[var(--accent)]"
        >
          <span
            className="w-9 h-9 rounded-xl flex items-center justify-center"
            style={{ background: 'var(--pos-soft)', color: 'var(--pos)' }}
          >
            <ArrowDownLeft size={17} />
          </span>
          <span className="text-[13.5px] font-medium">Add income</span>
        </button>

        <button
          type="button"
          onClick={() => onQuickTransaction('expense')}
          className="ledger-card px-4 py-3.5 justify-start md:justify-center gap-3 hover:border-[var(--accent)]"
        >
          <span
            className="w-9 h-9 rounded-xl flex items-center justify-center"
            style={{ background: 'var(--neg-soft)', color: 'var(--neg)' }}
          >
            <ArrowUpRight size={17} />
          </span>
          <span className="text-[13.5px] font-medium">Add expense</span>
        </button>

        <button
          type="button"
          onClick={() => onQuickTransaction('transfer')}
          className="ledger-card px-4 py-3.5 justify-start md:justify-center gap-3 hover:border-[var(--accent)]"
        >
          <span
            className="w-9 h-9 rounded-xl flex items-center justify-center"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <ArrowRight size={17} />
          </span>
          <span className="text-[13.5px] font-medium">Transfer</span>
        </button>

        <button
          type="button"
          onClick={onOpenAddWallet}
          className="ledger-card px-4 py-3.5 justify-start md:justify-center gap-3 hover:border-[var(--accent)]"
        >
          <span
            className="w-9 h-9 rounded-xl flex items-center justify-center"
            style={{ background: 'rgba(91, 155, 255, 0.14)', color: '#5B9BFF' }}
          >
            <WalletIcon size={17} />
          </span>
          <span className="text-[13.5px] font-medium">Add wallet</span>
        </button>
      </div>

      {/* Row 3: Cash Flow Chart + Spending Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 ledger-card p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2>Cash flow</h2>
              <div className="flex items-center gap-4 mt-1.5 text-[12px]">
                <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--muted)' }}>
                  <span className="w-2 h-2 rounded-full bg-[#A791FF]" /> Income
                </span>
                <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--muted)' }}>
                  <span className="w-2 h-2 rounded-full bg-[#44D9AA]" /> Expenses
                </span>
              </div>
            </div>

            <select
              aria-label="Cash flow range"
              value={cashFlowRange}
              onChange={(e) => setCashFlowRange(Number(e.target.value) as 3 | 6 | 12)}
              className="ledger-field w-auto min-w-[140px] min-h-[38px] text-[13px]"
            >
              <option value={3}>Last 3 months</option>
              <option value={6}>Last 6 months</option>
              <option value={12}>Last 12 months</option>
            </select>
          </div>

          <CashFlowAreaChart data={cashFlowSeries} currency={currency} masked={masked} />
        </section>

        <section className="lg:col-span-5 ledger-card p-5 md:p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <h2>Spending breakdown</h2>
            <button
              type="button"
              onClick={() => setRoute('statistics')}
              className="min-h-0 text-[13px] font-medium"
              style={{ color: 'var(--accent)' }}
            >
              Details <ArrowRight size={14} />
            </button>
          </div>

          <DonutChart
            slices={breakdown.map((b) => ({
              label: b.name,
              value: b.amount,
              percentage: b.percentage,
              color: b.color,
            }))}
            centerValue={formatMoney(summary.expenses, currency, { masked })}
            emptyText="No expenses recorded this month."
          />
        </section>
      </div>

      {/* Row 4: Recent Transactions + AI Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 ledger-card p-5 md:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2>Recent transactions</h2>
            <button
              type="button"
              onClick={() => setRoute('transactions')}
              className="min-h-0 text-[13px] font-medium"
              style={{ color: 'var(--accent)' }}
            >
              View all <ArrowRight size={14} />
            </button>
          </div>

          {recentTx.length === 0 ? (
            <p className="py-8 text-center text-[13px]" style={{ color: 'var(--muted)' }}>
              No activity yet
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
              {recentTx.map((tx) => {
                const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
                const wal = walletMap.get(tx.walletId);
                return (
                  <div key={tx.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <CategoryIcon
                        icon={cat?.icon ?? (tx.type === 'transfer' ? 'repeat' : 'tag')}
                        color={cat?.color ?? '#A791FF'}
                      />
                      <div className="min-w-0">
                        <div className="text-[14px] font-medium truncate">{tx.description}</div>
                        <div className="text-[12px] truncate" style={{ color: 'var(--muted)' }}>
                          {formatDayMonth(tx.occurredAt)} · {formatTimeShort(tx.occurredAt)} ·{' '}
                          {wal?.name ?? 'Wallet'}
                        </div>
                      </div>
                    </div>
                    <span
                      className="text-[14px] font-semibold tabular-nums shrink-0"
                      style={{
                        color:
                          tx.type === 'income'
                            ? 'var(--pos)'
                            : tx.type === 'expense'
                              ? 'var(--neg)'
                              : 'var(--text)',
                      }}
                    >
                      {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                      {formatMoney(tx.amount, currency, { masked })}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 ledger-card p-5 md:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Sparkles size={18} style={{ color: 'var(--accent)' }} />
                <h2>AI insights</h2>
              </div>
              <button
                type="button"
                onClick={() => setRoute('insights')}
                className="min-h-0 text-[13px] font-medium"
                style={{ color: 'var(--accent)' }}
              >
                Explore <ArrowRight size={14} />
              </button>
            </div>
            <div className="space-y-3">
              {insights.slice(0, 3).map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-2xl"
                  style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
                >
                  <div className="text-[13px] font-semibold mb-1">{item.title}</div>
                  <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--muted)' }}>
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      <section className="ledger-card p-5 md:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ChartNoAxesCombined size={19} style={{ color: 'var(--accent)' }} />
          <h2>Indian Market Overview</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {['NIFTY 50', 'SENSEX'].map((index) => (
            <div key={index} className="rounded-2xl p-4 space-y-2" style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}>
              <div className="flex items-center justify-between gap-2">
                <strong>{index}</strong>
                <span className="text-[11px] rounded-full px-2 py-1" style={{ color: 'var(--muted)', background: 'var(--panel)' }}>Not connected</span>
              </div>
              <div className="text-[24px] font-semibold">—</div>
              <p className="text-[12px]" style={{ color: 'var(--muted)' }}>Verified index data unavailable</p>
              <div className="grid grid-cols-3 gap-2 pt-2 border-t text-[12px]" style={{ borderColor: 'var(--edge)', color: 'var(--muted)' }}>
                {['Previous close', 'Day high', 'Day low'].map(label => <div key={label}>{label}<strong className="block mt-1">—</strong></div>)}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="ledger-card p-5 md:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BriefcaseBusiness size={19} style={{ color: 'var(--accent)' }} />
            <h2>Portfolio snapshot</h2>
          </div>
          <button type="button" onClick={() => setRoute('investments')} className="ledger-btn-secondary">
            View investments <ArrowRight size={15} />
          </button>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            ['Invested', formatMoney(portfolio.invested, currency, { masked })],
            ['Current value', formatMoney(portfolio.currentValue, currency, { masked })],
            ['Profit / loss', formatMoney(portfolio.profitLoss, currency, { masked, signed: true })],
            ['Return', masked || !portfolio.invested ? '—' : `${portfolio.returnPct.toFixed(2)}%`],
          ].map(([label, value], i) => (
            <div key={label} className="rounded-xl p-3 min-w-0" style={{ background: 'var(--field)' }}>
              <div className="text-[12px]" style={{ color: 'var(--muted)' }}>{label}</div>
              <strong className="block mt-1 text-[18px] tabular-nums" style={{ color: i === 2 || i === 3 ? portfolio.profitLoss >= 0 ? 'var(--pos)' : 'var(--neg)' : 'var(--text)' }}>{value}</strong>
            </div>
          ))}
        </div>
        <p className="text-[12px]" style={{ color: 'var(--muted)' }}>Based on recorded valuations. Market prices are not connected.</p>
      </section>

      {/* Row 5: Upcoming Bills, Budgets, Net Worth & Savings Goals */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <section className="ledger-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2>Upcoming bills</h2>
            <button
              type="button"
              onClick={() => setRoute('bills')}
              className="min-h-0 text-[13px]"
              style={{ color: 'var(--accent)' }}
            >
              View all <ArrowRight size={14} />
            </button>
          </div>
          <div className="space-y-2.5">
            {upcomingBills.length === 0 ? (
              <p className="text-[13px]" style={{ color: 'var(--muted)' }}>
                No upcoming bills.
              </p>
            ) : (
              upcomingBills.map((bill) => (
                <div
                  key={bill.id}
                  className="flex items-center justify-between gap-2 py-2 border-b last:border-b-0"
                  style={{ borderColor: 'var(--edge)' }}
                >
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium truncate">{bill.name}</div>
                    <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                      {formatDayMonth(bill.dueDate)} ·{' '}
                      <span
                        style={{
                          color:
                            bill.status === 'overdue'
                              ? 'var(--neg)'
                              : bill.status === 'due_today'
                                ? 'var(--warn)'
                                : 'var(--muted)',
                        }}
                      >
                        {bill.status === 'due_today'
                          ? 'Due today'
                          : bill.status === 'overdue'
                            ? 'Overdue'
                            : 'Upcoming'}
                      </span>
                    </div>
                  </div>
                  <span className="text-[13.5px] font-semibold tabular-nums">
                    {formatMoney(bill.amount, currency, { masked })}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="ledger-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2>Budgets</h2>
            <button
              type="button"
              onClick={() => setRoute('budgets')}
              className="min-h-0 text-[13px]"
              style={{ color: 'var(--accent)' }}
            >
              Manage <ArrowRight size={14} />
            </button>
          </div>
          <div className="space-y-3">
            {budgets.slice(0, 3).map((b) => (
              <div key={b.budget.id}>
                <div className="flex items-center justify-between text-[13px] mb-1">
                  <span className="font-medium">{b.category?.name ?? 'Category'}</span>
                  <span className="tabular-nums" style={{ color: 'var(--muted)' }}>
                    {b.percentage}%
                  </span>
                </div>
                <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--field)' }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, b.percentage)}%`,
                      background:
                        b.status === 'over'
                          ? 'var(--neg)'
                          : b.status === 'near_limit'
                            ? 'var(--warn)'
                            : b.category?.color ?? 'var(--accent)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="ledger-card p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2>Net worth</h2>
              <button
                type="button"
                onClick={() => setRoute('net-worth')}
                className="min-h-0 text-[13px]"
                style={{ color: 'var(--accent)' }}
              >
                Details <ArrowRight size={14} />
              </button>
            </div>
            <div className="text-[24px] font-bold tabular-nums">
              {formatMoney(netWorth.netWorth, currency, { masked })}
            </div>
            <div className="grid grid-cols-2 gap-3 mt-4 text-[12.5px]">
              <div className="p-3 rounded-xl" style={{ background: 'var(--field)' }}>
                <div style={{ color: 'var(--muted)' }}>Assets</div>
                <div className="font-semibold tabular-nums mt-0.5" style={{ color: 'var(--pos)' }}>
                  {formatMoney(netWorth.totalAssets, currency, { masked })}
                </div>
              </div>
              <div className="p-3 rounded-xl" style={{ background: 'var(--field)' }}>
                <div style={{ color: 'var(--muted)' }}>Liabilities</div>
                <div className="font-semibold tabular-nums mt-0.5" style={{ color: 'var(--neg)' }}>
                  {formatMoney(netWorth.totalLiabilities, currency, { masked })}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="ledger-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2>Savings goals</h2>
            <button
              type="button"
              onClick={() => setRoute('goals')}
              className="min-h-0 text-[13px]"
              style={{ color: 'var(--accent)' }}
            >
              View all <ArrowRight size={14} />
            </button>
          </div>
          <div className="space-y-3">
            {data.goals.length === 0 ? (
              <p className="text-[13px]" style={{ color: 'var(--muted)' }}>
                No savings goals yet.
              </p>
            ) : (
              data.goals.slice(0, 3).map((goal) => {
                const pct =
                  goal.targetAmount > 0
                    ? Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 100))
                    : 0;
                return (
                  <div key={goal.id}>
                    <div className="flex items-center justify-between text-[13px] mb-1">
                      <span className="font-medium">{goal.name}</span>
                      <span className="tabular-nums" style={{ color: 'var(--muted)' }}>
                        {pct}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--field)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${pct}%`, background: goal.color }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
