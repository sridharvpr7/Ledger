import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatMoney } from '../lib/format';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { Modal } from '../components/ui/Modal';
import type { LoanDirection } from '../types/ledger';

export function LoansPage({
  addOpen,
  onOpenAdd,
  onCloseAdd,
}: {
  addOpen: boolean;
  onOpenAdd: () => void;
  onCloseAdd: () => void;
}) {
  const { data, addLoan, recordLoanRepayment, deleteLoan } = useLedger();

  const [name, setName] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [direction, setDirection] = useState<LoanDirection>('owed_by_me');
  const [totalAmount, setTotalAmount] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [repayLoanId, setRepayLoanId] = useState<string | null>(null);
  const [repayAmount, setRepayAmount] = useState('');

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;

  const totalDebt = data.loans
    .filter((l) => l.direction === 'owed_by_me')
    .reduce((s, l) => s + l.remainingAmount, 0);
  const receivable = data.loans
    .filter((l) => l.direction === 'owed_to_me')
    .reduce((s, l) => s + l.remainingAmount, 0);
  const netOwed = totalDebt - receivable;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(totalAmount);
    if (!name.trim() || !counterparty.trim()) {
      setError('Enter loan name and counterparty.');
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter an amount greater than zero.');
      return;
    }
    addLoan({
      name: name.trim(),
      counterparty: counterparty.trim(),
      direction,
      totalAmount: num,
      remainingAmount: num,
      walletId: data.wallets[0]?.id,
    });
    setName('');
    setCounterparty('');
    setTotalAmount('');
    setError(null);
    onCloseAdd();
  };

  const handleRepay = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(repayAmount);
    if (!repayLoanId || !Number.isFinite(num) || num <= 0) return;
    recordLoanRepayment(repayLoanId, num);
    setRepayAmount('');
    setRepayLoanId(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex justify-end lg:hidden">
        <button type="button" onClick={onOpenAdd} className="ledger-btn-primary">
          <Plus size={16} /> Add debt
        </button>
      </div>

      <section className="ledger-card p-5 grid grid-cols-3 gap-4">
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Total debt
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(totalDebt, currency, { masked })}
          </div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Receivable
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(receivable, currency, { masked })}
          </div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Net owed
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(netOwed, currency, { masked })}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {data.loans.map((loan) => (
          <section key={loan.id} className="ledger-card p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <CategoryIcon
                  icon="coins"
                  color={loan.direction === 'owed_by_me' ? '#A791FF' : '#44D9AA'}
                />
                <div>
                  <div className="text-[15px] font-semibold">{loan.name}</div>
                  <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                    {loan.counterparty} · {loan.direction === 'owed_by_me' ? 'I owe' : 'Owed to me'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => deleteLoan(loan.id)}
                aria-label={`Delete ${loan.name}`}
                className="w-8 h-8 min-h-0 rounded-lg opacity-60 hover:opacity-100"
                style={{ color: 'var(--neg)' }}
              >
                <Trash2 size={14} />
              </button>
            </div>

            <div className="text-[26px] font-bold tabular-nums">
              {formatMoney(loan.remainingAmount, currency, { masked })}
            </div>

            <button
              type="button"
              disabled={loan.remainingAmount <= 0}
              onClick={() => setRepayLoanId(loan.id)}
              className="ledger-btn-secondary w-full"
            >
              {loan.remainingAmount <= 0 ? 'Settled' : 'Record repayment'}
            </button>
          </section>
        ))}
      </div>

      <Modal open={addOpen} onClose={onCloseAdd} title="Add loan or debt">
        <form onSubmit={handleAdd} className="space-y-4">
          <div
            className="grid grid-cols-2 p-1 rounded-xl gap-1"
            style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
          >
            <button
              type="button"
              onClick={() => setDirection('owed_by_me')}
              className="rounded-lg min-h-[38px] text-[13px]"
              style={{
                background: direction === 'owed_by_me' ? 'var(--accent-solid)' : 'transparent',
                color: direction === 'owed_by_me' ? '#FFFFFF' : 'var(--muted)',
              }}
            >
              I owe
            </button>
            <button
              type="button"
              onClick={() => setDirection('owed_to_me')}
              className="rounded-lg min-h-[38px] text-[13px]"
              style={{
                background: direction === 'owed_to_me' ? 'var(--accent-solid)' : 'transparent',
                color: direction === 'owed_to_me' ? '#FFFFFF' : 'var(--muted)',
              }}
            >
              Owed to me
            </button>
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Loan title
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Home renovation loan"
              className="ledger-field"
            />
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Counterparty / Lender
            </label>
            <input
              type="text"
              value={counterparty}
              onChange={(e) => setCounterparty(e.target.value)}
              placeholder="e.g. HDFC Bank"
              className="ledger-field"
            />
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Amount ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              value={totalAmount}
              onChange={(e) => setTotalAmount(e.target.value)}
              className="ledger-field"
            />
          </div>
          {error && (
            <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
              {error}
            </p>
          )}
          <button type="submit" className="ledger-btn-primary w-full">
            Save loan
          </button>
        </form>
      </Modal>

      <Modal
        open={Boolean(repayLoanId)}
        onClose={() => setRepayLoanId(null)}
        title="Record repayment"
      >
        <form onSubmit={handleRepay} className="space-y-4">
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Repayment amount ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              required
              min="1"
              value={repayAmount}
              onChange={(e) => setRepayAmount(e.target.value)}
              className="ledger-field"
            />
          </div>
          <button type="submit" className="ledger-btn-primary w-full">
            Confirm repayment
          </button>
        </form>
      </Modal>
    </div>
  );
}
