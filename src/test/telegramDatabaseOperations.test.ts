import { describe, expect, it } from 'vitest';
import {
  cleanupTelegramDisconnect,
  replaceUnusedTelegramLinkToken,
  unwrapTelegramDatabaseResult,
  type TelegramDatabaseResult,
} from '../../supabase/functions/_shared/telegramDatabaseOperations';

describe('Telegram database operation handling', () => {
  it('returns data when a database operation succeeds', () => {
    expect(unwrapTelegramDatabaseResult('connection lookup', {
      data: { telegram_user_id: 123 },
      error: null,
    })).toEqual({ telegram_user_id: 123 });
  });

  it('throws a contextual error when a database operation fails', () => {
    expect(() => unwrapTelegramDatabaseResult('connection lookup', {
      data: null,
      error: { message: 'permission denied' },
    })).toThrow('Telegram connection lookup failed: permission denied');
  });

  it('uses a safe fallback when a database error has no message', () => {
    expect(() => unwrapTelegramDatabaseResult('link-token invalidation', {
      data: null,
      error: {},
    })).toThrow('Telegram link-token invalidation failed: Unknown database error');
  });

  it('invalidates old link tokens before creating a replacement', async () => {
    const order: string[] = [];
    const operation = (name: string) => async (): Promise<TelegramDatabaseResult> => {
      order.push(name);
      return { data: null, error: null };
    };

    await replaceUnusedTelegramLinkToken({
      invalidateUnusedTokens: operation('invalidate'),
      createReplacementToken: operation('create'),
    });
    expect(order).toEqual(['invalidate', 'create']);
  });

  it('does not create a replacement token when invalidation fails', async () => {
    let createAttempts = 0;
    await expect(replaceUnusedTelegramLinkToken({
      invalidateUnusedTokens: async () => ({
        data: null,
        error: { message: 'could not invalidate previous token' },
      }),
      createReplacementToken: async () => {
        createAttempts += 1;
        return { data: null, error: null };
      },
    })).rejects.toThrow('Telegram link-token invalidation failed: could not invalidate previous token');

    expect(createAttempts).toBe(0);
  });

  it('runs disconnect cleanup sequentially in the required order', async () => {
    const order: string[] = [];
    const operation = (name: string) => async (): Promise<TelegramDatabaseResult> => {
      order.push(name);
      return { data: null, error: null };
    };

    await cleanupTelegramDisconnect({
      deleteConnection: operation('connection'),
      deleteLinkTokens: operation('link tokens'),
      deletePendingActions: operation('pending actions'),
    });
    expect(order).toEqual(['connection', 'link tokens', 'pending actions']);
  });

  it('stops at the first failed cleanup step so a retry can resume safely', async () => {
    let pendingActionDeletes = 0;
    await expect(cleanupTelegramDisconnect({
      deleteConnection: async () => ({ data: null, error: null }),
      deleteLinkTokens: async () => ({
        data: null,
        error: { message: 'temporary database failure' },
      }),
      deletePendingActions: async () => {
        pendingActionDeletes += 1;
        return { data: null, error: null };
      },
    })).rejects.toThrow('Telegram link-token cleanup failed: temporary database failure');

    expect(pendingActionDeletes).toBe(0);
  });

  it('allows an idempotent retry to complete remaining cleanup', async () => {
    let tokenDeleteAttempts = 0;
    let pendingActionDeletes = 0;
    const operations = {
      deleteConnection: async () => ({ data: null, error: null }),
      deleteLinkTokens: async (): Promise<TelegramDatabaseResult> => {
        tokenDeleteAttempts += 1;
        return tokenDeleteAttempts === 1
          ? { data: null, error: { message: 'temporary failure' } }
          : { data: null, error: null };
      },
      deletePendingActions: async () => {
        pendingActionDeletes += 1;
        return { data: null, error: null };
      },
    };

    await expect(cleanupTelegramDisconnect(operations)).rejects.toThrow('temporary failure');
    await expect(cleanupTelegramDisconnect(operations)).resolves.toBeUndefined();

    expect(tokenDeleteAttempts).toBe(2);
    expect(pendingActionDeletes).toBe(1);
  });
});
