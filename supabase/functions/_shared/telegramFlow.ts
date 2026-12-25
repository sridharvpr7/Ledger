export interface TelegramCategoryOption {
  id: string;
  name: string;
}

export interface TelegramWalletOption {
  id: string;
  name: string;
}

export function normalizeCategoryName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Deduplicates Telegram categories strictly by ID (primary identity).
 * Also detects conflicting normalized duplicate names across distinct IDs without merging them.
 */
export function deduplicateCategories(
  categories: TelegramCategoryOption[],
): { categories: TelegramCategoryOption[]; duplicateNames: string[] } {
  const seenIds = new Set<string>();
  const seenNames = new Map<string, string>();
  const duplicateNames = new Set<string>();
  const unique: TelegramCategoryOption[] = [];

  for (const cat of categories) {
    const id = typeof cat?.id === 'string' ? cat.id.trim() : '';
    const name = typeof cat?.name === 'string' ? cat.name.trim() : '';
    if (!id || !name) continue;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const norm = normalizeCategoryName(name);
    if (seenNames.has(norm)) {
      duplicateNames.add(norm);
    } else {
      seenNames.set(norm, id);
    }

    unique.push({ id, name });
  }

  return {
    categories: unique,
    duplicateNames: Array.from(duplicateNames),
  };
}

/**
 * Parses shorthand commands such as `/add 45 tea`, `/add 125.50 lunch`, `/income 500 freelance`.
 * Preserves the description text without automatically treating it as a category name.
 */
export function parseShorthandCommand(
  args: string[],
): { ok: true; amount: number; description: string } | { ok: false; error: string } {
  if (args.length < 2) {
    return { ok: false, error: 'Provide both an amount and a description.' };
  }
  const parsedAmt = validateTransactionAmount(args[0] ?? '');
  if (!parsedAmt.ok) {
    return parsedAmt;
  }
  const description = args.slice(1).join(' ').trim();
  if (!description) {
    return { ok: false, error: 'Description cannot be empty.' };
  }
  if (description.length > 120) {
    return { ok: false, error: 'Description cannot exceed 120 characters.' };
  }
  return { ok: true, amount: parsedAmt.amount, description };
}

export function parseTransactionType(value: unknown): 'income' | 'expense' | null {
  return value === 'income' || value === 'expense' ? value : null;
}

export function isPlainObjectPayload(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parsePageNumber(raw: string | undefined, maxPage = 1000): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null;
  const parsed = Number(raw.trim());
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > maxPage) return null;
  return parsed;
}

export function escapeTelegramHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function encodeUuid(value: string): string {
  const hex = value.replace(/-/g, '');

  if (!/^[0-9a-fA-F]{32}$/.test(hex)) {
    throw new Error('Invalid UUID');
  }

  const bytes = new Uint8Array(16);

  for (let i = 0; i < 16; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }

  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function decodeUuid(value: string): string | null {
  try {
    if (!/^[A-Za-z0-9_-]{22}$/.test(value)) return null;

    const base64 = value.replace(/-/g, '+').replace(/_/g, '/') + '==';
    const binary = atob(base64);

    if (binary.length !== 16) return null;

    const hex = Array.from(binary, (char) =>
      char.charCodeAt(0).toString(16).padStart(2, '0'),
    ).join('');

    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join('-');
  } catch {
    return null;
  }
}

export function validateTransactionAmount(
  rawText: string,
): { ok: true; amount: number } | { ok: false; error: string } {
  const cleaned = rawText.trim().replace(/,/g, '').replace(/^₹\s*/, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return { ok: false, error: 'Please enter a valid positive amount with up to 2 decimal places (e.g. 250 or 49.50).' };
  }
  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 999999999999.99) {
    return { ok: false, error: 'Amount must be greater than 0 and within valid limits.' };
  }
  return { ok: true, amount };
}

export function buildCategoryKeyboard(
  categories: TelegramCategoryOption[],
  actionId: string,
  page = 0,
  pageSize = 8,
) {
  const { categories: uniqueCategories } = deduplicateCategories(categories);
  const totalPages = Math.max(1, Math.ceil(uniqueCategories.length / pageSize));
  const normalizedPage = Number.isInteger(page) && page >= 0 ? page : 0;
  const safePage = Math.max(0, Math.min(normalizedPage, totalPages - 1));
  const slice = uniqueCategories.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let i = 0; i < slice.length; i += 2) {
    const pair = slice.slice(i, i + 2).map((cat) => ({
      text: cat.name,
      callback_data: `tx_cat:${encodeUuid(actionId)}:${encodeUuid(cat.id)}`,
    }));
    rows.push(pair);
  }

  if (totalPages > 1) {
    const navRow: Array<{ text: string; callback_data: string }> = [];
    if (safePage > 0) {
      navRow.push({ text: '⬅️ Prev', callback_data: `tx_cat_page:${actionId}:${safePage - 1}` });
    }
    if (safePage < totalPages - 1) {
      navRow.push({ text: 'Next ➡️', callback_data: `tx_cat_page:${actionId}:${safePage + 1}` });
    }
    if (navRow.length > 0) rows.push(navRow);
  }

  rows.push([
    { text: 'Other', callback_data: `tx_cat_other:${actionId}` },
    { text: 'Cancel', callback_data: `act_cancel:${actionId}` },
  ]);

  return { inline_keyboard: rows };
}

export function buildWalletKeyboard(
  wallets: TelegramWalletOption[],
  actionId: string,
  page = 0,
  pageSize = 8,
) {
  const encodedActionId = encodeUuid(actionId);
  const totalPages = Math.max(1, Math.ceil(wallets.length / pageSize));
  const normalizedPage = Number.isInteger(page) && page >= 0 ? page : 0;
  const safePage = Math.max(0, Math.min(normalizedPage, totalPages - 1));
  const slice = wallets.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let i = 0; i < slice.length; i += 2) {
    const pair = slice.slice(i, i + 2).map((wallet) => ({
      text: wallet.name,
      callback_data: `tx_wal:${encodedActionId}:${encodeUuid(wallet.id)}`,
    }));
    rows.push(pair);
  }

  if (totalPages > 1) {
    const navRow: Array<{ text: string; callback_data: string }> = [];
    if (safePage > 0) {
      navRow.push({ text: '⬅️ Prev', callback_data: `tx_wal_page:${encodedActionId}:${safePage - 1}` });
    }
    if (safePage < totalPages - 1) {
      navRow.push({ text: 'Next ➡️', callback_data: `tx_wal_page:${encodedActionId}:${safePage + 1}` });
    }
    if (navRow.length > 0) rows.push(navRow);
  }

  rows.push([{ text: 'Cancel', callback_data: `act_cancel:${actionId}` }]);

  return { inline_keyboard: rows };
}
