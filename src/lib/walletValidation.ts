import type { Transaction, Wallet, WalletType } from '../types/ledger';

export const WALLET_TYPE_OPTIONS: ReadonlyArray<{ value: WalletType; label: string }> = [
  { value: 'bank', label: 'Bank account' },
  { value: 'cash', label: 'Cash' },
  { value: 'savings', label: 'Savings' },
  { value: 'credit_card', label: 'Credit card' },
  { value: 'other', label: 'Other' },
];

export const WALLET_ICON_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'landmark', label: 'Bank' },
  { id: 'banknote', label: 'Cash' },
  { id: 'shield', label: 'Savings' },
  { id: 'credit-card', label: 'Credit card' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'coins', label: 'Coins' },
  { id: 'briefcase', label: 'Business' },
  { id: 'trending-up', label: 'Investments' },
  { id: 'target', label: 'Reserve' },
];

export const WALLET_COLOR_OPTIONS: ReadonlyArray<string> = [
  '#6447DC',
  '#A791FF',
  '#44D9AA',
  '#5B9BFF',
  '#F4A261',
  '#FF7E91',
  '#EC4899',
];

const SUPPORTED_WALLET_TYPES = new Set<WalletType>([
  'bank',
  'cash',
  'savings',
  'credit_card',
  'other',
]);

export function normalizeWalletName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export function isValidWalletType(type: string): type is WalletType {
  return SUPPORTED_WALLET_TYPES.has(type as WalletType);
}

export function walletHasTransactions(
  walletId: string,
  transactions: ReadonlyArray<Pick<Transaction, 'walletId' | 'toWalletId'>>,
): boolean {
  return transactions.some((tx) => tx.walletId === walletId || tx.toWalletId === walletId);
}

export interface WalletValidationResult {
  ok: true;
  normalizedName: string;
  type: WalletType;
  icon: string;
  color: string;
  balance?: number;
}

export interface WalletValidationError {
  ok: false;
  error: string;
}

export function validateWalletInput(params: {
  walletId?: string;
  name: string;
  type: string;
  icon: string;
  color: string;
  balanceInput?: string | number;
  allowBalanceEdit?: boolean;
  existingWallets: ReadonlyArray<Pick<Wallet, 'id' | 'name'>>;
}): WalletValidationResult | WalletValidationError {
  const normalizedName = normalizeWalletName(params.name);
  if (!normalizedName) {
    return { ok: false, error: 'Enter a wallet name.' };
  }
  if (normalizedName.length > 60) {
    return { ok: false, error: 'Wallet name must be 60 characters or fewer.' };
  }

  const duplicate = params.existingWallets.find(
    (w) =>
      w.id !== params.walletId &&
      normalizeWalletName(w.name).toLowerCase() === normalizedName.toLowerCase(),
  );
  if (duplicate) {
    return { ok: false, error: 'A wallet with this name already exists.' };
  }

  if (!isValidWalletType(params.type)) {
    return { ok: false, error: 'Select a valid wallet type.' };
  }

  const icon = params.icon.trim() || 'wallet';
  const color = params.color.trim() || '#6447DC';

  if (params.allowBalanceEdit) {
    const raw =
      typeof params.balanceInput === 'number'
        ? params.balanceInput
        : Number(String(params.balanceInput ?? '').trim() || 0);
    if (!Number.isFinite(raw)) {
      return { ok: false, error: 'Enter a valid opening balance.' };
    }
    if (Math.abs(raw) > 999999999999.99) {
      return { ok: false, error: 'Opening balance is out of supported range.' };
    }
    const rounded = Math.round(raw * 100) / 100;
    return {
      ok: true,
      normalizedName,
      type: params.type,
      icon,
      color,
      balance: rounded,
    };
  }

  return {
    ok: true,
    normalizedName,
    type: params.type,
    icon,
    color,
  };
}

export function buildWalletUpdatePayload(
  updated: Pick<Wallet, 'name' | 'type' | 'color' | 'icon' | 'balance'>,
  hasTransactions: boolean,
): {
  name: string;
  type: WalletType;
  color: string;
  icon: string;
  balance?: number;
} {
  return {
    name: normalizeWalletName(updated.name),
    type: updated.type,
    color: updated.color,
    icon: updated.icon,
    ...(hasTransactions ? {} : { balance: updated.balance }),
  };
}
