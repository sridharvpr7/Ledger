import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractVoiceTransaction } from '../../supabase/functions/_shared/telegramVoice';

function geminiResponse(value: Record<string, unknown>): Response {
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

const validFields = {
  transaction_type: 'expense',
  amount: 150,
  currency: 'INR',
  category: 'Food',
  transaction_date: '2027-01-01',
  transaction_time: null,
  detected_language: 'Tanglish',
  confidence: 0.96,
  clarification: null,
};

describe('Telegram voice concise description extraction', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps only the main transaction content as description for a sentence', async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'test-key' } });
    const fetchMock = vi.fn().mockResolvedValue(geminiResponse({
      ...validFields,
      description: 'Lunch',
    }));
    vi.stubGlobal('fetch', fetchMock);

    const draft = await extractVoiceTransaction(
      'Innaiku lunch-ku 150 rupees spend pannen.',
      ['Food'],
      'INR',
      '2027-01-01',
      '09:15',
    );

    expect(draft.description).toBe('Lunch');
    const request = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      contents: Array<{ parts: Array<{ text: string }> }>;
    };
    expect(request.contents[0].parts[0].text).toContain('description must contain ONLY the main transaction item');
    expect(request.contents[0].parts[0].text).toContain('Do NOT copy the full spoken sentence');
  });

  it('rejects a model description that simply repeats the complete spoken sentence', async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'test-key' } });
    const transcript = 'I spent 250 rupees for lunch today';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(geminiResponse({
      ...validFields,
      description: transcript,
    })));

    const draft = await extractVoiceTransaction(transcript, ['Food'], 'INR', '2027-01-01');

    expect(draft.description).toBeNull();
    expect(draft.clarification).toContain('main item or purpose');
  });
});
