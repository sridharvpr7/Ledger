import { normalizeLocalTime } from './telegramDateTime.ts';
export type VoiceCurrency = 'INR' | 'USD' | 'EUR' | 'GBP';
export type VoiceTransactionType = 'income' | 'expense';

export const MAX_TELEGRAM_VOICE_BYTES = 8 * 1024 * 1024;
export const ALLOWED_TELEGRAM_AUDIO_MIMES = new Set([
  'audio/ogg',
  'audio/opus',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/m4a',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
]);

export interface VoiceTransactionDraft {
  transaction_type: VoiceTransactionType | null;
  amount: number | null;
  currency: VoiceCurrency | null;
  description: string | null;
  category: string | null;
  proposed_new_category: string | null;
  transaction_date: string | null;
  transaction_time: string | null;
  detected_language: string | null;
  confidence: number | null;
  clarification: string | null;
}

function getApiKey(): string | null {
  const runtime = globalThis as unknown as { Deno?: { env?: { get(name: string): string | undefined } } };
  return runtime.Deno?.env?.get('AI_PROVIDER_API_KEY')?.trim() || null;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function callGemini(apiKey: string, body: Record<string, unknown>): Promise<string> {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  if (!response.ok) {
    // Do not return provider response bodies: they may contain request or account details.
    throw new Error(`AI transcription/extraction service unavailable (HTTP ${response.status}).`);
  }
  const payload = await response.json() as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = payload.candidates?.[0]?.content?.parts
    ?.map((part) => part.text ?? '')
    .join('')
    .trim();
  if (!text) throw new Error('AI provider returned an empty response.');
  return text;
}

export async function transcribeTelegramVoice(
  bytes: Uint8Array,
  mimeType: string,
): Promise<{ transcription: string; detectedLanguage: string | null }> {
  if (!bytes.length) throw new Error('The voice message is empty. Please record it again.');
  if (bytes.byteLength > MAX_TELEGRAM_VOICE_BYTES) {
    throw new Error('Voice messages must be 8 MB or smaller.');
  }
  const normalizedMime = mimeType.toLowerCase().split(';')[0].trim();
  if (!ALLOWED_TELEGRAM_AUDIO_MIMES.has(normalizedMime)) {
    throw new Error('This Telegram audio format is not supported.');
  }
  const apiKey = getApiKey();
  if (!apiKey) throw new Error('AI_PROVIDER_API_KEY is not configured on the server.');

  const raw = await callGemini(apiKey, {
    contents: [{
      parts: [
        {
          text: [
            'Transcribe this audio faithfully.',
            'Support spoken Tamil, English, Tanglish (Tamil spoken but written in Latin characters), and mixed Tamil-English.',
            'Preserve the speaker wording and financial amounts exactly; do not translate or summarize.',
            'Return only JSON: {"transcription":"...","detected_language":"Tamil|English|Tanglish|Mixed|Unknown"}.',
            'If speech is unintelligible, return an empty transcription and detected_language Unknown.',
          ].join(' '),
        },
        { inlineData: { mimeType: normalizedMime, data: toBase64(bytes) } },
      ],
    }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json' },
  });

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const transcription = typeof parsed.transcription === 'string' ? parsed.transcription.trim() : '';
    const detectedLanguage = typeof parsed.detected_language === 'string'
      ? parsed.detected_language.trim().slice(0, 24)
      : null;
    if (!transcription) throw new Error('I could not recognize the voice message. Please try again.');
    return { transcription: transcription.slice(0, 4000), detectedLanguage };
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('The speech recognition response was invalid. Please try again.');
    throw error;
  }
}

export async function extractVoiceTransaction(
  transcription: string,
  categories: string[],
  defaultCurrency: VoiceCurrency,
  localDate: string,
  localTime = '00:00',
): Promise<VoiceTransactionDraft> {
  const normalizedText = transcription.trim();
  if (!normalizedText) throw new Error('The voice message did not contain recognizable words.');
  const apiKey = getApiKey();
  if (!apiKey) throw new Error('AI_PROVIDER_API_KEY is not configured on the server.');

  const raw = await callGemini(apiKey, {
    contents: [{
      parts: [{
        text: [
          'Extract exactly one personal-finance transaction from this user transcription.',
          'Understand Tamil, English, Tanglish, and mixed-language speech.',
          'CRITICAL DESCRIPTION RULE: description must contain ONLY the main transaction item, merchant, service, or purpose, as a concise natural noun phrase (normally 1-5 words). Examples: Lunch, Uber ride, Monthly rent, Salary, Mobile recharge.',
          'Do NOT copy the full spoken sentence or transcription into description. Exclude first-person narration, filler, action verbs, amount, currency, date, time, and transaction direction from description.',
          'Extract amount, type, date, time, currency, and category into their own fields. For example, I spent 250 rupees for lunch today => description Lunch, amount 250, type expense. Tanglish: Innaiku lunch-ku 150 rupees spend pannen => description Lunch.',
          'If no clear main transaction content can be isolated, set description null and ask for clarification instead of copying the sentence.',
          'Never invent an amount, transaction direction, category, or spoken date.',
          'Refunds are ambiguous: set transaction_type null and clarification to ask whether the user wants to record a refund according to their app convention.',
          'Use a supplied existing category only when it matches the transaction type. If none fits, propose one specific category in proposed_new_category only when the description clearly identifies the spending or income purpose; otherwise leave it null.',
          'Never propose generic categories such as Other, Misc, General, Unknown, or Uncategorized. Do not infer a category from amount alone.',
          'Currency must be grounded in explicit speech or default currency.',
          'If no date is spoken, transaction_date must be the supplied local date. Understand relative dates such as yesterday, nethu, netru, நேத்து and today, innikki, இன்று.',
          'Extract a spoken time when present, including 24-hour/12-hour forms and Tamil/Tanglish expressions such as 4:30 PM, 9 mani, 9 மணிக்கு, காலை 9, மாலை 6 or இரவு 8. Return transaction_time as HH:mm or null when no time was spoken.',
          'Use ISO YYYY-MM-DD for a clear date; if date is unclear, return null and ask clarification.',
          'Amount must be a positive finite number, max 2 decimal places.',
          'Set transaction_type null if income/expense direction is not clear.',
          'Set confidence from 0 to 1. If required details are unclear, set clarification.',
          'Return JSON only with keys: transaction_type, amount, currency, description, category, proposed_new_category, transaction_date, transaction_time, detected_language, confidence, clarification.',
          `Existing categories: ${JSON.stringify(categories)}`,
          `Default currency: ${defaultCurrency}; user's local date: ${localDate}; user's current local time: ${localTime}`,
          `Original transcription: ${JSON.stringify(normalizedText)}`,
        ].join('\n'),
      }],
    }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json' },
  });

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new Error('Could not understand the transaction details. Please try again or clarify.');
  }

  const type = parsed.transaction_type === 'income' || parsed.transaction_type === 'expense'
    ? parsed.transaction_type
    : null;
  const amount = typeof parsed.amount === 'number' && Number.isFinite(parsed.amount)
    && parsed.amount > 0 && parsed.amount <= 999999999999.99
    && Math.round(parsed.amount * 100) === parsed.amount * 100
    ? parsed.amount
    : null;
  const currency: VoiceCurrency | null = ['INR', 'USD', 'EUR', 'GBP'].includes(String(parsed.currency))
    ? parsed.currency as VoiceCurrency
    : (parsed.currency === null || parsed.currency === undefined || parsed.currency === '')
      ? defaultCurrency
      : null;
  const modelDescription = typeof parsed.description === 'string' ? parsed.description.trim().replace(/\s+/g, ' ') : '';
  const normalizeDescriptionComparison = (value: string) => value.normalize('NFKC').toLocaleLowerCase()
    .replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
  const sameAsFullTranscript = !!modelDescription
    && normalizeDescriptionComparison(modelDescription) === normalizeDescriptionComparison(normalizedText);
  const description = modelDescription && !sameAsFullTranscript ? modelDescription.slice(0, 500) : null;
  const category = typeof parsed.category === 'string' && categories.includes(parsed.category)
    ? parsed.category
    : null;
  const proposedNewCategory = typeof parsed.proposed_new_category === 'string'
    ? parsed.proposed_new_category.trim().replace(/\s+/g, ' ').slice(0, 30) || null
    : null;
  const rawDate = typeof parsed.transaction_date === 'string' ? parsed.transaction_date : '';
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    ? new Date(`${rawDate}T00:00:00.000Z`)
    : null;
  const date = parsedDate && !Number.isNaN(parsedDate.getTime())
    && parsedDate.toISOString().slice(0, 10) === rawDate
    ? rawDate
    : null;
  const rawTime = typeof parsed.transaction_time === 'string' ? parsed.transaction_time : null;
  const transactionTime = normalizeLocalTime(rawTime) ?? normalizeLocalTime(localTime) ?? '00:00';
  const confidence = typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
    ? Math.min(1, Math.max(0, parsed.confidence))
    : null;

  const clarification = typeof parsed.clarification === 'string'
    ? parsed.clarification.trim().slice(0, 300) || null
    : null;

  return {
    transaction_type: type,
    amount,
    currency,
    description,
    category,
    proposed_new_category: proposedNewCategory,
    transaction_date: date,
    transaction_time: transactionTime,
    detected_language: typeof parsed.detected_language === 'string'
      ? parsed.detected_language.slice(0, 24)
      : null,
    confidence,
    clarification: clarification
      ?? (!type ? 'Was this an income or an expense?' : null)
      ?? (!amount ? 'I could not identify a valid amount. What amount should I use?' : null)
      ?? (!currency ? 'I could not match the spoken currency to a supported currency. Please clarify the currency.' : null)
      ?? (!description ? 'What was this transaction for? Please say only the main item or purpose.' : null)
      ?? (!date ? 'What date should I use? Please say the date clearly.' : null)
      ?? (confidence === null || confidence < 0.7
        ? 'I am not confident enough in this interpretation. Please review or clarify the transaction.'
        : null),
  };
}

export async function downloadTelegramAudio(
  botToken: string,
  fileId: string,
  declaredMimeType?: string | null,
): Promise<{ bytes: Uint8Array; mimeType: string } | { error: string }> {
  if (!botToken || !fileId) return { error: 'Telegram audio reference is missing.' };
  try {
    const metaResponse = await fetch(
      `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`,
    );
    if (!metaResponse.ok) return { error: 'Could not retrieve audio metadata from Telegram.' };
    const meta = await metaResponse.json() as {
      ok?: boolean;
      result?: { file_path?: string; file_size?: number };
    };
    const filePath = meta.result?.file_path;
    const fileSize = meta.result?.file_size ?? 0;
    if (!meta.ok || !filePath) return { error: 'Telegram did not provide a valid audio file path.' };
    if (fileSize <= 0 || fileSize > MAX_TELEGRAM_VOICE_BYTES) {
      return { error: 'Voice messages must be between 1 byte and 8 MB.' };
    }

    const extension = filePath.split('.').pop()?.toLowerCase() ?? '';
    const extensionMime: Record<string, string> = {
      oga: 'audio/ogg',
      ogg: 'audio/ogg',
      opus: 'audio/opus',
      mp3: 'audio/mpeg',
      m4a: 'audio/mp4',
      mp4: 'audio/mp4',
      wav: 'audio/wav',
      webm: 'audio/webm',
    };
    const mimeType = declaredMimeType?.toLowerCase().split(';')[0].trim()
      || extensionMime[extension]
      || '';
    if (!ALLOWED_TELEGRAM_AUDIO_MIMES.has(mimeType)) {
      return { error: 'This Telegram audio format is not supported.' };
    }

    const fileResponse = await fetch(
      `https://api.telegram.org/file/bot${botToken}/${filePath}`,
    );
    if (!fileResponse.ok) return { error: 'Failed to download the Telegram voice message.' };
    const bytes = new Uint8Array(await fileResponse.arrayBuffer());
    if (!bytes.byteLength || bytes.byteLength > MAX_TELEGRAM_VOICE_BYTES) {
      return { error: 'Downloaded voice message is empty or exceeds 8 MB.' };
    }
    return { bytes, mimeType };
  } catch {
    return { error: 'Could not download the Telegram voice message. Please try again.' };
  }
}
