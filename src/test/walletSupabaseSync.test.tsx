import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';

const {
  mockUpdateEqCalls,
  mockMaybeSingle,
  mockGetSession,
  mockGetUser,
  mockOnAuthStateChange,
  mockDatasetFetch,
} = vi.hoisted(() => ({
  mockUpdateEqCalls: [] as Array<[string, unknown]>,
  mockMaybeSingle: vi.fn(),
  mockGetSession: vi.fn(),
  mockGetUser: vi.fn(),
  mockOnAuthStateChange: vi.fn(),
  mockDatasetFetch: vi.fn(),
}));

vi.mock('../lib/supabase', () => {
  const walletUpdateBuilder = {
    update: vi.fn(() => walletUpdateBuilder),
    eq: vi.fn((col: string, val: unknown) => {
      mockUpdateEqCalls.push([col, val]);
      return walletUpdateBuilder;
    }),
    select: vi.fn(() => walletUpdateBuilder),
    maybeSingle: mockMaybeSingle,
  };

  return {
    isSupabaseConfigured: true,
    supabase: {
      auth: {
        getSession: mockGetSession,
        getUser: mockGetUser,
        onAuthStateChange: mockOnAuthStateChange,
      },
      channel: vi.fn(() => ({
        on: vi.fn().mockReturnThis(),
        subscribe: vi.fn().mockReturnThis(),
      })),
      removeChannel: vi.fn(),
      from: vi.fn((table: string) => {
        if (table === 'wallets') return walletUpdateBuilder;
        return walletUpdateBuilder;
      }),
    },
  };
});

vi.mock('../lib/supabaseRepo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/supabaseRepo')>();
  return {
    ...actual,
    fetchOrSeedUserDataset: mockDatasetFetch,
    flushOfflineQueue: vi.fn().mockResolvedValue(0),
  };
});

import { LedgerProvider, useLedger } from '../store/LedgerContext';
import { createBlankUserData } from '../data/defaultData';
import type { Wallet } from '../types/ledger';

describe('LedgerContext updateWallet Supabase Authorization & Refresh', () => {
  const ownerId = 'user-owner-123';
  const walletId = 'wal-owner-1';

  const initialWallet: Wallet = {
    id: walletId,
    name: 'Primary Bank',
    type: 'bank',
    currency: 'INR',
    balance: 10000,
    color: '#A791FF',
    icon: 'landmark',
    sortOrder: 1,
  };

  beforeEach(() => {
    localStorage.clear();
    mockUpdateEqCalls.length = 0;
    mockMaybeSingle.mockReset();
    mockDatasetFetch.mockReset();

    const dataset = createBlankUserData({ id: ownerId, email: 'owner@example.com' });
    dataset.wallets = [initialWallet];
    dataset.transactions = [
      {
        id: 'tx-1',
        type: 'expense',
        amount: 500,
        description: 'Coffee',
        walletId,
        occurredAt: '2026-12-25T10:00:00.000Z',
      },
    ];

    mockDatasetFetch.mockResolvedValue(dataset);
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: ownerId, email: 'owner@example.com' } } },
    });
    mockGetUser.mockResolvedValue({
      data: { user: { id: ownerId, email: 'owner@example.com' } },
    });
    mockOnAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });
  });

  function makeHarness(targetWallet: Wallet) {
    return function Harness() {
      const ctx = useLedger();
      const [lastResult, setLastResult] = useState<string>('idle');
      return (
        <div>
          <div data-testid="wallet-name">{ctx.data.wallets[0]?.name}</div>
          <div data-testid="tx-wallet">{ctx.data.transactions[0]?.walletId}</div>
          <div data-testid="last-result">{lastResult}</div>
          <button
            type="button"
            onClick={async () => {
              const res = await ctx.updateWallet(targetWallet);
              setLastResult(res.error ? `err:${res.error}` : 'ok');
            }}
          >
            Trigger Update
          </button>
        </div>
      );
    };
  }

  it('rejects foreign or unauthorized Supabase wallet update without mutating state', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    const ForeignHarness = makeHarness({
      ...initialWallet,
      id: 'foreign-wallet-999',
      name: 'Hijacked',
    });

    const { unmount } = render(
      <LedgerProvider>
        <ForeignHarness />
      </LedgerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('wallet-name')).toHaveTextContent('Primary Bank');
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Trigger Update' }));
    });
    await waitFor(() => {
      expect(screen.getByTestId('last-result').textContent).toMatch(/^err:.*not found/i);
    });
    unmount();

    const RlsHarness = makeHarness({
      ...initialWallet,
      name: 'Should Not Apply',
    });
    render(
      <LedgerProvider>
        <RlsHarness />
      </LedgerProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('wallet-name')).toHaveTextContent('Primary Bank');
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Trigger Update' }));
    });
    await waitFor(() => {
      expect(screen.getByTestId('last-result').textContent).toMatch(/^err:/);
    });

    expect(mockUpdateEqCalls).toContainEqual(['id', walletId]);
    expect(mockUpdateEqCalls).toContainEqual(['user_id', ownerId]);
    expect(screen.getByTestId('wallet-name')).toHaveTextContent('Primary Bank');
  });

  it('updates owned wallet via Supabase, preserves id/transactions, and refreshes cloud dataset', async () => {
    const updatedRow = {
      id: walletId,
      name: 'Salary Bank',
      type: 'savings',
      currency: 'INR',
      balance: 10000,
      color: '#5B9BFF',
      icon: 'shield',
      sort_order: 1,
    };
    mockMaybeSingle.mockResolvedValueOnce({ data: updatedRow, error: null });

    const initialDataset = createBlankUserData({ id: ownerId, email: 'owner@example.com' });
    initialDataset.wallets = [initialWallet];
    initialDataset.transactions = [
      {
        id: 'tx-1',
        type: 'expense',
        amount: 500,
        description: 'Coffee',
        walletId,
        occurredAt: '2026-12-25T10:00:00.000Z',
      },
    ];

    const refreshedDataset = createBlankUserData({ id: ownerId, email: 'owner@example.com' });
    refreshedDataset.wallets = [
      {
        id: walletId,
        name: 'Salary Bank',
        type: 'savings',
        currency: 'INR',
        balance: 10000,
        color: '#5B9BFF',
        icon: 'shield',
        sortOrder: 1,
      },
    ];
    refreshedDataset.transactions = [...initialDataset.transactions];

    mockDatasetFetch
      .mockResolvedValueOnce(initialDataset)
      .mockResolvedValueOnce(refreshedDataset);

    const Harness = makeHarness({
      ...initialWallet,
      name: '  Salary Bank  ',
      type: 'savings',
      color: '#5B9BFF',
      icon: 'shield',
    });

    render(
      <LedgerProvider>
        <Harness />
      </LedgerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('wallet-name')).toHaveTextContent('Primary Bank');
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Trigger Update' }));
    });

    await waitFor(() => {
      expect(screen.getByTestId('last-result')).toHaveTextContent('ok');
    });
    expect(screen.getByTestId('wallet-name')).toHaveTextContent('Salary Bank');
    expect(screen.getByTestId('tx-wallet')).toHaveTextContent(walletId);
    expect(mockUpdateEqCalls).toContainEqual(['id', walletId]);
    expect(mockUpdateEqCalls).toContainEqual(['user_id', ownerId]);
  });
});
