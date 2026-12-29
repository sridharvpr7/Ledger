import { describe, expect, it } from 'vitest';
import { isValidTelegramWebhookSecret } from '../../supabase/functions/_shared/telegramWebhookAuthorization';

describe('Telegram webhook secret authorization', () => {
  it('accepts only the configured exact secret', () => {
    expect(isValidTelegramWebhookSecret('telegram-secret', 'telegram-secret')).toBe(true);
    expect(isValidTelegramWebhookSecret('wrong-secret', 'telegram-secret')).toBe(false);
  });

  it('fails closed when the configured secret is missing or empty', () => {
    expect(isValidTelegramWebhookSecret('telegram-secret', undefined)).toBe(false);
    expect(isValidTelegramWebhookSecret('telegram-secret', '')).toBe(false);
  });

  it('rejects a missing or empty request header', () => {
    expect(isValidTelegramWebhookSecret(null, 'telegram-secret')).toBe(false);
    expect(isValidTelegramWebhookSecret('', 'telegram-secret')).toBe(false);
  });

  it('does not trim or normalize the secret header', () => {
    expect(isValidTelegramWebhookSecret(' telegram-secret', 'telegram-secret')).toBe(false);
    expect(isValidTelegramWebhookSecret('TELEGRAM-SECRET', 'telegram-secret')).toBe(false);
  });
});
