import { useState } from 'react';
import { Calendar as CalendarIcon, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatDateShort, formatDayMonth, formatMoney } from '../lib/format';
import { computeSubscriptionCosts } from '../lib/finance';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { IconColorPicker, IconColorPreview } from '../components/ui/IconColorPicker';
import { Modal } from '../components/ui/Modal';
import type { BillingCycle, Subscription } from '../types/ledger';
import { evaluateNegativeBalanceImpact } from '../lib/balancePolicy';

export function SubscriptionsPage({
  addOpen,
  onOpenAdd,
  onCloseAdd,
}: {
  addOpen: boolean;
  onOpenAdd: () => void;
  onCloseAdd: () => void;
}) {
  const {
    data,
    addSubscription,
    updateSubscription,
    toggleSubscriptionStatus,
    deleteSubscription,
    recordSubscriptionPayment,
    reverseSubscriptionPayment,
  } = useLedger();
  const [tab, setTab] = useState<'active' | 'cancelled'>('active');
  const [editingSub, setEditingSub] = useState<Subscription | null>(null);
  const [editSubError, setEditSubError] = useState<string | null>(null);
  const [payingSub, setPayingSub] = useState<Subscription | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentWalletId, setPaymentWalletId] = useState('');
  const [paymentAt, setPaymentAt] = useState(() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [allowNegative, setAllowNegative] = useState(false);

  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [cycle, setCycle] = useState<BillingCycle>('monthly');
  const [nextDate, setNextDate] = useState('2027-01-15');
  const [subIcon, setSubIcon] = useState('music');
  const [subColor, setSubColor] = useState('#A791FF');
  const [error, setError] = useState<string | null>(null);

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;
  const costs = computeSubscriptionCosts(data.subscriptions);

  const visibleSubs = data.subscriptions.filter((s) => s.status === tab);
  const activeSubs = data.subscriptions.filter((s) => s.status === 'active');
  const selectedPaymentWallet = data.wallets.find(item => item.id === paymentWalletId);
  const paymentNeedsNegativeConfirmation = Boolean(selectedPaymentWallet && Number.isFinite(Number(paymentAmount)) && evaluateNegativeBalanceImpact(data.wallets, [{ walletId: selectedPaymentWallet.id, delta: -Number(paymentAmount) }]).requiresConfirmation);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!name.trim()) {
      setError('Enter a subscription name.');
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter an amount greater than zero.');
      return;
    }
    addSubscription({
      name: name.trim(),
      amount: num,
      billingCycle: cycle,
      nextRenewalDate: nextDate,
      status: 'active',
      icon: subIcon,
      color: subColor,
    });
    setName('');
    setAmount('');
    setSubIcon('music');
    setSubColor('#A791FF');
    setError(null);
    onCloseAdd();
  };

  return (
    <div className="space-y-5">
      <div className="flex justify-end lg:hidden">
        <button type="button" onClick={onOpenAdd} className="ledger-btn-primary">
          <Plus size={16} /> Add subscription
        </button>
      </div>

      <section className="ledger-card p-5 grid grid-cols-2 gap-4">
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Monthly cost
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(costs.monthlyCost, currency, { masked })}
          </div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Annual cost
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">
            {formatMoney(costs.annualCost, currency, { masked })}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 ledger-card p-5 space-y-4">
          <div
            className="grid grid-cols-2 p-1 rounded-xl gap-1"
            style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
          >
            {(['active', 'cancelled'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className="rounded-lg min-h-[38px] text-[13px] capitalize"
                style={{
                  background: tab === t ? 'var(--accent-solid)' : 'transparent',
                  color: tab === t ? '#FFFFFF' : 'var(--muted)',
                }}
              >
                {t}
              </button>
            ))}
          </div>

          {visibleSubs.length === 0 ? (
            <p className="py-10 text-center text-[13px]" style={{ color: 'var(--muted)' }}>
              No {tab} subscriptions.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
              {visibleSubs.map((sub) => (
                <div key={sub.id} className="py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <CategoryIcon icon={sub.icon} color={sub.color ?? '#A791FF'} />
                    <div>
                      <div className="text-[14px] font-medium">{sub.name}</div>
                      <div className="text-[12px] capitalize" style={{ color: 'var(--muted)' }}>
                        {formatDateShort(sub.nextRenewalDate)} · {sub.billingCycle}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[14px] font-semibold tabular-nums">
                      {formatMoney(sub.amount, currency, { masked })}
                    </span>
                    {sub.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayingSub(sub);
                          setPaymentAmount(String(sub.amount));
                          setPaymentWalletId(sub.walletId ?? data.wallets[0]?.id ?? '');
                          setPaymentAt(() => {
                            const now = new Date();
                            return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
                          });
                          setAllowNegative(false);
                        }}
                        className="text-[11px] px-2.5 py-1.5 rounded-lg font-medium"
                        style={{ color: 'var(--accent)', background: 'var(--field)' }}
                      >
                        Record payment
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSub(sub);
                        setEditSubError(null);
                      }}
                      aria-label={`Edit ${sub.name}`}
                      className="w-8 h-8 min-h-0 rounded-lg opacity-70 hover:opacity-100"
                      style={{ color: 'var(--muted)' }}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSubscriptionStatus(sub.id)}
                      aria-label={sub.status === 'active' ? `Cancel ${sub.name}` : `Reactivate ${sub.name}`}
                      title={sub.status === 'active' ? 'Cancel subscription' : 'Reactivate'}
                      className="w-8 h-8 min-h-0 rounded-lg opacity-70 hover:opacity-100"
                      style={{ color: 'var(--muted)' }}
                    >
                      <Power size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSubscription(sub.id)}
                      aria-label={`Delete ${sub.name}`}
                      className="w-8 h-8 min-h-0 rounded-lg opacity-70 hover:opacity-100"
                      style={{ color: 'var(--neg)' }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="lg:col-span-5 space-y-5">
          <section className="ledger-card p-5">
            <div className="flex items-center justify-between mb-4">
              <h2>Renewal calendar</h2>
              <CalendarIcon size={16} style={{ color: 'var(--accent)' }} />
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
              {activeSubs.map((sub) => (
                <div key={sub.id} className="py-2.5 flex items-center gap-4">
                  <span className="text-[12.5px] font-semibold w-14 shrink-0" style={{ color: 'var(--muted)' }}>
                    {formatDayMonth(sub.nextRenewalDate)}
                  </span>
                  <div>
                    <div className="text-[14px] font-medium">{sub.name}</div>
                    <div className="text-[12px] capitalize" style={{ color: 'var(--muted)' }}>
                      {sub.billingCycle}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="ledger-card p-5">
            <h2 className="mb-4">Payment history</h2>
            <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
              {(data.subscriptionPayments ?? []).length === 0 ? (
                <p className="py-6 text-center text-[13px]" style={{ color: 'var(--muted)' }}>
                  No completed subscription payments recorded yet.
                </p>
              ) : (data.subscriptionPayments ?? []).map((payment) => {
                const subscription = data.subscriptions.find((item) => item.id === payment.subscriptionId);
                return (
                  <div key={payment.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <div className="text-[14px] font-medium">{subscription?.name ?? 'Subscription payment'}</div>
                      <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                        {formatDateShort(payment.paidAt)} · {payment.status === 'reversed' ? 'Reversed' : 'Paid'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-semibold tabular-nums">
                        {formatMoney(payment.amount, payment.currency, { masked })}
                      </span>
                      {payment.status === 'paid' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm('Reverse this subscription payment? The linked expense will be removed and the wallet balance restored.')) {
                              reverseSubscriptionPayment(payment.id);
                            }
                          }}
                          className="text-[11px] px-2 py-1 rounded-lg"
                          style={{ color: 'var(--neg)', background: 'var(--field)' }}
                        >
                          Reverse
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      <Modal
        open={Boolean(payingSub)}
        onClose={() => setPayingSub(null)}
        title={payingSub ? `Record payment · ${payingSub.name}` : 'Record payment'}
      >
        {payingSub && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const amountValue = Number(paymentAmount);
              const wallet = data.wallets.find(item => item.id === paymentWalletId);
              if (!Number.isFinite(amountValue) || amountValue <= 0 || !wallet || !paymentAt) return;
              const paid = recordSubscriptionPayment(payingSub.id, amountValue, paymentWalletId, new Date(paymentAt).toISOString(), { allowNegative });
              if (paid) setPayingSub(null);
            }}
            className="space-y-4"
          >
            <div>
              <label htmlFor="subscription-payment-amount" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Paid amount ({currency})
              </label>
              <input
                id="subscription-payment-amount"
                type="number"
                min="0.01"
                step="0.01"
                required
                value={paymentAmount}
                onChange={e => setPaymentAmount(e.target.value)}
                className="ledger-field"
              />
            </div>
            <div>
              <label htmlFor="subscription-payment-wallet" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Paid from wallet
              </label>
              <select
                id="subscription-payment-wallet"
                required
                value={paymentWalletId}
                onChange={e => { setPaymentWalletId(e.target.value); setAllowNegative(false); }}
                className="ledger-field"
              >
                <option value="">Select wallet</option>
                {data.wallets.filter(wallet => wallet.currency === currency).map(wallet => (
                  <option key={wallet.id} value={wallet.id}>{wallet.name} · {formatMoney(wallet.balance, wallet.currency, { masked })}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="subscription-payment-date" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Payment date and time
              </label>
              <input
                id="subscription-payment-date"
                type="datetime-local"
                required
                value={paymentAt}
                onChange={e => setPaymentAt(e.target.value)}
                className="ledger-field"
              />
            </div>
            {paymentNeedsNegativeConfirmation && (
              <label className="flex items-start gap-2 text-[12px] rounded-lg p-3" style={{ color: 'var(--muted)', background: 'var(--field)' }}>
                <input type="checkbox" checked={allowNegative} onChange={e => setAllowNegative(e.target.checked)} className="mt-0.5" />
                Allow this payment to make the wallet balance negative (explicit confirmation).
              </label>
            )}
            <div className="flex gap-3">
              <button type="button" onClick={() => setPayingSub(null)} className="ledger-btn-secondary flex-1">Cancel</button>
              <button
                type="submit"
                disabled={!paymentWalletId || !paymentAmount || (paymentNeedsNegativeConfirmation && !allowNegative)}
                className="ledger-btn-primary flex-1 disabled:opacity-50"
              >
                Confirm payment
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(editingSub)}
        onClose={() => setEditingSub(null)}
        title="Edit subscription"
      >
        {editingSub && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!editingSub.name.trim() || !Number.isFinite(editingSub.amount) || editingSub.amount <= 0) {
                setEditSubError('Enter a valid name and positive amount.');
                return;
              }
              updateSubscription(editingSub);
              setEditingSub(null);
            }}
            className="space-y-4"
          >
            <div>
              <label htmlFor="edit-sub-name" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Service name
              </label>
              <input
                id="edit-sub-name"
                type="text"
                value={editingSub.name}
                onChange={(e) => setEditingSub({ ...editingSub, name: e.target.value })}
                className="ledger-field"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="edit-sub-amount" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Amount ({currency})
                </label>
                <input
                  id="edit-sub-amount"
                  type="number"
                  step="0.01"
                  value={editingSub.amount}
                  onChange={(e) => setEditingSub({ ...editingSub, amount: Number(e.target.value) })}
                  className="ledger-field"
                />
              </div>
              <div>
                <label htmlFor="edit-sub-cycle" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Billing cycle
                </label>
                <select
                  id="edit-sub-cycle"
                  value={editingSub.billingCycle}
                  onChange={(e) =>
                    setEditingSub({ ...editingSub, billingCycle: e.target.value as BillingCycle })
                  }
                  className="ledger-field"
                >
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="edit-sub-date" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Next renewal date
              </label>
              <input
                id="edit-sub-date"
                type="date"
                value={editingSub.nextRenewalDate}
                onChange={(e) =>
                  setEditingSub({ ...editingSub, nextRenewalDate: e.target.value })
                }
                className="ledger-field"
              />
            </div>
            <IconColorPreview
              icon={editingSub.icon}
              color={editingSub.color ?? '#A791FF'}
              title={editingSub.name.trim() || 'Subscription'}
              subtitle={editingSub.billingCycle}
            />
            <IconColorPicker
              icon={editingSub.icon}
              onChangeIcon={(ic) => setEditingSub({ ...editingSub, icon: ic })}
              color={editingSub.color ?? '#A791FF'}
              onChangeColor={(c) => setEditingSub({ ...editingSub, color: c })}
              iconLabel="Subscription icon"
              colorLabel="Subscription color"
            />
            {editSubError && (
              <p role="alert" className="text-[13px]" style={{ color: 'var(--neg)' }}>
                {editSubError}
              </p>
            )}
            <div className="flex gap-3">
              <button type="button" onClick={() => setEditingSub(null)} className="ledger-btn-secondary flex-1">
                Cancel
              </button>
              <button type="submit" className="ledger-btn-primary flex-1">
                Save changes
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={addOpen} onClose={onCloseAdd} title="Add subscription">
        <form onSubmit={handleAdd} className="space-y-4">
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Service name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. YouTube Premium"
              className="ledger-field"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Amount ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="ledger-field"
              />
            </div>
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Billing cycle
              </label>
              <select
                value={cycle}
                onChange={(e) => setCycle(e.target.value as BillingCycle)}
                className="ledger-field"
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Next renewal date
            </label>
            <input
              type="date"
              value={nextDate}
              onChange={(e) => setNextDate(e.target.value)}
              className="ledger-field"
            />
          </div>
          <IconColorPreview
            icon={subIcon}
            color={subColor}
            title={name.trim() || 'New subscription'}
            subtitle={cycle}
          />
          <IconColorPicker
            icon={subIcon}
            onChangeIcon={setSubIcon}
            color={subColor}
            onChangeColor={setSubColor}
            iconLabel="Subscription icon"
            colorLabel="Subscription color"
          />
          {error && (
            <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
              {error}
            </p>
          )}
          <button type="submit" className="ledger-btn-primary w-full">
            Save subscription
          </button>
        </form>
      </Modal>
    </div>
  );
}
