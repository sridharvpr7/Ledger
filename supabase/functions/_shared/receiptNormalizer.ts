export interface ExtractedReceiptItem {
  name: string;
  price?: number;
}

export interface ExtractedReceiptData {
  merchant: string | null;
  amount: number | null;
  currency: 'INR' | 'USD' | 'EUR' | 'GBP';
  date: string | null; // YYYY-MM-DD
  time?: string | null; // HH:mm
  items: ExtractedReceiptItem[];
  tax?: number | null;
  discount?: number | null;
  paymentMethod?: string | null;
  suggestedDescription?: string | null;
  suggestedCategory: string | null;
  proposedNewCategory?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  categoryCreatedByAi?: boolean;
  receiptReference?: string | null;
  notes?: string | null;
  uncertainFields: string[];
}

const VALID_CURRENCIES = new Set(['INR', 'USD', 'EUR', 'GBP']);

export function normalizeExtractedReceipt(
  raw: Record<string, unknown>,
  defaultCurrency: 'INR' | 'USD' | 'EUR' | 'GBP' = 'INR',
): ExtractedReceiptData {
  const uncertain = new Set<string>(
    Array.isArray(raw.uncertainFields)
      ? raw.uncertainFields.map((x) => String(x))
      : [],
  );

  const merchant =
    typeof raw.merchant === 'string' && raw.merchant.trim() ? raw.merchant.trim() : null;
  if (!merchant) uncertain.add('merchant');

  const rawAmt = Number(raw.amount);
  const amount = Number.isFinite(rawAmt) && rawAmt > 0 ? Number(rawAmt.toFixed(2)) : null;
  if (amount === null) uncertain.add('amount');

  const rawCurrency = typeof raw.currency === 'string' ? raw.currency.toUpperCase() : defaultCurrency;
  const currency = (
    VALID_CURRENCIES.has(rawCurrency) ? rawCurrency : defaultCurrency
  ) as ExtractedReceiptData['currency'];

  const rawDate = typeof raw.date === 'string' ? raw.date.trim() : '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
  if (!date) uncertain.add('date');

  const items: ExtractedReceiptItem[] = Array.isArray(raw.items)
    ? raw.items
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        .map((it) => ({
          name: String(it.name ?? 'Item').trim(),
          price:
            typeof it.price === 'number' && Number.isFinite(it.price)
              ? Number(it.price.toFixed(2))
              : undefined,
        }))
        .slice(0, 25)
    : [];

  const taxNum = Number(raw.tax);
  const discountNum = Number(raw.discount);

  return {
    merchant,
    amount,
    currency,
    date,
    time: typeof raw.time === 'string' && raw.time.trim() ? raw.time.trim() : null,
    items,
    tax: Number.isFinite(taxNum) && taxNum >= 0 ? Number(taxNum.toFixed(2)) : null,
    discount:
      Number.isFinite(discountNum) && discountNum >= 0 ? Number(discountNum.toFixed(2)) : null,
    paymentMethod:
      typeof raw.paymentMethod === 'string' && raw.paymentMethod.trim()
        ? raw.paymentMethod.trim()
        : null,
    suggestedDescription:
      typeof raw.suggestedDescription === 'string' && raw.suggestedDescription.trim()
        ? raw.suggestedDescription.trim().slice(0, 120)
        : null,
    suggestedCategory:
      typeof raw.suggestedCategory === 'string' && raw.suggestedCategory.trim()
        ? raw.suggestedCategory.trim()
        : null,
    proposedNewCategory:
      typeof raw.proposedNewCategory === 'string' && raw.proposedNewCategory.trim()
        ? raw.proposedNewCategory.trim().slice(0, 30)
        : null,
    receiptReference:
      typeof raw.receiptReference === 'string' && raw.receiptReference.trim()
        ? raw.receiptReference.trim()
        : null,
    notes: typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim() : null,
    uncertainFields: Array.from(uncertain),
  };
}
