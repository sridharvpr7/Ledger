import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatMoney, formatMonthLabel } from '../lib/format';
import { computeBudgetProgress, computeMonthlySummary } from '../lib/finance';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { Modal } from '../components/ui/Modal';

export function BudgetsPage({
  addOpen,
  onOpenAdd,
  onCloseAdd,
}: {
  addOpen: boolean;
  onOpenAdd: () => void;
  onCloseAdd: () => void;
}) {
  const { data, selectedMonth, upsertBudget, deleteBudget } = useLedger();
  const expenseCategories = data.categories.filter((c) => c.type === 'expense');

  const [categoryId, setCategoryId] = useState(expenseCategories[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;

  const progressList = computeBudgetProgress(
    data.budgets,
    data.transactions,
    data.categories,
    selectedMonth,
  );
  const summary = computeMonthlySummary(data.transactions, selectedMonth);

  const totalBudget = progressList.reduce((s, b) => s + b.budget.amount, 0);
  const totalSpent = summary.expenses;
  const remaining = Math.max(0, totalBudget - totalSpent);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter a budget limit greater than zero.');
      return;
    }
    if (!categoryId) {
      setError('Select a category.');
      return;
    }
    upsertBudget({ categoryId, amount: num, monthKey: selectedMonth });
    setAmount('');
    setError(null);
    onCloseAdd();
  };

  const historyMonths = ['2026-12', '2026-11', '2026-10'];

  return (
    <div className="space-y-5">
      <div className="flex justify-end lg:hidden">
        <button type="button" onClick={onOpenAdd} className="ledger-btn-primary">
          <Plus size={16} /> Add budget
        </button>
      </div>

      {/* KPI Strip */}
      <section className="ledger-card p-5 grid grid-cols-3 gap-4">
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Monthly budget
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(totalBudget, currency, { masked })}
          </div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Spent
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(totalSpent, currency, { masked })}
          </div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Remaining
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(remaining, currency, { masked })}
          </div>
        </div>
      </section>

      {/* Budget cards */}
      {progressList.length === 0 ? (
        <section className="ledger-card p-10 text-center">
          <p className="text-[14px]" style={{ color: 'var(--muted)' }}>
            No budgets configured for {formatMonthLabel(selectedMonth)}.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {progressList.map((item) => {
            const barColor =
              item.status === 'over'
                ? 'var(--neg)'
                : item.status === 'near_limit'
                  ? 'var(--warn)'
                  : item.category?.color ?? 'var(--accent)';

            return (
              <section key={item.budget.id} className="ledger-card p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <CategoryIcon
                    icon={item.category?.icon ?? 'tag'}
                    color={item.category?.color ?? '#A791FF'}
                  />
                  <button
                    type="button"
                    onClick={() => deleteBudget(item.budget.id)}
                    aria-label={`Delete ${item.category?.name ?? 'budget'}`}
                    className="w-8 h-8 min-h-0 rounded-lg opacity-60 hover:opacity-100"
                    style={{ color: 'var(--neg)' }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[15px] font-semibold">{item.category?.name ?? 'Category'}</span>
                  <span
                    className="text-[12.5px] font-medium tabular-nums"
                    style={{
                      color:
                        item.status === 'over'
                          ? 'var(--neg)'
                          : item.status === 'near_limit'
                            ? 'var(--warn)'
                            : 'var(--muted)',
                    }}
                  >
                    {item.percentage}%
                    {item.status === 'near_limit' && ' · Near limit'}
                    {item.status === 'over' && ' · Over'}
                  </span>
                </div>

                <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--field)' }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, item.percentage)}%`,
                      background: barColor,
                    }}
                  />
                </div>

                <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--muted)' }}>
                  <span className="tabular-nums">
                    {formatMoney(item.spent, currency, { masked })} of{' '}
                    {formatMoney(item.budget.amount, currency, { masked })}
                  </span>
                  <span>Monthly</span>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Monthly budget history */}
      <section className="ledger-card p-5">
        <h2 className="mb-1">Monthly budget history</h2>
        <p className="text-[12.5px] mb-4" style={{ color: 'var(--muted)' }}>
          Past spending against current monthly limits
        </p>
        <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
          {historyMonths.map((mk) => {
            const mSum = computeMonthlySummary(data.transactions, mk);
            return (
              <div key={mk} className="py-3 flex items-center justify-between text-[14px]">
                <span className="font-medium">{formatMonthLabel(mk)}</span>
                <span className="font-semibold tabular-nums">
                  {formatMoney(mSum.expenses, currency, { masked })} /{' '}
                  {formatMoney(totalBudget, currency, { masked })}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <Modal open={addOpen} onClose={onCloseAdd} title="Add budget">
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Category
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="ledger-field"
            >
              {expenseCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Monthly limit ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="10000"
              className="ledger-field"
            />
          </div>
          {error && (
            <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
              {error}
            </p>
          )}
          <button type="submit" className="ledger-btn-primary w-full">
            Save budget
          </button>
        </form>
      </Modal>
    </div>
  );
}
