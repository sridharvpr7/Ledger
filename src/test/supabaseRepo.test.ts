import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockFrom, failedTable } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  failedTable: { value: '' },
}));

vi.mock('../lib/supabase', () => ({
  supabase: { from: mockFrom },
}));

import { fetchOrSeedUserDataset } from '../lib/supabaseRepo';

function responseFor(table: string) {
  if (table === failedTable.value) return { data: null, error: { message: `${table} unavailable` } };
  if (table === 'profiles') {
    return {
      data: {
        id: 'user-1', full_name: 'Test User', account_label: 'Personal', appearance: 'dark',
        currency: 'INR', first_day_of_week: 'sunday', startup_screen: 'overview', language: 'English',
      },
      error: null,
    };
  }
  if (table === 'telegram_connections' || table === 'telegram_notification_preferences' || table === 'investment_tracking_settings') {
    return { data: null, error: null };
  }
  return { data: [], error: null };
}

function queryFor(table: string) {
  const query: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'order', 'limit']) {
    query[method] = vi.fn(() => query);
  }
  query.maybeSingle = vi.fn(() => Promise.resolve(responseFor(table)));
  query.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve(responseFor(table)).then(resolve, reject);
  return query;
}

describe('Supabase dataset hydration', () => {
  beforeEach(() => {
    failedTable.value = '';
    mockFrom.mockClear();
    mockFrom.mockImplementation((table: string) => queryFor(table));
  });

  it.each(['goal_transactions', 'loan_transactions', 'subscription_payments', 'recurring_wallet_transfers', 'recurring_wallet_transfer_occurrences'])(
    'does not turn a failed %s read into an empty history', async (table) => {
      failedTable.value = table;
      await expect(fetchOrSeedUserDataset('user-1', 'test@example.com', 'Test User'))
        .rejects.toThrow(`${table} unavailable`);
    },
  );

  it('maps subscription color and falls back to #A791FF for legacy records without color', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'subscriptions') {
        const subQuery: Record<string, unknown> = {};
        for (const method of ['select', 'eq', 'order', 'limit']) {
          subQuery[method] = vi.fn(() => subQuery);
        }
        const rows = [
          {
            id: 'sub-1',
            name: 'iCloud+',
            amount: 219,
            billing_cycle: 'monthly',
            next_renewal_date: '2027-01-15',
            status: 'active',
            icon: 'cloud',
            color: '#44D9AA',
          },
          {
            id: 'sub-legacy',
            name: 'Spotify',
            amount: 119,
            billing_cycle: 'monthly',
            next_renewal_date: '2027-01-20',
            status: 'active',
            icon: 'music',
            color: null,
          },
        ];
        subQuery.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        return subQuery;
      }
      return queryFor(table);
    });

    const dataset = await fetchOrSeedUserDataset('user-1', 'test@example.com', 'Test User');
    expect(dataset.subscriptions).toHaveLength(2);
    expect(dataset.subscriptions[0].color).toBe('#44D9AA');
    expect(dataset.subscriptions[1].color).toBe('#A791FF');
  });

  it('maps durable subscription payment history including reversal state', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'subscription_payments') {
        const query: Record<string, unknown> = {};
        for (const method of ['select', 'eq', 'order', 'limit']) query[method] = vi.fn(() => query);
        query.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve({ data: [{
            id: 'payment-1', subscription_id: 'sub-1', wallet_id: 'wallet-1',
            transaction_id: 'tx-1', amount: '219.00', currency: 'INR',
            paid_at: '2027-01-01T10:00:00.000Z', status: 'reversed',
            reversed_at: '2027-01-01T11:00:00.000Z',
          }], error: null }).then(resolve, reject);
        return query;
      }
      return queryFor(table);
    });

    const dataset = await fetchOrSeedUserDataset('user-payment', 'test@example.com', 'Test User');
    expect(dataset.subscriptionPayments).toEqual([{
      id: 'payment-1', subscriptionId: 'sub-1', walletId: 'wallet-1',
      transactionId: 'tx-1', amount: 219, currency: 'INR',
      paidAt: '2027-01-01T10:00:00.000Z', status: 'reversed',
      reversedAt: '2027-01-01T11:00:00.000Z',
    }]);
  });

  it('maps recurring transfer schedules and occurrence history', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'recurring_wallet_transfers') {
        const query: Record<string, unknown> = {};
        for (const method of ['select', 'eq', 'order', 'limit']) query[method] = vi.fn(() => query);
        query.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve({ data: [{
            id: 'schedule-1', from_wallet_id: 'wallet-a', to_wallet_id: 'wallet-b',
            amount: '500.00', currency: 'INR', timezone: 'Asia/Kolkata', description: 'Monthly savings',
            cadence: 'monthly', start_at: '2027-01-01T09:00:00.000Z',
            next_run_at: '2027-02-01T09:00:00.000Z', end_at: null,
            status: 'active', allow_negative: false,
            created_at: '2027-01-01T08:00:00.000Z', updated_at: '2027-01-01T08:00:00.000Z',
          }], error: null }).then(resolve, reject);
        return query;
      }
      if (table === 'recurring_wallet_transfer_occurrences') {
        const query: Record<string, unknown> = {};
        for (const method of ['select', 'eq', 'order', 'limit']) query[method] = vi.fn(() => query);
        query.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve({ data: [{
            id: 'occurrence-1', schedule_id: 'schedule-1', transaction_id: 'tx-1',
            scheduled_for: '2027-01-01T09:00:00.000Z', amount: '500.00',
            currency: 'INR', status: 'executed', error_message: null,
            retry_after: null, created_at: '2027-01-01T09:00:01.000Z',
          }], error: null }).then(resolve, reject);
        return query;
      }
      return queryFor(table);
    });

    const dataset = await fetchOrSeedUserDataset('user-recurring', 'test@example.com', 'Test User');
    expect(dataset.recurringWalletTransfers).toEqual([{
      id: 'schedule-1', fromWalletId: 'wallet-a', toWalletId: 'wallet-b',
      amount: 500, currency: 'INR', timezone: 'Asia/Kolkata', description: 'Monthly savings',
      cadence: 'monthly', startAt: '2027-01-01T09:00:00.000Z',
      nextRunAt: '2027-02-01T09:00:00.000Z', endAt: undefined,
      status: 'active', allowNegative: false,
      createdAt: '2027-01-01T08:00:00.000Z', updatedAt: '2027-01-01T08:00:00.000Z',
    }]);
    expect(dataset.recurringWalletTransferOccurrences).toEqual([{
      id: 'occurrence-1', scheduleId: 'schedule-1', transactionId: 'tx-1',
      scheduledFor: '2027-01-01T09:00:00.000Z', amount: 500,
      currency: 'INR', status: 'executed', errorMessage: undefined,
      retryAfter: undefined, createdAt: '2027-01-01T09:00:01.000Z',
    }]);
  });

  it('deduplicates concurrent dataset hydration for the same user', async () => {
    const first = fetchOrSeedUserDataset('user-concurrent', 'test@example.com', 'Test User');
    const second = fetchOrSeedUserDataset('user-concurrent', 'test@example.com', 'Test User');

    // Async callers may receive distinct wrapper promises, but only one
    // underlying 27-table read fan-out should start for this user.
    expect(mockFrom).toHaveBeenCalledTimes(27);

    const [firstDataset, secondDataset] = await Promise.all([first, second]);
    expect(secondDataset).toBe(firstDataset);
  });

});
