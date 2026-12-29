import { describe, expect, it, vi } from 'vitest';
import {
  cleanupTelegramDisconnect,
  unwrapTelegramDatabaseResult,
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

  it('runs disconnect cleanup sequentially in the required order', async () => {
    const order: string[] = [];
    await cleanupTelegramDisconnect({
      deleteConnection: vi.fn(async () => {
        order.push('connection');
        return { data: null, error: null };
      }),
      deleteLinkTokens: vi.fn(async () => {
        order.push('link tokens');
        return { data: null, error: null };
      }),
      deletePendingActions: vi.fn(async () => {
        order.push('pending actions');
        return { data: null, error: null };
      }),
    });
    expect(order).toEqual(['connection', 'link tokens', 'pending actions']);
  });

  it('stops at the first failed cleanup step so a retry can resume safely', async () => {
    const deleteConnection = vi.fn(async () => ({ data: null, error: null }));
    const deleteLinkTokens = vi.fn(async () => ({
      data: null,
      error: { message: 'temporary database failure' },
    }));
    const deletePendingActions = vi.fn(async () => ({ data: null, error: null }));

    await expect(cleanupTelegramDisconnect({
      deleteConnection,
      deleteLinkTokens,
      deletePendingActions,
    })).rejects.toThrow('Telegram link-token cleanup failed: temporary database failure');

    expect(deleteConnection).toHaveBeenCalledOnce();
    expect(deleteLinkTokens).toHaveBeenCalledOnce();
    expect(deletePendingActions).not.toHaveBeenCalled();
  });

  it('allows an idempotent retry to complete remaining cleanup', async () => {
    const deleteConnection = vi.fn(async () => ({ data: null, error: null }));
    const deleteLinkTokens = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: 'temporary failure' } })
      .mockResolvedValueOnce({ data: null, error: null });
    const deletePendingActions = vi.fn(async () => ({ data: null, error: null }));

    await expect(cleanupTelegramDisconnect({
      deleteConnection,
      deleteLinkTokens,
      deletePendingActions,
    })).rejects.toThrow('temporary failure');

    await expect(cleanupTelegramDisconnect({
      deleteConnection,
      deleteLinkTokens,
      deletePendingActions,
    })).resolves.toBeUndefined();

    expect(deleteConnection).toHaveBeenCalledTimes(2);
    expect(deleteLinkTokens).toHaveBeenCalledTimes(2);
    expect(deletePendingActions).toHaveBeenCalledOnce();
  });
});
