import { beforeEach, describe, expect, it, vi } from 'vitest';
import { enqueueOfflineMutation, loadOfflineQueue, type OfflineMutation } from '../lib/syncEngine';

const { upsert, rpc, insert, invoke } = vi.hoisted(() => ({ upsert: vi.fn(), rpc: vi.fn(), insert: vi.fn(), invoke: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { from: () => ({ upsert, insert }), rpc, functions: { invoke } } }));
import { flushOfflineQueue } from '../lib/supabaseRepo';

const item = (id: string): OfflineMutation => ({
  id, table: 'transactions', operation: 'upsert', payload: { id }, queuedAt: '2026-01-01',
});

describe('offline flush', () => {
  beforeEach(() => { localStorage.clear(); upsert.mockReset(); rpc.mockReset(); insert.mockReset(); invoke.mockReset(); });

  it('retries the same atomic ledger operation after a failed response', async () => {
    const operation: OfflineMutation = { ...item('op'), table: 'ledger_transaction',
      payload: { id: 'transaction-id', amount: 12.34 } };
    rpc.mockResolvedValueOnce({ error: { message: 'timeout' } }).mockResolvedValueOnce({ error: null });
    enqueueOfflineMutation('user', operation);
    await expect(flushOfflineQueue('user')).rejects.toThrow('timeout');
    expect(await flushOfflineQueue('user')).toBe(1);
    expect(rpc).toHaveBeenNthCalledWith(1, 'apply_ledger_transaction', {
      p_transaction: operation.payload, p_delete: false,
    });
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
    expect(loadOfflineQueue('user')).toEqual([]);
  });

  it('treats a duplicate notification insert as an already-synced idempotent retry', async () => {
    const notification: OfflineMutation = {
      id: 'notification-op', table: 'notifications', operation: 'insert',
      payload: { id: 'notification-id', user_id: 'user', dedupe_key: 'transaction-created-tx-1' },
      queuedAt: '2027-01-01T00:00:00.000Z',
    };
    insert.mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate key value violates unique constraint' } });
    enqueueOfflineMutation('user', notification);
    expect(await flushOfflineQueue('user')).toBe(1);
    expect(insert).toHaveBeenCalledWith(notification.payload);
    expect(loadOfflineQueue('user')).toEqual([]);
  });

  it('flushes queued push delivery after the notification row is persisted', async () => {
    const pushPayload = {
      userId: 'user', notificationId: 'notification-id',
      title: 'Payment recorded', body: '500 INR paid.',
      actionRoute: 'transactions',
    };
    invoke.mockResolvedValueOnce({ data: { sent: 1, failed: 0 }, error: null });
    enqueueOfflineMutation('user', {
      id: 'push-op', table: 'push_notification', operation: 'upsert',
      payload: pushPayload, queuedAt: '2027-01-01T00:00:00.000Z',
    });
    expect(await flushOfflineQueue('user')).toBe(1);
    expect(invoke).toHaveBeenCalledWith('send-push', { body: pushPayload });
    expect(loadOfflineQueue('user')).toEqual([]);
  });

  it('does not let a failed push attempt block later financial queue writes', async () => {
    invoke.mockResolvedValueOnce({ data: null, error: { message: 'Push endpoint temporarily unavailable' } });
    rpc.mockResolvedValueOnce({ error: null });
    enqueueOfflineMutation('user', {
      id: 'push-op-failed', table: 'push_notification', operation: 'upsert',
      payload: { userId: 'user', notificationId: 'n-1', title: 'Test', body: 'Test' },
      queuedAt: '2027-01-01T00:00:00.000Z',
    });
    enqueueOfflineMutation('user', {
      id: 'financial-op-after-push', table: 'ledger_transaction', operation: 'upsert',
      payload: { id: 'tx-1', user_id: 'user', type: 'expense', amount: 10 },
      queuedAt: '2027-01-01T00:00:01.000Z',
    });

    expect(await flushOfflineQueue('user')).toBe(2);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('apply_ledger_transaction', expect.any(Object));
    expect(loadOfflineQueue('user')).toEqual([]);
  });

  it('retains a payment until its atomic RPC succeeds', async () => {
    const payment: OfflineMutation = { ...item('payment'), table: 'financial_payment',
      payload: { id: 'tx', kind: 'loan', record_id: 'loan', transaction: { id: 'tx', amount: 10 } } };
    rpc.mockResolvedValueOnce({ error: { message: 'conflict' } }).mockResolvedValueOnce({ error: null });
    enqueueOfflineMutation('user', payment);
    await expect(flushOfflineQueue('user')).rejects.toThrow('conflict');
    expect(loadOfflineQueue('user')).toEqual([payment]);
    await flushOfflineQueue('user');
    expect(rpc).toHaveBeenCalledWith('apply_financial_payment', {
      p_kind: 'loan', p_record_id: 'loan', p_transaction: payment.payload.transaction, p_loan_history: null,
    });
    expect(loadOfflineQueue('user')).toEqual([]);
  });

  it('retains legacy financial writes for reconciliation instead of replaying them', async () => {
    const legacy = item('legacy');
    localStorage.setItem('expensa_offline_queue_v1_user', JSON.stringify([legacy]));
    await expect(flushOfflineQueue('user')).rejects.toThrow('Legacy financial changes');
    expect(loadOfflineQueue('user')).toEqual([legacy]);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('serializes flushes and sends mutations added during an in-flight request', async () => {
    let finish!: (value: { error: null }) => void;
    upsert.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce({ error: null });
    enqueueOfflineMutation('user', item('first'));
    const first = flushOfflineQueue('user');
    expect(flushOfflineQueue('user')).toBe(first);
    enqueueOfflineMutation('user', item('second'));
    finish({ error: null });
    expect(await first).toBe(2);
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(loadOfflineQueue('user')).toEqual([]);
  });

  it('retains failed and subsequent writes for retry', async () => {
    upsert.mockResolvedValueOnce({ error: { message: 'offline' } });
    enqueueOfflineMutation('user', item('first'));
    enqueueOfflineMutation('user', item('second'));
    await expect(flushOfflineQueue('user')).rejects.toThrow('offline');
    expect(loadOfflineQueue('user').map(m => m.id)).toEqual(['first', 'second']);
  });

  it('retains the same operation after a simulated lost response', async () => {
    const committed = new Map<string, unknown>();
    upsert.mockImplementationOnce(async (row: { id: string }) => {
      committed.set(row.id, row);
      throw new Error('response timed out');
    }).mockImplementationOnce(async (row: { id: string }) => {
      committed.set(row.id, row);
      return { error: null };
    });
    enqueueOfflineMutation('user', item('stable-id'));
    await expect(flushOfflineQueue('user')).rejects.toThrow('response timed out');
    expect(loadOfflineQueue('user').map(m => m.id)).toEqual(['stable-id']);
    expect(await flushOfflineQueue('user')).toBe(1);
    expect(committed.size).toBe(1);
    expect(loadOfflineQueue('user')).toEqual([]);
  });

  it('retains an operation with missing update conditions', async () => {
    enqueueOfflineMutation('user', { ...item('invalid'), operation: 'update' });
    await expect(flushOfflineQueue('user')).rejects.toThrow('Invalid queued operation');
    expect(loadOfflineQueue('user').map(m => m.id)).toEqual(['invalid']);
  });
});
