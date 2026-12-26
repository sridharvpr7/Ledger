import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { CategoryIcon } from '../ui/CategoryIcon';
import {
  WALLET_COLOR_OPTIONS,
  WALLET_ICON_OPTIONS,
  WALLET_TYPE_OPTIONS,
  normalizeWalletName,
  validateWalletInput,
} from '../../lib/walletValidation';
import { formatMoney } from '../../lib/format';
import type { Wallet, WalletType } from '../../types/ledger';

export function EditWalletModal({
  wallet,
  existingWallets,
  hasTransactions,
  masked = false,
  onClose,
  onSave,
}: {
  wallet: Wallet | null;
  existingWallets: ReadonlyArray<Wallet>;
  hasTransactions: boolean;
  masked?: boolean;
  onClose: () => void;
  onSave: (updated: Wallet) => Promise<{ error?: string }>;
}) {
  const [name, setName] = useState('');
  const [type, setType] = useState<WalletType>('bank');
  const [icon, setIcon] = useState('wallet');
  const [color, setColor] = useState('#6447DC');
  const [balanceInput, setBalanceInput] = useState('0');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!wallet) return;
    setName(wallet.name);
    setType(wallet.type);
    setIcon(wallet.icon || 'wallet');
    setColor(wallet.color || '#6447DC');
    setBalanceInput(String(wallet.balance));
    setError(null);
    setSaving(false);
    submittingRef.current = false;
  }, [wallet]);

  if (!wallet) return null;

  const colorPalette = WALLET_COLOR_OPTIONS.includes(color)
    ? WALLET_COLOR_OPTIONS
    : [color, ...WALLET_COLOR_OPTIONS];

  const previewName = normalizeWalletName(name) || wallet.name;
  const typeLabel = WALLET_TYPE_OPTIONS.find((opt) => opt.value === type)?.label ?? type;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || saving) return;

    const validation = validateWalletInput({
      walletId: wallet.id,
      name,
      type,
      icon,
      color,
      balanceInput,
      allowBalanceEdit: !hasTransactions,
      existingWallets,
    });

    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    setError(null);
    setSaving(true);
    submittingRef.current = true;

    try {
      const res = await onSave({
        ...wallet,
        name: validation.normalizedName,
        type: validation.type,
        icon: validation.icon,
        color: validation.color,
        balance: !hasTransactions ? (validation.balance ?? wallet.balance) : wallet.balance,
      });
      if (res?.error) {
        setError(res.error);
        return;
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save wallet changes.');
    } finally {
      setSaving(false);
      submittingRef.current = false;
    }
  };

  return (
    <Modal
      open={Boolean(wallet)}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Edit wallet"
      subtitle="Update wallet details without affecting existing transactions."
      maxWidth={500}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Live Preview */}
        <div
          className="flex items-center justify-between gap-3 rounded-2xl p-3.5"
          style={{
            background: `linear-gradient(135deg, ${color}18 0%, var(--field) 75%)`,
            border: '1px solid var(--edge)',
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <CategoryIcon icon={icon} color={color} boxSize={40} size={18} />
            <div className="min-w-0">
              <div className="text-[14.5px] font-semibold truncate">{previewName}</div>
              <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                {typeLabel} · {wallet.currency}
              </div>
            </div>
          </div>
          <div className="text-[15px] font-bold tabular-nums shrink-0">
            {formatMoney(
              !hasTransactions && Number.isFinite(Number(balanceInput || 0))
                ? Number(balanceInput || 0)
                : wallet.balance,
              wallet.currency,
              { masked },
            )}
          </div>
        </div>

        {/* Wallet Name */}
        <div>
          <label
            htmlFor="edit-wallet-name"
            className="block text-[12px] mb-1.5"
            style={{ color: 'var(--muted)' }}
          >
            Wallet name
          </label>
          <input
            id="edit-wallet-name"
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError(null);
            }}
            placeholder="e.g. HDFC Bank"
            maxLength={60}
            disabled={saving}
            className="ledger-field"
          />
        </div>

        {/* Wallet Type */}
        <div>
          <label
            htmlFor="edit-wallet-type"
            className="block text-[12px] mb-1.5"
            style={{ color: 'var(--muted)' }}
          >
            Wallet type
          </label>
          <select
            id="edit-wallet-type"
            value={type}
            onChange={(e) => setType(e.target.value as WalletType)}
            disabled={saving}
            className="ledger-field"
          >
            {WALLET_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Opening Balance (editable only when wallet has no transactions) */}
        <div>
          <label
            htmlFor="edit-wallet-balance"
            className="block text-[12px] mb-1.5"
            style={{ color: 'var(--muted)' }}
          >
            {hasTransactions
              ? `Current balance (${wallet.currency})`
              : `Opening balance (${wallet.currency})`}
          </label>
          {hasTransactions ? (
            <div
              className="rounded-xl px-3.5 py-2.5 text-[13.5px] tabular-nums"
              style={{
                background: 'var(--field)',
                border: '1px solid var(--edge)',
                color: 'var(--muted)',
              }}
            >
              <div className="font-semibold" style={{ color: 'var(--text)' }}>
                {formatMoney(wallet.balance, wallet.currency, { masked })}
              </div>
              <p className="text-[11.5px] mt-1 leading-snug">
                Balance is locked because this wallet already has recorded transactions. Record a
                transaction or transfer to adjust it safely.
              </p>
            </div>
          ) : (
            <input
              id="edit-wallet-balance"
              type="number"
              step="0.01"
              value={balanceInput}
              onChange={(e) => {
                setBalanceInput(e.target.value);
                if (error) setError(null);
              }}
              disabled={saving}
              className="ledger-field"
            />
          )}
        </div>

        {/* Wallet Icon */}
        <div>
          <div className="text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
            Wallet icon
          </div>
          <div className="grid grid-cols-5 sm:grid-cols-9 gap-2">
            {WALLET_ICON_OPTIONS.map((opt) => {
              const selected = icon === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={saving}
                  onClick={() => setIcon(opt.id)}
                  aria-label={`Select icon ${opt.label}`}
                  aria-pressed={selected}
                  title={opt.label}
                  className="flex items-center justify-center p-1.5 rounded-xl min-h-[42px] transition-colors"
                  style={{
                    background: selected ? `${color}22` : 'var(--field)',
                    border: selected ? `1.5px solid ${color}` : '1px solid var(--edge)',
                  }}
                >
                  <CategoryIcon icon={opt.id} color={color} boxSize={28} size={15} />
                </button>
              );
            })}
          </div>
        </div>

        {/* Wallet Color */}
        <div>
          <div className="text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
            Wallet color
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {colorPalette.map((c) => {
              const selected = color.toLowerCase() === c.toLowerCase();
              return (
                <button
                  key={c}
                  type="button"
                  disabled={saving}
                  onClick={() => setColor(c)}
                  aria-label={`Select color ${c}`}
                  aria-pressed={selected}
                  className="w-8 h-8 min-h-0 rounded-full transition-transform"
                  style={{
                    backgroundColor: c,
                    outline: selected ? '2px solid var(--text)' : 'none',
                    outlineOffset: 2,
                    transform: selected ? 'scale(1.08)' : undefined,
                  }}
                />
              );
            })}
          </div>
        </div>

        {error && (
          <p role="alert" className="text-[13px]" style={{ color: 'var(--neg)' }}>
            {error}
          </p>
        )}

        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="ledger-btn-secondary flex-1"
          >
            Cancel
          </button>
          <button type="submit" disabled={saving} className="ledger-btn-primary flex-1 gap-2">
            {saving && <Loader2 size={15} className="animate-spin" />}
            <span>{saving ? 'Saving...' : 'Save changes'}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
