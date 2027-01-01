import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractVoiceTransaction,
  transcribeTelegramVoice,
} from '../../supabase/functions/_shared/telegramVoice';

function geminiResponse(text: string): Response {
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text }] } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

describe('Telegram voice transaction foundation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('rejects unsupported audio MIME types before calling the provider', async () => {
    await expect(transcribeTelegramVoice(new Uint8Array([1, 2]), 'application/octet-stream'))
      .rejects.toThrow('audio format is not supported');
  });

  it('rejects empty audio', async () => {
    await expect(transcribeTelegramVoice(new Uint8Array(), 'audio/ogg'))
      .rejects.toThrow('voice message is empty');
  });

  it('transcribes a Tamil/Tanglish-compatible Telegram voice payload', async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'test-key' } });
    const fetchMock = vi.fn().mockResolvedValue(
      geminiResponse(JSON.stringify({
        transcription: 'Innaiku lunch-ku 150 rupees spend pannen.',
        detected_language: 'Tanglish',
      })),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await transcribeTelegramVoice(new Uint8Array([1, 2, 3]), 'audio/ogg');

    expect(result).toEqual({
      transcription: 'Innaiku lunch-ku 150 rupees spend pannen.',
      detectedLanguage: 'Tanglish',
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not call the model for an empty transcription', async () => {
    await expect(extractVoiceTransaction('', ['Food'], 'INR', '2027-01-01'))
      .rejects.toThrow('did not contain recognizable words');
  });

  it('returns a clarification instead of inventing a missing amount or direction', async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'test-key' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(geminiResponse(JSON.stringify({
      transaction_type: null,
      amount: null,
      currency: 'INR',
      description: 'Lunch',
      category: 'Food',
      transaction_date: '2027-01-01',
      detected_language: 'Tamil',
      confidence: 0.4,
      clarification: null,
    }))));

    const draft = await extractVoiceTransaction(
      'Lunch-ku spend panninen',
      ['Food'],
      'INR',
      '2027-01-01',
    );

    expect(draft.transaction_type).toBeNull();
    expect(draft.amount).toBeNull();
    expect(draft.clarification).toBe('Was this an income or an expense?');
  });

  it('does not accept a category that is not in the user category list', async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'test-key' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(geminiResponse(JSON.stringify({
      transaction_type: 'expense',
      amount: 150,
      currency: 'INR',
      description: 'Lunch',
      category: 'Invented category',
      transaction_date: '2027-01-01',
      detected_language: 'English',
      confidence: 0.95,
      clarification: null,
    }))));

    const draft = await extractVoiceTransaction(
      'I spent 150 rupees on lunch',
      ['Food'],
      'INR',
      '2027-01-01',
    );

    expect(draft.category).toBeNull();
    expect(draft.transaction_type).toBe('expense');
    expect(draft.amount).toBe(150);
  });
});
