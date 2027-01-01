import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  downloadTelegramAudio,
  extractVoiceTransaction,
  transcribeTelegramVoice,
} from '../../supabase/functions/_shared/telegramVoice';
import { decodeUuid, encodeUuid } from '../../supabase/functions/_shared/telegramFlow';
import { getLocalDateTimeParts, resolveVoiceDateTime, normalizeLocalTime, hasExplicitSpokenTime } from '../../supabase/functions/_shared/telegramDateTime';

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
  it('extracts a valid income draft without creating a transaction', async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'test-key' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(geminiResponse(JSON.stringify({
      transaction_type: 'income', amount: 25000, currency: 'INR', description: 'Salary',
      category: 'Salary', transaction_date: '2027-01-01', detected_language: 'Tanglish',
      confidence: 0.96, clarification: null,
    }))));
    const draft = await extractVoiceTransaction('Innaiku salary 25000 vandhurukku', ['Salary'], 'INR', '2027-01-01');
    expect(draft.transaction_type).toBe('income');
    expect(draft.amount).toBe(25000);
    expect(draft.clarification).toBeNull();
  });

  it('extracts an explicit spoken transaction time', async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'test-key' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(geminiResponse(JSON.stringify({
      transaction_type: 'expense', amount: 45, currency: 'INR', description: 'Tea',
      category: 'Food', transaction_date: '2027-01-01', transaction_time: '16:30',
      detected_language: 'Tanglish', confidence: 0.96, clarification: null,
    }))));
    const draft = await extractVoiceTransaction('Innikki 4:30 PM tea 45 rooba', ['Food'], 'INR', '2027-01-01', '09:15');
    expect(draft.transaction_time).toBe('16:30');
  });

  it('uses the supplied profile-local current time when voice has no spoken time', async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'test-key' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(geminiResponse(JSON.stringify({
      transaction_type: 'expense', amount: 45, currency: 'INR', description: 'Tea',
      category: 'Food', transaction_date: '2027-01-01', transaction_time: null,
      detected_language: 'Tanglish', confidence: 0.96, clarification: null,
    }))));
    const draft = await extractVoiceTransaction('Nethu tea 45 rooba', ['Food'], 'INR', '2027-01-01', '09:15');
    expect(draft.transaction_time).toBe('09:15');
  });

  it('asks for clarification instead of defaulting an unsupported spoken currency', async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'test-key' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(geminiResponse(JSON.stringify({
      transaction_type: 'expense', amount: 500, currency: 'JPY', description: 'Taxi',
      category: null, transaction_date: '2027-01-01', detected_language: 'English',
      confidence: 0.9, clarification: null,
    }))));
    const draft = await extractVoiceTransaction('I spent 500 yen on taxi', [], 'INR', '2027-01-01');
    expect(draft.currency).toBeNull();
    expect(draft.clarification).toContain('spoken currency');
  });

  it('rejects impossible calendar dates and requests clarification', async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'test-key' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(geminiResponse(JSON.stringify({
      transaction_type: 'expense', amount: 50, currency: 'INR', description: 'Tea',
      category: null, transaction_date: '2027-02-31', detected_language: 'English',
      confidence: 0.95, clarification: null,
    }))));
    const draft = await extractVoiceTransaction('Spent 50 on tea on February 31', [], 'INR', '2027-01-01');
    expect(draft.transaction_date).toBeNull();
    expect(draft.clarification).toContain('date');
  });

  it('uses yesterday for Tamil/Tanglish relative date phrases and the current local time when omitted', () => {
    const now = new Date('2027-01-01T03:45:00.000Z');
    const result = resolveVoiceDateTime('Nethu tea 45 rooba', '2027-01-01', null, now, 'Asia/Kolkata');
    expect(result).toEqual({ date: '2026-12-31', time: '09:15' });
  });

  it('keeps yesterday and an explicitly spoken time together', () => {
    const now = new Date('2027-01-01T03:45:00.000Z');
    const result = resolveVoiceDateTime('Nethu 4:30 PM tea 45 rupees', '2027-01-01', '16:30', now, 'Asia/Kolkata');
    expect(result).toEqual({ date: '2026-12-31', time: '16:30' });
  });

  it('recognizes Tamil-script yesterday and today phrases', () => {
    const now = new Date('2027-01-01T03:45:00.000Z');
    expect(resolveVoiceDateTime('நேத்து dinner 200', null, null, now, 'Asia/Kolkata').date).toBe('2026-12-31');
    expect(resolveVoiceDateTime('இன்னைக்கு tea 40', '2026-01-01', null, now, 'Asia/Kolkata').date).toBe('2027-01-01');
  });

  it('uses the profile timezone when yesterday crosses a UTC date boundary', () => {
    const now = new Date('2027-01-01T20:30:00.000Z');
    expect(resolveVoiceDateTime('yesterday dinner', null, null, now, 'Asia/Kolkata'))
      .toEqual({ date: '2027-01-01', time: '02:00' });
  });

  it('does not accept a model-generated time when the transcript has no time phrase', () => {
    const now = new Date('2027-01-01T03:45:00.000Z');
    expect(hasExplicitSpokenTime('Nethu tea 45 rooba')).toBe(false);
    expect(resolveVoiceDateTime('Nethu tea 45 rooba', '2027-01-01', '16:30', now, 'Asia/Kolkata'))
      .toEqual({ date: '2026-12-31', time: '09:15' });
    expect(hasExplicitSpokenTime('Nethu 4:30 PM tea 45 rupees')).toBe(true);
    expect(hasExplicitSpokenTime('Tea at 4')).toBe(true);
    expect(hasExplicitSpokenTime('நேத்து காலை 9 மணிக்கு tea')).toBe(true);
  });

  it('validates local times and falls back to profile-local current time', () => {
    expect(normalizeLocalTime('4:05')).toBe('04:05');
    expect(normalizeLocalTime('4:30 PM')).toBe('16:30');
    expect(normalizeLocalTime('12:05 AM')).toBe('00:05');
    expect(normalizeLocalTime('24:00')).toBeNull();
    expect(normalizeLocalTime('09:61')).toBeNull();
    expect(getLocalDateTimeParts(new Date('2027-01-01T03:45:00.000Z'), 'Asia/Kolkata'))
      .toEqual({ date: '2027-01-01', time: '09:15' });
  });

  it('keeps compact voice callback identifiers within Telegram 64-byte limits', () => {
    const pendingId = encodeUuid('11111111-1111-4111-8111-111111111111');
    const walletId = encodeUuid('22222222-2222-4222-8222-222222222222');
    const callbacks = [
      `voice_wallet:${pendingId}:${walletId}`,
      `voice_set_category:${pendingId}:${walletId}`,
      `voice_field:${pendingId}:transaction_type`,
    ];
    expect(decodeUuid(pendingId)).toBe('11111111-1111-4111-8111-111111111111');
    expect(callbacks.every((value) => new TextEncoder().encode(value).byteLength <= 64)).toBe(true);
  });

  it('downloads an allowed Telegram voice file with a validated MIME type', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true,
        result: { file_path: 'voice.oga', file_size: 3 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await downloadTelegramAudio('test-token', 'test-file-id', 'audio/ogg');

    expect(result).toEqual({ bytes: new Uint8Array([1, 2, 3]), mimeType: 'audio/ogg' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects oversized Telegram audio before downloading file bytes', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: true,
      result: { file_path: 'voice.oga', file_size: 9 * 1024 * 1024 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await downloadTelegramAudio('test-token', 'test-file-id', 'audio/ogg');

    expect(result).toEqual({ error: 'Voice messages must be between 1 byte and 8 MB.' });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('rejects Telegram audio with an unsupported declared MIME type', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: true,
      result: { file_path: 'voice.bin', file_size: 3 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await downloadTelegramAudio('test-token', 'test-file-id', 'application/octet-stream');

    expect(result).toEqual({ error: 'This Telegram audio format is not supported.' });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

});
