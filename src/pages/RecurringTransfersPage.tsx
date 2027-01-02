import { useMemo, useState } from 'react';
import { CalculatorInput } from '../components/ui/CalculatorInput';
import { ArrowLeftRight, CalendarClock, CircleCheck, Clock3, Pause, Pencil, Play, Plus, XCircle } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatDateShort, formatMoney, formatTimeShort } from '../lib/format';
import { Modal } from '../components/ui/Modal';
import type { RecurringTransferCadence, RecurringWalletTransfer } from '../types/ledger';

function toDateTimeLocal(value?: string): string {
  const date = value ? new Date(value) : new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const CADENCES: Array<{ value: RecurringTransferCadence; label: string }> = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
];

export function RecurringTransfersPage() {
  const {
    data,
    createRecurringWalletTransfer,
    updateRecurringWalletTransfer,
    setRecurringWalletTransferStatus,
    processDueRecurringWalletTransfers,
  } = useLedger();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringWalletTransfer | null>(null);
  const [fromWalletId, setFromWalletId] = useState(data.wallets[0]?.id ?? '');
  const [toWalletId, setToWalletId] = useState(data.wallets[1]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('Recurring wallet transfer');
  const [cadence, setCadence] = useState<RecurringTransferCadence>('monthly');
  const [startAt, setStartAt] = useState(() => toDateTimeLocal());
  const [endAt, setEndAt] = useState('');
  const [allowNegative, setAllowNegative] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;
  const wallets = data.wallets.filter(wallet => wallet.currency === currency);
  const schedules = useMemo(
    () => [...(data.recurringWalletTransfers ?? [])].sort((a, b) =>
      (a.nextRunAt ?? a.startAt).localeCompare(b.nextRunAt ?? b.startAt)),
    [data.recurringWalletTransfers],
  );
  const occurrences = data.recurringWalletTransferOccurrences ?? [];
  const dueCount = schedules.filter(schedule =>
    schedule.status === 'active' && schedule.nextRunAt && new Date(schedule.nextRunAt).getTime() <= Date.now(),
  ).length;

  const resetForm = () => {
    setEditing(null);
    setFromWalletId(wallets[0]?.id ?? '');
    setToWalletId(wallets[1]?.id ?? '');
    setAmount('');
    setDescription('Recurring wallet transfer');
    setCadence('monthly');
    setStartAt(toDateTimeLocal());
    setEndAt('');
    setAllowNegative(false);
    setError(null);
  };

  const openCreate = () => {
    resetForm();
    setModalOpen(true);
  };

  const openEdit = (schedule: RecurringWalletTransfer) => {
    setEditing(schedule);
    setFromWalletId(schedule.fromWalletId);
    setToWalletId(schedule.toWalletId);
    setAmount(String(schedule.amount));
    setDescription(schedule.description);
    setCadence(schedule.cadence);
    setStartAt(toDateTimeLocal(schedule.startAt));
    setEndAt(schedule.endAt ? toDateTimeLocal(schedule.endAt) : '');
    setAllowNegative(schedule.allowNegative);
    setError(null);
    setModalOpen(true);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const amountValue = Number(amount);
    const source = wallets.find(wallet => wallet.id === fromWalletId);
    const destination = wallets.find(wallet => wallet.id === toWalletId);
    if (!source || !destination || source.id === destination.id) {
      setError('Choose two different wallets.'); return;
    }
    if (source.currency !== destination.currency) {
      setError('Source and destination wallets must use the same currency.'); return;
    }
    if (!Number.isFinite(amountValue) || amountValue <= 0 || Number(amountValue.toFixed(2)) !== amountValue) {
      setError('Enter a valid amount with at most two decimal places.'); return;
    }
    const startDate = new Date(startAt);
    const endDate = endAt ? new Date(endAt) : null;
    if (!startAt || Number.isNaN(startDate.getTime()) || (endDate && Number.isNaN(endDate.getTime()))) {
      setError('Choose a valid start date and time.'); return;
    }
    const startIso = startDate.toISOString();
    const endIso = endDate?.toISOString();
    if (endDate && endDate < startDate) {
      setError('End date must be after the start date.'); return;
    }
    const saved = editing
      ? updateRecurringWalletTransfer({
          ...editing,
          fromWalletId, toWalletId, amount: amountValue, currency,
          description: description.trim() || 'Recurring wallet transfer',
          cadence, startAt: startIso,
          nextRunAt: editing.startAt === startIso ? editing.nextRunAt : startIso,
          endAt: endIso, allowNegative,
        })
      : createRecurringWalletTransfer({
          fromWalletId, toWalletId, amount: amountValue, currency,
          description: description.trim() || 'Recurring wallet transfer',
          cadence, startAt: startIso, endAt: endIso, allowNegative,
        });
    if (saved) setModalOpen(false);
  };

  const walletName = (id: string) => data.wallets.find(wallet => wallet.id === id)?.name ?? 'Wallet removed';

  return (
    <div className="space-y-5">
      <section className="ledger-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
            <ArrowLeftRight size={20} />
          </div>
          <div>
            <h2 className="text-[16px] font-semibold">Recurring wallet transfers</h2>
            <p className="text-[12px] mt-1" style={{ color: 'var(--muted)' }}>
              Automatically move money between two of your wallets on a schedule.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {dueCount > 0 && (
            <button type="button" onClick={() => void processDueRecurringWalletTransfers()} className="ledger-btn-secondary">
              <Play size={15} /> Run due ({dueCount})
            </button>
          )}
          <button type="button" onClick={openCreate} disabled={wallets.length < 2} className="ledger-btn-primary disabled:opacity-50">
            <Plus size={16} /> New schedule
          </button>
        </div>
      </section>

      {wallets.length < 2 && (
        <div className="ledger-card p-4 text-[13px]" style={{ color: 'var(--muted)' }}>
          Add at least two wallets in the same currency to create a recurring transfer.
        </div>
      )}

      <section className="ledger-card p-4 md:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[15px] font-semibold">Schedules</h3>
          <span className="text-[12px]" style={{ color: 'var(--muted)' }}>{schedules.length} total</span>
        </div>
        {schedules.length === 0 ? (
          <div className="py-10 text-center text-[13px]" style={{ color: 'var(--muted)' }}>
            No recurring transfers yet. Create a schedule to automate wallet-to-wallet transfers.
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {schedules.map(schedule => (
              <div key={schedule.id} className="py-4 flex flex-col md:flex-row md:items-center gap-3">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'var(--field)', color: 'var(--accent)' }}>
                    <CalendarClock size={17} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold truncate">{schedule.description}</div>
                    <div className="text-[12px] mt-0.5" style={{ color: 'var(--muted)' }}>
                      {walletName(schedule.fromWalletId)} → {walletName(schedule.toWalletId)} · {schedule.cadence}
                    </div>
                    <div className="text-[11px] mt-1" style={{ color: 'var(--muted)' }}>
                      {schedule.status === 'active' && schedule.nextRunAt
                        ? `Next: ${formatDateShort(schedule.nextRunAt)} · ${formatTimeShort(schedule.nextRunAt)}`
                        : schedule.status === 'completed' ? 'Completed' : schedule.status === 'cancelled' ? 'Cancelled' : 'Paused'}
                      {schedule.endAt ? ` · Ends ${formatDateShort(schedule.endAt)}` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between md:justify-end gap-3">
                  <div className="text-[14px] font-semibold tabular-nums">{formatMoney(schedule.amount, schedule.currency, { masked })}</div>
                  <span className="text-[11px] capitalize px-2 py-1 rounded-lg" style={{ color: schedule.status === 'active' ? 'var(--pos)' : 'var(--muted)', background: 'var(--field)' }}>{schedule.status}</span>
                  {schedule.status !== 'cancelled' && schedule.status !== 'completed' && (
                    <>
                      <button type="button" onClick={() => openEdit(schedule)} aria-label={`Edit ${schedule.description}`} className="w-8 h-8 min-h-0 rounded-lg" style={{ color: 'var(--muted)' }}><Pencil size={14} /></button>
                      <button
                        type="button"
                        onClick={() => setRecurringWalletTransferStatus(schedule.id, schedule.status === 'paused' ? 'active' : 'paused')}
                        aria-label={schedule.status === 'paused' ? `Resume ${schedule.description}` : `Pause ${schedule.description}`}
                        className="w-8 h-8 min-h-0 rounded-lg"
                        style={{ color: 'var(--accent)' }}
                      >
                        {schedule.status === 'paused' ? <Play size={14} /> : <Pause size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Cancel recurring transfer "${schedule.description}"? Past transfer history will be kept.`)) {
                            setRecurringWalletTransferStatus(schedule.id, 'cancelled');
                          }
                        }}
                        aria-label={`Cancel ${schedule.description}`}
                        className="w-8 h-8 min-h-0 rounded-lg"
                        style={{ color: 'var(--neg)' }}
                      ><XCircle size={14} /></button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="ledger-card p-4 md:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[15px] font-semibold">Execution history</h3>
          <span className="text-[12px]" style={{ color: 'var(--muted)' }}>{occurrences.length} occurrence(s)</span>
        </div>
        {occurrences.length === 0 ? (
          <div className="py-8 text-center text-[13px]" style={{ color: 'var(--muted)' }}>No recurring transfer executions yet.</div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {occurrences.slice(0, 50).map(occurrence => (
              <div key={occurrence.id} className="py-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium">{walletName(occurrence.scheduleId ? schedules.find(s => s.id === occurrence.scheduleId)?.fromWalletId ?? '' : '')} → {walletName(occurrence.scheduleId ? schedules.find(s => s.id === occurrence.scheduleId)?.toWalletId ?? '' : '')}</div>
                  <div className="text-[11px] mt-1" style={{ color: 'var(--muted)' }}>{formatDateShort(occurrence.scheduledFor)} · {formatTimeShort(occurrence.scheduledFor)}</div>
                  {occurrence.errorMessage && <div className="text-[11px] mt-1" style={{ color: 'var(--neg)' }}>{occurrence.errorMessage}</div>}
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[13px] font-semibold tabular-nums">{formatMoney(occurrence.amount, occurrence.currency, { masked })}</div>
                  <div className="text-[11px] flex items-center justify-end gap-1 mt-1" style={{ color: occurrence.status === 'executed' ? 'var(--pos)' : 'var(--neg)' }}>
                    {occurrence.status === 'executed' ? <CircleCheck size={12} /> : <Clock3 size={12} />}
                    {occurrence.status}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit recurring transfer' : 'New recurring transfer'} maxWidth={520}>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>From wallet</label>
              <select required value={fromWalletId} onChange={event => setFromWalletId(event.target.value)} className="ledger-field">
                <option value="">Select source wallet</option>
                {wallets.map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>To wallet</label>
              <select required value={toWalletId} onChange={event => setToWalletId(event.target.value)} className="ledger-field">
                <option value="">Select destination wallet</option>
                {wallets.filter(wallet => wallet.id !== fromWalletId).map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>Amount ({currency})</label>
            <CalculatorInput min="0.01" step="0.01" required value={amount} onChange={setAmount} className="ledger-field" />
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>Description</label>
            <input type="text" maxLength={120} value={description} onChange={event => setDescription(event.target.value)} className="ledger-field" />
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>Repeat</label>
            <select value={cadence} onChange={event => setCadence(event.target.value as RecurringTransferCadence)} className="ledger-field">
              {CADENCES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>Start date and time</label>
              <input type="datetime-local" required value={startAt} onChange={event => setStartAt(event.target.value)} className="ledger-field" />
            </div>
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>End date (optional)</label>
              <input type="datetime-local" value={endAt} onChange={event => setEndAt(event.target.value)} className="ledger-field" />
            </div>
          </div>
          <label className="flex items-start gap-2 text-[12px] rounded-xl p-3" style={{ background: 'var(--field)', color: 'var(--muted)' }}>
            <input type="checkbox" checked={allowNegative} onChange={event => setAllowNegative(event.target.checked)} className="mt-0.5" />
            Allow this scheduled transfer to make the source wallet negative. Use only when you intend to permit an overdraft.
          </label>
          {error && <div role="alert" className="text-[12px]" style={{ color: 'var(--neg)' }}>{error}</div>}
          <div className="flex gap-3">
            <button type="button" onClick={() => setModalOpen(false)} className="ledger-btn-secondary flex-1">Cancel</button>
            <button type="submit" className="ledger-btn-primary flex-1">{editing ? 'Save changes' : 'Create schedule'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
