import { useState } from 'react';
import { ArrowLeftRight, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatMoney } from '../lib/format';
import { computeTotalBalance } from '../lib/finance';
import { validateWalletInput, walletHasTransactions } from '../lib/walletValidation';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { Modal } from '../components/ui/Modal';
import { EditWalletModal } from '../components/modals/EditWalletModal';
import type { Wallet, WalletType } from '../types/ledger';

export function WalletsPage({
  addWalletOpen,
  onCloseAddWallet,
  onOpenAddWallet,
}: {
  addWalletOpen: boolean;
  onCloseAddWallet: () => void;
  onOpenAddWallet: () => void;
}) {
  const { data, addWallet, updateWallet, deleteWallet, transferBetweenWallets, setRoute } =
    useLedger();
  const [transferOpen, setTransferOpen] = useState(false);
  const [editingWallet, setEditingWallet] = useState<Wallet | null>(null);

  // Add wallet state
  const [name, setName] = useState('');
  const [type, setType] = useState<WalletType>('bank');
  const [balance, setBalance] = useState('');
  const [walletError, setWalletError] = useState<string | null>(null);

  // Transfer state
  const [fromId, setFromId] = useState(data.wallets[0]?.id ?? '');
  const [toId, setToId] = useState(data.wallets[1]?.id ?? data.wallets[0]?.id ?? '');
  const [txAmount, setTxAmount] = useState('');
  const [txNote, setTxNote] = useState('');
  const [txError, setTxError] = useState<string | null>(null);

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;
  const total = computeTotalBalance(data.wallets);

  const handleAddWallet = (e: React.FormEvent) => {
    e.preventDefault();
    const colorMap: Record<WalletType, string> = {
      bank: '#A791FF',
      cash: '#44D9AA',
      credit_card: '#F4A261',
      savings: '#5B9BFF',
      other: '#EC4899',
    };
    const iconMap: Record<WalletType, string> = {
      bank: 'landmark',
      cash: 'banknote',
      credit_card: 'credit-card',
      savings: 'shield',
      other: 'wallet',
    };
    const validation = validateWalletInput({
      name,
      type,
      icon: iconMap[type],
      color: colorMap[type],
      balanceInput: balance,
      allowBalanceEdit: true,
      existingWallets: data.wallets,
    });
    if (!validation.ok) {
      setWalletError(validation.error);
      return;
    }
    addWallet({
      name: validation.normalizedName,
      type: validation.type,
      currency,
      balance: validation.balance ?? 0,
      color: validation.color,
      icon: validation.icon,
    });
    setName('');
    setBalance('');
    setWalletError(null);
    onCloseAddWallet();
  };

  const handleTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    setTxError(null);
    const amt = Number(txAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setTxError('Enter an amount greater than zero.');
      return;
    }
    const res = transferBetweenWallets({
      fromWalletId: fromId,
      toWalletId: toId,
      amount: amt,
      description: txNote.trim() || 'Wallet transfer',
    });
    if (res.error) {
      setTxError(res.error);
      return;
    }
    setTxAmount('');
    setTxNote('');
    setTransferOpen(false);
  };

  return (
    <div className="space-y-5">
      {/* Total balance */}
      <section className="ledger-card p-5 flex items-center justify-between gap-4">
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Total balance
          </div>
          <div className="text-[28px] font-bold tabular-nums mt-0.5">
            {formatMoney(total, currency, { masked })}
          </div>
        </div>
        <button type="button" onClick={onOpenAddWallet} className="lg:hidden ledger-btn-primary">
          <Plus size={16} /> Add wallet
        </button>
      </section>

      {/* Wallet cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {data.wallets.map((w) => (
          <section
            key={w.id}
            className="ledger-card p-5 relative overflow-hidden flex flex-col justify-between min-h-[145px]"
            style={{
              background: `linear-gradient(135deg, ${w.color}18 0%, var(--panel) 65%)`,
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <CategoryIcon icon={w.icon} color={w.color} />
                <div>
                  <div className="text-[15px] font-semibold">{w.name}</div>
                  <div className="text-[12px] capitalize" style={{ color: 'var(--muted)' }}>
                    {w.type.replace('_', ' ')} · {w.currency}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingWallet(w)}
                  aria-label={`Edit ${w.name}`}
                  className="w-8 h-8 min-h-0 rounded-lg opacity-70 hover:opacity-100 hover:bg-white/5"
                  style={{ color: 'var(--muted)' }}
                >
                  <Pencil size={14} />
                </button>
                {data.wallets.length > 1 && (
                  <button
                    type="button"
                    onClick={() => deleteWallet(w.id)}
                    aria-label={`Delete ${w.name}`}
                    className="w-8 h-8 min-h-0 rounded-lg opacity-60 hover:opacity-100 hover:bg-white/5"
                    style={{ color: 'var(--neg)' }}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
            <div className="text-[24px] font-bold tabular-nums mt-4">
              {formatMoney(w.balance, currency, { masked })}
            </div>
          </section>
        ))}
      </div>

      {/* Transfer CTA */}
      <button
        type="button"
        onClick={() => setTransferOpen(true)}
        className="ledger-card w-full py-3.5 text-[14px] font-medium hover:border-[var(--accent)]"
      >
        <ArrowLeftRight size={17} />
        <span>Transfer between wallets</span>
      </button>

      {/* Management quick links */}
      <section className="ledger-card p-5">
        <h2 className="mb-3">Management</h2>
        <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
          {(
            [
              { label: 'Budgets', route: 'budgets' },
              { label: 'Goals', route: 'goals' },
              { label: 'Loans & debts', route: 'loans' },
              { label: 'Categories', route: 'categories' },
            ] as const
          ).map((item) => (
            <button
              key={item.route}
              type="button"
              onClick={() => setRoute(item.route)}
              className="w-full justify-between py-3.5 px-1 text-[14px]"
              style={{ color: 'var(--text)' }}
            >
              <span>{item.label}</span>
              <ChevronRight size={16} style={{ color: 'var(--muted)' }} />
            </button>
          ))}
        </div>
      </section>

      {/* Edit Wallet Modal */}
      <EditWalletModal
        wallet={editingWallet}
        existingWallets={data.wallets}
        hasTransactions={
          editingWallet ? walletHasTransactions(editingWallet.id, data.transactions) : false
        }
        masked={masked}
        onClose={() => setEditingWallet(null)}
        onSave={updateWallet}
      />

      {/* Add Wallet Modal */}
      <Modal open={addWalletOpen} onClose={onCloseAddWallet} title="Add wallet">
        <form onSubmit={handleAddWallet} className="space-y-4">
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Wallet name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. ICICI Savings"
              className="ledger-field"
            />
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Account type
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as WalletType)}
              className="ledger-field"
            >
              <option value="bank">Bank account</option>
              <option value="cash">Cash</option>
              <option value="credit_card">Credit card</option>
              <option value="savings">Savings</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Current balance ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              value={balance}
              onChange={(e) => setBalance(e.target.value)}
              placeholder="0"
              className="ledger-field"
            />
          </div>
          {walletError && (
            <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
              {walletError}
            </p>
          )}
          <button type="submit" className="ledger-btn-primary w-full">
            Save wallet
          </button>
        </form>
      </Modal>

      {/* Transfer Modal */}
      <Modal open={transferOpen} onClose={() => setTransferOpen(false)} title="Transfer between wallets">
        <form onSubmit={handleTransfer} className="space-y-4">
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              From wallet
            </label>
            <select
              value={fromId}
              onChange={(e) => setFromId(e.target.value)}
              className="ledger-field"
            >
              {data.wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({formatMoney(w.balance, currency, { masked })})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              To wallet
            </label>
            <select
              value={toId}
              onChange={(e) => setToId(e.target.value)}
              className="ledger-field"
            >
              {data.wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({formatMoney(w.balance, currency, { masked })})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Amount ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              value={txAmount}
              onChange={(e) => setTxAmount(e.target.value)}
              placeholder="0"
              className="ledger-field"
            />
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Note (optional)
            </label>
            <input
              type="text"
              value={txNote}
              onChange={(e) => setTxNote(e.target.value)}
              placeholder="e.g. Card bill settlement"
              className="ledger-field"
            />
          </div>
          {txError && (
            <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
              {txError}
            </p>
          )}
          <button type="submit" className="ledger-btn-primary w-full">
            Complete transfer
          </button>
        </form>
      </Modal>
    </div>
  );
}
