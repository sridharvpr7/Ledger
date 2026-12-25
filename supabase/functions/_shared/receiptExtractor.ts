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

export async function extractReceiptFromBase64(
  base64: string,
  mimeType: string,
  availableCategories: string[],
  defaultCurrency: 'INR' | 'USD' | 'EUR' | 'GBP' = 'INR',
): Promise<{ data?: ExtractedReceiptData; error?: string }> {
  const apiKey = Deno.env.get('AI_PROVIDER_API_KEY');
  if (!apiKey) {
    return { error: 'AI_PROVIDER_API_KEY is not configured on the server.' };
  }

  const prompt = [
    'You are a precision financial receipt OCR & extraction engine.',
    'Analyze the attached receipt image and return ONLY a valid JSON object (no markdown fences).',
    'Never invent or hallucinate missing values. If a field is unreadable or ambiguous, set it to null and include the field name in "uncertainFields".',
    `Available expense categories: ${availableCategories.join(', ') || 'None'}.`,
    'Match the receipt to the most suitable existing category in "suggestedCategory" whenever one fits.',
    'Only if NO existing category fits AND the receipt clearly shows what was bought (merchant or items), set "suggestedCategory": null and propose a concise 1-3 word category name in "proposedNewCategory" (never use generic words like Other, Misc, General, Expense, or Unknown). Otherwise set "proposedNewCategory": null.',
    `Default currency when currency symbol is ₹ or unspecified on Indian receipts: ${defaultCurrency}.`,
    'JSON schema:',
    '{',
    '  "merchant": string | null,',
    '  "amount": number | null,',
    '  "currency": "INR" | "USD" | "EUR" | "GBP",',
    '  "date": "YYYY-MM-DD" | null,',
    '  "time": "HH:mm" | null,',
    '  "items": [{"name": string, "price": number | null}],',
    '  "tax": number | null,',
    '  "discount": number | null,',
    '  "paymentMethod": string | null,',
    '  "suggestedCategory": string | null,',
    '  "proposedNewCategory": string | null,',
    '  "receiptReference": string | null,',
    '  "notes": string | null,',
    '  "uncertainFields": string[]',
    '}',
  ].join('\n');

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType,
                  data: base64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    },
  );

  if (!res.ok) {
    return { error: `AI extraction service returned HTTP ${res.status}.` };
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    return { error: 'AI extraction returned an empty response.' };
  }

  try {
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    return { data: normalizeExtractedReceipt(parsed, defaultCurrency) };
  } catch {
    return { error: 'Could not parse structured receipt details from the image.' };
  }
}
