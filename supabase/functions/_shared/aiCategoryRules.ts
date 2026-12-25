export interface CategoryRecord {
  id: string;
  name: string;
  type: 'expense' | 'income';
  is_ai_created?: boolean;
}

export interface ReceiptCategoryInput {
  amount: number | null;
  merchant: string | null;
  items: Array<{ name: string; price?: number }>;
  suggestedCategory: string | null;
  proposedNewCategory?: string | null;
}

const GENERIC_CATEGORY_BLOCKLIST = new Set([
  'other',
  'others',
  'misc',
  'miscellaneous',
  'general',
  'unknown',
  'uncategorized',
  'expense',
  'expenses',
  'income',
  'receipt',
  'payment',
  'purchase',
  'item',
  'items',
]);

export function normalizeCategoryKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isValidProposedCategoryName(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 2 || cleaned.length > 30) return null;
  if (/[<>]/.test(cleaned)) return null;
  if (/^\d+$/.test(cleaned)) return null;
  const norm = normalizeCategoryKey(cleaned);
  if (GENERIC_CATEGORY_BLOCKLIST.has(norm)) return null;
  return cleaned;
}

export function findMatchingCategory(
  categories: CategoryRecord[],
  candidateName: string | null | undefined,
  type: 'expense' | 'income' = 'expense',
): CategoryRecord | null {
  if (typeof candidateName !== 'string' || !candidateName.trim()) return null;
  const key = normalizeCategoryKey(candidateName);
  const scoped = categories.filter((c) => c.type === type);

  const exact = scoped.find((c) => normalizeCategoryKey(c.name) === key);
  if (exact) return exact;

  if (key.length >= 4) {
    const partial = scoped.find((c) => {
      const catKey = normalizeCategoryKey(c.name);
      return catKey.length >= 4 && (catKey.includes(key) || key.includes(catKey));
    });
    if (partial) return partial;
  }

  return null;
}

export function shouldCreateAiCategory(extraction: ReceiptCategoryInput): boolean {
  if (!extraction.amount || extraction.amount <= 0) return false;
  const hasMerchant = Boolean(extraction.merchant && extraction.merchant.trim().length >= 2);
  const hasItems = Array.isArray(extraction.items) && extraction.items.length > 0;
  if (!hasMerchant && !hasItems) return false;
  if (!isValidProposedCategoryName(extraction.proposedNewCategory)) return false;
  return true;
}
