import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatDateShort, formatMoney } from '../lib/format';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { Modal } from '../components/ui/Modal';

export function GoalsPage({
  addOpen,
  onOpenAdd,
  onCloseAdd,
}: {
  addOpen: boolean;
  onOpenAdd: () => void;
  onCloseAdd: () => void;
}) {
  const { data, addGoal, addMoneyToGoal, deleteGoal } = useLedger();

  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [targetDate, setTargetDate] = useState('2027-12-31');
  const [error, setError] = useState<string | null>(null);

  const [contribGoalId, setContribGoalId] = useState<string | null>(null);
  const [contribAmount, setContribAmount] = useState('');
  const [contribWalletId, setContribWalletId] = useState(data.wallets[0]?.id ?? '');

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;

  const handleAddGoal = (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(targetAmount);
    if (!name.trim()) {
      setError('Enter a goal name.');
      return;
    }
    if (!Number.isFinite(target) || target <= 0) {
      setError('Enter a target amount greater than zero.');
      return;
    }
    addGoal({
      name: name.trim(),
      icon: 'target',
      color: '#A791FF',
      targetAmount: target,
      currentAmount: 0,
      targetDate: targetDate || undefined,
    });
    setName('');
    setTargetAmount('');
    setError(null);
    onCloseAdd();
  };

  const handleContribute = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(contribAmount);
    if (!contribGoalId || !Number.isFinite(amt) || amt <= 0) return;
    addMoneyToGoal(contribGoalId, amt, contribWalletId || undefined);
    setContribAmount('');
    setContribGoalId(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex justify-end lg:hidden">
        <button type="button" onClick={onOpenAdd} className="ledger-btn-primary">
          <Plus size={16} /> Add goal
        </button>
      </div>

      {data.goals.length === 0 ? (
        <section className="ledger-card p-10 text-center">
          <p className="text-[14px]" style={{ color: 'var(--muted)' }}>
            No savings goals yet. Create your first goal to track progress.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.goals.map((g) => {
            const pct = g.targetAmount > 0 ? Math.min(100, Math.round((g.currentAmount / g.targetAmount) * 100)) : 0;
            return (
              <section key={g.id} className="ledger-card p-5 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <CategoryIcon icon={g.icon} color={g.color} />
                  <button
                    type="button"
                    onClick={() => deleteGoal(g.id)}
                    aria-label={`Delete ${g.name}`}
                    className="w-8 h-8 min-h-0 rounded-lg opacity-60 hover:opacity-100"
                    style={{ color: 'var(--neg)' }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[15px] font-semibold mb-2">
                    <span>{g.name}</span>
                    <span className="tabular-nums text-[13px]" style={{ color: 'var(--muted)' }}>
                      {pct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--field)' }}>
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${pct}%`, background: g.color }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[12.5px] mt-2" style={{ color: 'var(--muted)' }}>
                    <span className="tabular-nums">
                      {formatMoney(g.currentAmount, currency, { masked })} of{' '}
                      {formatMoney(g.targetAmount, currency, { masked })}
                    </span>
                    {g.targetDate && <span>{formatDateShort(g.targetDate)}</span>}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setContribGoalId(g.id)}
                  className="ledger-btn-secondary w-full"
                >
                  <Plus size={15} /> Add money
                </button>
              </section>
            );
          })}
        </div>
      )}

      <Modal open={addOpen} onClose={onCloseAdd} title="Add goal">
        <form onSubmit={handleAddGoal} className="space-y-4">
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Goal name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Home down payment"
              className="ledger-field"
            />
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Target amount ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              value={targetAmount}
              onChange={(e) => setTargetAmount(e.target.value)}
              placeholder="100000"
              className="ledger-field"
            />
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Target date
            </label>
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="ledger-field"
            />
          </div>
          {error && (
            <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
              {error}
            </p>
          )}
          <button type="submit" className="ledger-btn-primary w-full">
            Create goal
          </button>
        </form>
      </Modal>

      <Modal
        open={Boolean(contribGoalId)}
        onClose={() => setContribGoalId(null)}
        title="Add money to goal"
      >
        <form onSubmit={handleContribute} className="space-y-4">
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Amount ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              required
              min="1"
              value={contribAmount}
              onChange={(e) => setContribAmount(e.target.value)}
              placeholder="5000"
              className="ledger-field"
            />
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Deduct from wallet
            </label>
            <select
              value={contribWalletId}
              onChange={(e) => setContribWalletId(e.target.value)}
              className="ledger-field"
            >
              <option value="">Track contribution only</option>
              {data.wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="ledger-btn-primary w-full">
            Add contribution
          </button>
        </form>
      </Modal>
    </div>
  );
}
