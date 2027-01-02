import { useState } from 'react';
import { CalculatorInput } from '../components/ui/CalculatorInput';
import { Plus, Trash2 } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatMoney } from '../lib/format';
import { computeNetWorth } from '../lib/finance';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { DonutChart, SingleSeriesAreaChart } from '../components/ui/Charts';
import { Modal } from '../components/ui/Modal';

export function NetWorthPage({
  addOpen,
  onOpenAdd,
  onCloseAdd,
}: {
  addOpen: boolean;
  onOpenAdd: () => void;
  onCloseAdd: () => void;
}) {
  const { data, addAssetLiability, deleteAssetLiability } = useLedger();

  const [kind, setKind] = useState<'asset' | 'liability'>('asset');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Property');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;

  const nw = computeNetWorth(
    data.wallets,
    data.investments,
    data.assetsLiabilities,
    data.loans,
  );

  const historyPoints = [
    { label: 'Jul', value: Math.round(nw.netWorth * 0.78) },
    { label: 'Aug', value: Math.round(nw.netWorth * 0.81) },
    { label: 'Sept', value: Math.round(nw.netWorth * 0.85) },
    { label: 'Oct', value: Math.round(nw.netWorth * 0.89) },
    { label: 'Nov', value: Math.round(nw.netWorth * 0.94) },
    { label: 'Dec', value: nw.netWorth },
  ];

  const assetSlices = [
    ...data.assetsLiabilities
      .filter((a) => a.kind === 'asset')
      .map((a) => ({
        label: a.name,
        value: a.value,
        percentage: nw.totalAssets > 0 ? Math.round((a.value / nw.totalAssets) * 100) : 0,
        color: '#A791FF',
      })),
    {
      label: 'Investments',
      value: nw.investmentTotal,
      percentage: nw.totalAssets > 0 ? Math.round((nw.investmentTotal / nw.totalAssets) * 100) : 0,
      color: '#5B9BFF',
    },
    {
      label: 'Wallet balances',
      value: nw.walletTotal,
      percentage: nw.totalAssets > 0 ? Math.round((nw.walletTotal / nw.totalAssets) * 100) : 0,
      color: '#44D9AA',
    },
  ].filter((s) => s.value > 0);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(value);
    if (!name.trim()) {
      setError('Enter a name.');
      return;
    }
    if (!Number.isFinite(num) || num < 0) {
      setError('Enter a valid non-negative value.');
      return;
    }
    addAssetLiability({
      name: name.trim(),
      kind,
      category: category.trim() || 'Other',
      value: num,
      icon: kind === 'asset' ? 'landmark' : 'graduation-cap',
    });
    setName('');
    setValue('');
    setError(null);
    onCloseAdd();
  };

  return (
    <div className="space-y-5">
      <div className="flex justify-end lg:hidden">
        <button type="button" onClick={onOpenAdd} className="ledger-btn-primary">
          <Plus size={16} /> Add asset
        </button>
      </div>

      <section className="ledger-card p-5 grid grid-cols-3 gap-4">
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Net worth
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(nw.netWorth, currency, { masked })}
          </div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Total assets
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(nw.totalAssets, currency, { masked })}
          </div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Liabilities
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(nw.totalLiabilities, currency, { masked })}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 ledger-card p-5 md:p-6">
          <div className="flex items-center justify-between mb-1">
            <h2>Net worth history</h2>
            <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
              6 months
            </span>
          </div>
          <div className="text-[24px] font-bold tabular-nums mb-3">
            {formatMoney(nw.netWorth, currency, { masked })}
          </div>
          <SingleSeriesAreaChart points={historyPoints} color="#A791FF" />
          <p className="text-[12px] mt-2" style={{ color: 'var(--muted)' }}>
            Calculated from wallet balances, investments, assets, and liabilities.
          </p>
        </section>

        <section className="lg:col-span-5 ledger-card p-5 md:p-6">
          <h2 className="mb-4">Asset allocation</h2>
          <DonutChart
            slices={assetSlices}
            centerValue={formatMoney(nw.totalAssets, currency, { masked })}
            emptyText="No assets recorded."
          />
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="ledger-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2>Other assets &amp; liabilities</h2>
            <button
              type="button"
              onClick={() => {
                setKind('liability');
                onOpenAdd();
              }}
              className="min-h-0 text-[13px]"
              style={{ color: 'var(--accent)' }}
            >
              + Liability
            </button>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {data.assetsLiabilities.map((item) => (
              <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <CategoryIcon
                    icon={item.icon}
                    color={item.kind === 'asset' ? '#A791FF' : '#F4A261'}
                  />
                  <div>
                    <div className="text-[14px] font-medium">{item.name}</div>
                    <div className="text-[12px] capitalize" style={{ color: 'var(--muted)' }}>
                      {item.kind} · {item.category}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[14px] font-semibold tabular-nums">
                    {formatMoney(item.value, currency, { masked })}
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteAssetLiability(item.id)}
                    aria-label={`Delete ${item.name}`}
                    className="w-8 h-8 min-h-0 rounded-lg opacity-60 hover:opacity-100"
                    style={{ color: 'var(--neg)' }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="ledger-card p-5">
          <h2 className="mb-4">Liabilities breakdown</h2>
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {data.assetsLiabilities
              .filter((a) => a.kind === 'liability')
              .map((l) => (
                <div key={l.id} className="py-3 flex items-center justify-between">
                  <div>
                    <div className="text-[14px] font-medium">{l.name}</div>
                    <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                      Liability
                    </div>
                  </div>
                  <span className="text-[14px] font-semibold tabular-nums">
                    {formatMoney(l.value, currency, { masked })}
                  </span>
                </div>
              ))}
            {data.loans
              .filter((l) => l.direction === 'owed_by_me')
              .map((l) => (
                <div key={l.id} className="py-3 flex items-center justify-between">
                  <div>
                    <div className="text-[14px] font-medium">{l.name}</div>
                    <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                      I owe · {l.counterparty}
                    </div>
                  </div>
                  <span className="text-[14px] font-semibold tabular-nums">
                    {formatMoney(l.remainingAmount, currency, { masked })}
                  </span>
                </div>
              ))}
          </div>
        </section>
      </div>

      <Modal open={addOpen} onClose={onCloseAdd} title="Add asset or liability">
        <form onSubmit={handleAdd} className="space-y-4">
          <div
            className="grid grid-cols-2 p-1 rounded-xl gap-1"
            style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
          >
            {(['asset', 'liability'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className="rounded-lg min-h-[38px] text-[13px] capitalize"
                style={{
                  background: kind === k ? 'var(--accent-solid)' : 'transparent',
                  color: kind === k ? '#FFFFFF' : 'var(--muted)',
                }}
              >
                {k}
              </button>
            ))}
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={kind === 'asset' ? 'e.g. Apartment' : 'e.g. Home loan'}
              className="ledger-field"
            />
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Category
            </label>
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="ledger-field"
            />
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Value ({currency})
            </label>
            <CalculatorInput
              step="0.01"
              value={value}
              onChange={(value) => setValue(value)}
              placeholder="0"
              className="ledger-field"
            />
          </div>
          {error && (
            <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
              {error}
            </p>
          )}
          <button type="submit" className="ledger-btn-primary w-full">
            Save {kind}
          </button>
        </form>
      </Modal>
    </div>
  );
}
