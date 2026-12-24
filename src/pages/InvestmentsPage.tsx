import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatDateShort, formatMoney } from '../lib/format';
import { computeInvestmentSummary } from '../lib/finance';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { DonutChart, SingleSeriesAreaChart } from '../components/ui/Charts';
import { Modal } from '../components/ui/Modal';
import type { InvestmentAssetType } from '../types/ledger';

const TYPE_COLORS: Record<InvestmentAssetType, string> = {
  mutual_fund: '#A791FF',
  stock: '#44D9AA',
  gold: '#F4A261',
  fixed_deposit: '#5B9BFF',
  crypto: '#EC4899',
  other: '#9CA3B9',
};

export function InvestmentsPage({
  addOpen,
  onOpenAdd,
  onCloseAdd,
}: {
  addOpen: boolean;
  onOpenAdd: () => void;
  onCloseAdd: () => void;
}) {
  const { data, addInvestment, updateInvestmentValue, deleteInvestment } = useLedger();

  const [name, setName] = useState('');
  const [assetType, setAssetType] = useState<InvestmentAssetType>('mutual_fund');
  const [investedAmount, setInvestedAmount] = useState('');
  const [currentValue, setCurrentValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [newVal, setNewVal] = useState('');

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;
  const summary = computeInvestmentSummary(data.investments);

  const historyPoints = [
    { label: 'Jul', value: Math.round(summary.invested * 0.99) },
    { label: 'Aug', value: Math.round(summary.invested * 1.01) },
    { label: 'Sept', value: Math.round(summary.invested * 1.03) },
    { label: 'Oct', value: Math.round(summary.invested * 1.04) },
    { label: 'Nov', value: Math.round(summary.invested * 1.06) },
    { label: 'Dec', value: summary.currentValue },
  ];

  const slices = data.investments.map((inv) => ({
    label: inv.name,
    value: inv.currentValue,
    percentage:
      summary.currentValue > 0 ? Math.round((inv.currentValue / summary.currentValue) * 100) : 0,
    color: TYPE_COLORS[inv.assetType],
  }));

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const inv = Number(investedAmount);
    const cur = Number(currentValue || investedAmount);
    if (!name.trim()) {
      setError('Enter a holding name.');
      return;
    }
    if (!Number.isFinite(inv) || inv <= 0 || !Number.isFinite(cur) || cur < 0) {
      setError('Enter valid investment amounts.');
      return;
    }
    addInvestment({
      name: name.trim(),
      assetType,
      investedAmount: inv,
      currentValue: cur,
      purchasedAt: '2026-12-23',
    });
    setName('');
    setInvestedAmount('');
    setCurrentValue('');
    setError(null);
    onCloseAdd();
  };

  const handleUpdateVal = (e: React.FormEvent) => {
    e.preventDefault();
    const v = Number(newVal);
    if (!editingId || !Number.isFinite(v) || v < 0) return;
    updateInvestmentValue(editingId, v);
    setEditingId(null);
    setNewVal('');
  };

  return (
    <div className="space-y-5">
      <div className="flex justify-end lg:hidden">
        <button type="button" onClick={onOpenAdd} className="ledger-btn-primary">
          <Plus size={16} /> Add investment
        </button>
      </div>

      <section className="ledger-card p-5 grid grid-cols-3 gap-4">
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Current value
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(summary.currentValue, currency, { masked })}
          </div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Invested
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(summary.invested, currency, { masked })}
          </div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Profit / loss
          </div>
          <div
            className="text-[22px] font-bold tabular-nums mt-0.5"
            style={{ color: summary.profitLoss >= 0 ? 'var(--pos)' : 'var(--neg)' }}
          >
            {formatMoney(summary.profitLoss, currency, { masked, signed: true })}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 ledger-card p-5 md:p-6">
          <div className="flex items-center justify-between mb-1">
            <h2>Portfolio value</h2>
            <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
              6 months
            </span>
          </div>
          <div className="text-[24px] font-bold tabular-nums mb-3">
            {formatMoney(summary.currentValue, currency, { masked })}
          </div>
          <SingleSeriesAreaChart points={historyPoints} color="#A791FF" />
          <p className="text-[12px] mt-2" style={{ color: 'var(--muted)' }}>
            Manual valuations, not verified live market prices. Click any holding to update its current value.
          </p>
        </section>

        <section className="lg:col-span-5 ledger-card p-5 md:p-6">
          <h2 className="mb-4">Asset allocation</h2>
          <DonutChart
            slices={slices}
            centerValue={formatMoney(summary.currentValue, currency, { masked })}
            emptyText="No holdings yet."
          />
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 ledger-card p-5">
          <h2 className="mb-4">Holdings</h2>
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {data.investments.map((inv) => {
              const pl = inv.currentValue - inv.investedAmount;
              const color = TYPE_COLORS[inv.assetType];
              return (
                <div key={inv.id} className="py-3 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(inv.id);
                      setNewVal(String(inv.currentValue));
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 justify-start text-left min-h-0"
                    style={{ color: 'var(--text)' }}
                  >
                    <CategoryIcon icon="trending-up" color={color} />
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium truncate">{inv.name}</div>
                      <div className="text-[12px] capitalize" style={{ color: 'var(--muted)' }}>
                        {inv.assetType.replace('_', ' ')} · Manual
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <div className="text-[14px] font-semibold tabular-nums">
                        {formatMoney(inv.currentValue, currency, { masked })}
                      </div>
                      <div
                        className="text-[12px] tabular-nums"
                        style={{ color: pl >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                      >
                        {formatMoney(pl, currency, { masked, signed: true })}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteInvestment(inv.id)}
                      aria-label={`Delete ${inv.name}`}
                      className="w-8 h-8 min-h-0 rounded-lg opacity-60 hover:opacity-100"
                      style={{ color: 'var(--neg)' }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 ledger-card p-5">
          <h2 className="mb-4">Investment history</h2>
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {data.investments.map((inv) => (
              <div key={inv.id} className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[14px] font-medium">{inv.name}</div>
                  <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                    {formatDateShort(inv.purchasedAt)} · Invested
                  </div>
                </div>
                <span className="text-[14px] font-semibold tabular-nums">
                  {formatMoney(inv.investedAmount, currency, { masked })}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <Modal open={addOpen} onClose={onCloseAdd} title="Add investment">
        <form onSubmit={handleAdd} className="space-y-4">
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Holding name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Parag Parikh Flexi Cap"
              className="ledger-field"
            />
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Asset type
            </label>
            <select
              value={assetType}
              onChange={(e) => setAssetType(e.target.value as InvestmentAssetType)}
              className="ledger-field"
            >
              <option value="mutual_fund">Mutual fund</option>
              <option value="stock">Stock</option>
              <option value="gold">Gold</option>
              <option value="fixed_deposit">Fixed deposit</option>
              <option value="crypto">Crypto</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Invested ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                value={investedAmount}
                onChange={(e) => setInvestedAmount(e.target.value)}
                className="ledger-field"
              />
            </div>
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Current value ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                value={currentValue}
                onChange={(e) => setCurrentValue(e.target.value)}
                className="ledger-field"
              />
            </div>
          </div>
          {error && (
            <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
              {error}
            </p>
          )}
          <button type="submit" className="ledger-btn-primary w-full">
            Save holding
          </button>
        </form>
      </Modal>

      <Modal open={Boolean(editingId)} onClose={() => setEditingId(null)} title="Update valuation">
        <form onSubmit={handleUpdateVal} className="space-y-4">
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Current value ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              required
              min="0"
              value={newVal}
              onChange={(e) => setNewVal(e.target.value)}
              className="ledger-field"
            />
          </div>
          <button type="submit" className="ledger-btn-primary w-full">
            Update value
          </button>
        </form>
      </Modal>
    </div>
  );
}
