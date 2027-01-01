import {
  normalizeExtractedReceipt,
  type ExtractedReceiptData,
  type ExtractedReceiptItem,
} from './receiptNormalizer.ts';

export { normalizeExtractedReceipt };
export type { ExtractedReceiptData, ExtractedReceiptItem };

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
    'First match the receipt to the most suitable existing category in "suggestedCategory" whenever one fits.',
    "If none of the user's existing categories clearly fits, leave suggestedCategory null and propose one concise, specific new category name in proposedNewCategory. Never propose a generic category such as Other, Misc, General, or Uncategorized. Only propose a new category when the merchant or purchased items provide clear evidence; otherwise set proposedNewCategory to null. The user must review the category and explicitly confirm the receipt before any transaction is saved.",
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
    '  "suggestedDescription": string | null,',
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
