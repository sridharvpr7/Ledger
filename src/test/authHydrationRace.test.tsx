import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';

const {
  mockGetSession,
  mockGetUser,
  mockSignInWithPassword,
  mockSignUp,
  mockSignOut,
  mockClearPersistedSession,
  mockOnAuthStateChange,
  mockDatasetFetch,
  mockFlushOfflineQueue,
  mockAuthCallback,
  mockCurrentUser,
  mockRealtimeCallbacks,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockGetUser: vi.fn(),
  mockSignInWithPassword: vi.fn(),
  mockSignUp: vi.fn(),
  mockSignOut: vi.fn(),
  mockClearPersistedSession: vi.fn().mockReturnValue(true),
  mockOnAuthStateChange: vi.fn(),
  mockDatasetFetch: vi.fn(),
  mockFlushOfflineQueue: vi.fn().mockResolvedValue(0),
  mockAuthCallback: { current: null as null | ((event: string, session: { user: { id: string; email: string } } | null) => void) },
  mockCurrentUser: { current: null as null | { id: string; email: string } },
  mockRealtimeCallbacks: [] as Array<() => void>,
}));

vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: true,
  clearPersistedSupabaseSession: mockClearPersistedSession,
  supabase: {
    auth: {
      getSession: mockGetSession,
      getUser: mockGetUser,
      signInWithPassword: mockSignInWithPassword,
      signUp: mockSignUp,
      signOut: mockSignOut,
      onAuthStateChange: mockOnAuthStateChange,
    },
    channel: vi.fn(() => {
      const channelInstance = {
        on: vi.fn((_event: string, _filter: unknown, callback: () => void) => {
          mockRealtimeCallbacks.push(callback);
          return channelInstance;
        }),
        subscribe: vi.fn().mockReturnThis(),
      };
      return channelInstance;
    }),
    removeChannel: vi.fn(),
    from: vi.fn(),
  },
}));

vi.mock('../lib/supabaseRepo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/supabaseRepo')>();
  return {
    ...actual,
    fetchOrSeedUserDataset: mockDatasetFetch,
    flushOfflineQueue: mockFlushOfflineQueue,
  };
});

import { LedgerProvider, useLedger } from '../store/LedgerContext';
import { createBlankUserData } from '../data/defaultData';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function ProfileHarness() {
  const { data, refreshFromCloud, signIn, signUp, signOut } = useLedger();
  const { authRestoring, toast } = useLedger();
  return <>
    <div data-testid="profile-id">{data.profile.id}</div>
    <div data-testid="auth-restoring">{String(authRestoring)}</div>
    <div data-testid="toast">{toast?.message ?? ''}</div>
    <button type="button" onClick={() => void refreshFromCloud()}>Refresh cloud</button>
    <button type="button" onClick={() => void signIn('old@example.com', 'password123')}>Sign in old</button>
    <button type="button" onClick={() => void signUp('Old User', 'old@example.com', 'password123')}>Sign up old</button>
    <button type="button" onClick={() => void signOut()}>Sign out</button>
  </>;
}

describe('LedgerContext auth hydration race', () => {
  const oldUser = { id: 'user-old-account', email: 'old@example.com' };
  const currentUser = { id: 'user-current-account', email: 'current@example.com' };

  beforeEach(() => {
    localStorage.clear();
    mockGetSession.mockReset();
    mockGetUser.mockReset();
    mockSignInWithPassword.mockReset();
    mockSignUp.mockReset();
    mockSignOut.mockReset();
    mockClearPersistedSession.mockReset();
    mockClearPersistedSession.mockReturnValue(true);
    mockOnAuthStateChange.mockReset();
    mockDatasetFetch.mockReset();
    mockFlushOfflineQueue.mockReset();
    mockFlushOfflineQueue.mockResolvedValue(0);
    mockAuthCallback.current = null;
    mockRealtimeCallbacks.length = 0;
    mockCurrentUser.current = oldUser;

    mockGetSession.mockResolvedValue({ data: { session: { user: oldUser } } });
    mockGetUser.mockImplementation(async () => ({
      data: { user: mockCurrentUser.current },
    }));
    mockOnAuthStateChange.mockImplementation((callback) => {
      mockAuthCallback.current = callback;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
  });

  it('falls back to local sign-out and clears the workspace when global revocation fails', async () => {
    mockDatasetFetch.mockResolvedValue(createBlankUserData(oldUser));
    mockSignOut
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValueOnce({ error: null });

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent(oldUser.id);
    });

    await act(async () => {
      screen.getByRole('button', { name: 'Sign out' }).click();
    });

    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent('local-user');
      expect(screen.getByTestId('toast')).toHaveTextContent(
        'Signed out on this device. Server session revocation could not be confirmed.',
      );
    });
    expect(mockSignOut).toHaveBeenNthCalledWith(1);
    expect(mockSignOut).toHaveBeenNthCalledWith(2, { scope: 'local' });
  });

  it('removes the persisted Supabase token if both SDK sign-out attempts fail', async () => {
    mockDatasetFetch.mockResolvedValue(createBlankUserData(oldUser));
    mockSignOut
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockRejectedValueOnce(new Error('local storage unavailable'));
    mockClearPersistedSession.mockReturnValue(true);
    render(<LedgerProvider><ProfileHarness /></LedgerProvider>);
    await waitFor(() => expect(screen.getByTestId('profile-id')).toHaveTextContent(oldUser.id));
    await act(async () => { screen.getByRole('button', { name: 'Sign out' }).click(); });
    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent('local-user');
      expect(screen.getByTestId('toast')).toHaveTextContent(
        'Signed out on this device. Server session revocation could not be confirmed.',
      );
    });
    expect(mockClearPersistedSession).toHaveBeenCalledOnce();
  });

  it('warns when both SDK sign-out and persisted-token cleanup fail', async () => {
    mockDatasetFetch.mockResolvedValue(createBlankUserData(oldUser));
    mockSignOut
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockRejectedValueOnce(new Error('local storage unavailable'));
    mockClearPersistedSession.mockReturnValue(false);
    render(<LedgerProvider><ProfileHarness /></LedgerProvider>);
    await waitFor(() => expect(screen.getByTestId('profile-id')).toHaveTextContent(oldUser.id));
    await act(async () => { screen.getByRole('button', { name: 'Sign out' }).click(); });
    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent('local-user');
      expect(screen.getByTestId('toast')).toHaveTextContent(
        'Workspace cleared, but the saved sign-in could not be removed.',
      );
    });
    expect(mockClearPersistedSession).toHaveBeenCalledOnce();
  });

  it('ignores an in-flight Realtime refresh after switching to another account', async () => {
    const staleRefresh = deferred<ReturnType<typeof createBlankUserData>>();
    let oldUserFetches = 0;
    mockDatasetFetch.mockImplementation((userId: string, email: string) => {
      if (userId === oldUser.id) {
        oldUserFetches += 1;
        return oldUserFetches === 1
          ? Promise.resolve(createBlankUserData({ ...oldUser, email }))
          : staleRefresh.promise;
      }
      if (userId === currentUser.id) {
        return Promise.resolve(createBlankUserData({ ...currentUser, email }));
      }
      throw new Error(`Unexpected user refresh: ${userId}`);
    });

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent(oldUser.id);
      expect(mockRealtimeCallbacks.length).toBeGreaterThan(0);
    });

    const oldAccountRealtimeCallback = mockRealtimeCallbacks[0];
    await act(async () => {
      oldAccountRealtimeCallback();
    });

    await waitFor(() => {
      expect(mockDatasetFetch).toHaveBeenCalledTimes(2);
    }, { timeout: 1500 });

    mockCurrentUser.current = currentUser;
    await act(async () => {
      mockAuthCallback.current?.('SIGNED_IN', { user: currentUser });
    });

    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
    });

    await act(async () => {
      staleRefresh.resolve(createBlankUserData(oldUser));
      await staleRefresh.promise;
    });

    expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
  });

  it('ignores a manual cloud refresh that resolves after an account switch', async () => {
    const staleRefresh = deferred<ReturnType<typeof createBlankUserData>>();
    let oldUserFetches = 0;
    mockDatasetFetch.mockImplementation((userId: string, email: string) => {
      if (userId === oldUser.id) {
        oldUserFetches += 1;
        return oldUserFetches === 1
          ? Promise.resolve(createBlankUserData({ ...oldUser, email }))
          : staleRefresh.promise;
      }
      if (userId === currentUser.id) {
        return Promise.resolve(createBlankUserData({ ...currentUser, email }));
      }
      throw new Error(`Unexpected user refresh: ${userId}`);
    });

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent(oldUser.id);
    });

    await act(async () => {
      screen.getByRole('button', { name: 'Refresh cloud' }).click();
    });
    await waitFor(() => {
      expect(mockDatasetFetch).toHaveBeenCalledTimes(2);
    });

    mockCurrentUser.current = currentUser;
    await act(async () => {
      mockAuthCallback.current?.('SIGNED_IN', { user: currentUser });
    });
    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
    });

    await act(async () => {
      staleRefresh.resolve(createBlankUserData(oldUser));
      await staleRefresh.promise;
    });

    expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
  });

  it('clears auth restoration and reports a recoverable error when initial session lookup rejects', async () => {
    mockGetSession.mockRejectedValueOnce(new Error('temporary auth lookup failure'));

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-restoring')).toHaveTextContent('false');
      expect(screen.getByTestId('toast')).toHaveTextContent(
        'Could not restore your session. Please sign in again.',
      );
    });
    expect(mockDatasetFetch).not.toHaveBeenCalled();
  });

  it('does not apply remote or cached data when active-session verification rejects', async () => {
    mockGetUser.mockRejectedValue(new Error('temporary identity verification failure'));
    mockDatasetFetch.mockResolvedValue(createBlankUserData(oldUser));

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-restoring')).toHaveTextContent('false');
    });

    // Remote hydration may finish, but failed identity verification must prevent
    // both remote and cached workspace data from being applied.
    expect(mockDatasetFetch).toHaveBeenCalledWith(oldUser.id, oldUser.email, 'User');
    expect(screen.getByTestId('toast')).toBeEmptyDOMElement();
    expect(screen.getByTestId('profile-id')).toHaveTextContent('demo-user');
  });

  it('ignores a rejected initial session lookup after a newer sign-in event', async () => {
    const initialSession = deferred<{ data: { session: { user: typeof currentUser } } }>();
    mockGetSession.mockReturnValueOnce(initialSession.promise);
    mockDatasetFetch.mockResolvedValue(createBlankUserData(currentUser));

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    mockCurrentUser.current = currentUser;
    await act(async () => {
      mockAuthCallback.current?.('SIGNED_IN', { user: currentUser });
    });

    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
      expect(screen.getByTestId('auth-restoring')).toHaveTextContent('false');
    });

    await act(async () => {
      initialSession.reject(new Error('stale initial lookup failure'));
      await initialSession.promise.catch(() => undefined);
    });

    expect(screen.getByTestId('toast')).toBeEmptyDOMElement();
    expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
  });

  it('stops stale hydration after its offline queue flush fails', async () => {
    const oldFlush = deferred<number>();
    mockFlushOfflineQueue.mockImplementation((userId: string) =>
      userId === oldUser.id ? oldFlush.promise : Promise.resolve(0),
    );
    mockDatasetFetch.mockImplementation(async (userId: string, email: string) => {
      if (userId !== currentUser.id) throw new Error(`Unexpected stale hydration: ${userId}`);
      return createBlankUserData({ ...currentUser, email });
    });

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    await waitFor(() => {
      expect(mockFlushOfflineQueue).toHaveBeenCalledWith(oldUser.id);
    });

    mockCurrentUser.current = currentUser;
    await act(async () => {
      mockAuthCallback.current?.('SIGNED_IN', { user: currentUser });
    });

    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
    });

    await act(async () => {
      oldFlush.resolve(Promise.reject(new Error('old session queue failed')) as never);
      await oldFlush.promise.catch(() => undefined);
    });

    expect(mockDatasetFetch).toHaveBeenCalledTimes(1);
    expect(mockDatasetFetch).toHaveBeenCalledWith(currentUser.id, currentUser.email, 'User');
    expect(screen.getByTestId('toast')).toBeEmptyDOMElement();
    expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
  });

  it('does not let an older account hydration overwrite the newly signed-in account', async () => {
    const oldHydration = deferred<ReturnType<typeof createBlankUserData>>();
    const currentHydration = deferred<ReturnType<typeof createBlankUserData>>();

    mockDatasetFetch.mockImplementation((userId: string) => {
      if (userId === oldUser.id) return oldHydration.promise;
      if (userId === currentUser.id) return currentHydration.promise;
      throw new Error(`Unexpected user hydration: ${userId}`);
    });

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    await waitFor(() => {
      expect(mockDatasetFetch).toHaveBeenCalledWith(oldUser.id, oldUser.email, 'User');
    });

    mockCurrentUser.current = currentUser;
    await act(async () => {
      mockAuthCallback.current?.('SIGNED_IN', { user: currentUser });
    });

    await waitFor(() => {
      expect(mockDatasetFetch).toHaveBeenCalledWith(currentUser.id, currentUser.email, 'User');
    });

    const currentDataset = createBlankUserData(currentUser);
    currentHydration.resolve(currentDataset);
    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
    });

    await act(async () => {
      oldHydration.resolve(createBlankUserData(oldUser));
      await oldHydration.promise;
    });
    expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
  });

  it('keeps auth restoration active until the newest account hydration finishes', async () => {
    const oldHydration = deferred<ReturnType<typeof createBlankUserData>>();
    const currentHydration = deferred<ReturnType<typeof createBlankUserData>>();
    mockDatasetFetch.mockImplementation((userId: string) => {
      if (userId === oldUser.id) return oldHydration.promise;
      if (userId === currentUser.id) return currentHydration.promise;
      throw new Error(`Unexpected user hydration: ${userId}`);
    });

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    await waitFor(() => {
      expect(mockDatasetFetch).toHaveBeenCalledWith(oldUser.id, oldUser.email, 'User');
    });
    mockCurrentUser.current = currentUser;
    await act(async () => {
      mockAuthCallback.current?.('SIGNED_IN', { user: currentUser });
    });
    await waitFor(() => {
      expect(mockDatasetFetch).toHaveBeenCalledWith(currentUser.id, currentUser.email, 'User');
    });

    await act(async () => {
      oldHydration.resolve(createBlankUserData(oldUser));
      await oldHydration.promise;
    });
    expect(screen.getByTestId('auth-restoring')).toHaveTextContent('true');

    await act(async () => {
      currentHydration.resolve(createBlankUserData(currentUser));
      await currentHydration.promise;
    });
    await waitFor(() => {
      expect(screen.getByTestId('auth-restoring')).toHaveTextContent('false');
      expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
    });
  });

  it('does not suppress initial hydration for an auth notification it does not handle', async () => {
    const initialSession = deferred<{ data: { session: { user: typeof oldUser } } }>();
    mockGetSession.mockReturnValue(initialSession.promise);
    mockDatasetFetch.mockImplementation(async (userId: string, email: string) => {
      if (userId !== oldUser.id) throw new Error(`Unexpected user hydration: ${userId}`);
      return createBlankUserData({ ...oldUser, email });
    });

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    await act(async () => {
      mockAuthCallback.current?.('USER_UPDATED', { user: oldUser });
      initialSession.resolve({ data: { session: { user: oldUser } } });
      await initialSession.promise;
    });

    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent(oldUser.id);
      expect(screen.getByTestId('auth-restoring')).toHaveTextContent('false');
    });
    expect(mockDatasetFetch).toHaveBeenCalledTimes(1);
  });

  it('allows the initial session snapshot event without suppressing initial hydration', async () => {
    const initialSession = deferred<{ data: { session: { user: typeof oldUser } } }>();
    mockGetSession.mockReturnValue(initialSession.promise);
    mockDatasetFetch.mockImplementation(async (userId: string, email: string) => {
      if (userId !== oldUser.id) throw new Error(`Unexpected user hydration: ${userId}`);
      return createBlankUserData({ ...oldUser, email });
    });

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    await act(async () => {
      mockAuthCallback.current?.('INITIAL_SESSION', { user: oldUser });
      initialSession.resolve({ data: { session: { user: oldUser } } });
      await initialSession.promise;
    });

    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent(oldUser.id);
    });
    expect(mockDatasetFetch).toHaveBeenCalledTimes(1);
  });

  it('ignores an initial session snapshot that resolves after a newer auth event', async () => {
    const initialSession = deferred<{ data: { session: { user: typeof oldUser } } }>();
    mockGetSession.mockReturnValue(initialSession.promise);
    mockDatasetFetch.mockImplementation(async (userId: string, email: string) => {
      if (userId !== currentUser.id) throw new Error(`Unexpected stale hydration: ${userId}`);
      return createBlankUserData({ ...currentUser, email });
    });

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    mockCurrentUser.current = currentUser;
    await act(async () => {
      mockAuthCallback.current?.('SIGNED_IN', { user: currentUser });
    });

    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
    });

    await act(async () => {
      initialSession.resolve({ data: { session: { user: oldUser } } });
      await initialSession.promise;
    });

    expect(mockDatasetFetch).toHaveBeenCalledTimes(1);
    expect(mockDatasetFetch).toHaveBeenCalledWith(currentUser.id, currentUser.email, 'User');
    expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
  });

  it('does not hydrate a stale initial session when sign-out happens before getSession resolves', async () => {
    const initialSession = deferred<{ data: { session: { user: typeof oldUser } } }>();
    mockGetSession.mockReturnValue(initialSession.promise);

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    await act(async () => {
      mockAuthCallback.current?.('SIGNED_OUT', null);
    });
    expect(screen.getByTestId('auth-restoring')).toHaveTextContent('false');

    await act(async () => {
      initialSession.resolve({ data: { session: { user: oldUser } } });
      await initialSession.promise;
    });

    expect(mockDatasetFetch).not.toHaveBeenCalled();
    expect(screen.getByTestId('profile-id')).toHaveTextContent('local-user');
    expect(screen.getByTestId('auth-restoring')).toHaveTextContent('false');
  });

  it('does not restore a stale account after sign-out while hydration is pending', async () => {
    const oldHydration = deferred<ReturnType<typeof createBlankUserData>>();
    mockDatasetFetch.mockReturnValue(oldHydration.promise);

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    await waitFor(() => {
      expect(mockDatasetFetch).toHaveBeenCalledWith(oldUser.id, oldUser.email, 'User');
    });

    await act(async () => {
      mockAuthCallback.current?.('SIGNED_OUT', null);
    });
    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent('local-user');
    });

    await act(async () => {
      oldHydration.resolve(createBlankUserData(oldUser));
      await oldHydration.promise;
    });
    expect(screen.getByTestId('profile-id')).toHaveTextContent('local-user');
  });

  it('ignores a reconnect refresh that resolves after an account switch', async () => {
    const staleRefresh = deferred<ReturnType<typeof createBlankUserData>>();
    let oldUserFetches = 0;
    mockDatasetFetch.mockImplementation((userId: string, email: string) => {
      if (userId === oldUser.id) {
        oldUserFetches += 1;
        return oldUserFetches === 1
          ? Promise.resolve(createBlankUserData({ ...oldUser, email }))
          : staleRefresh.promise;
      }
      if (userId === currentUser.id) {
        return Promise.resolve(createBlankUserData({ ...currentUser, email }));
      }
      throw new Error(`Unexpected user refresh: ${userId}`);
    });

    render(
      <LedgerProvider>
        <ProfileHarness />
      </LedgerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent(oldUser.id);
      expect(screen.getByTestId('auth-restoring')).toHaveTextContent('false');
    });

    // Wait for the post-hydration online listener to be installed before
    // simulating reconnection; otherwise the event can race the effect setup.
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => {
      expect(mockDatasetFetch).toHaveBeenCalledTimes(2);
    });

    mockCurrentUser.current = currentUser;
    await act(async () => {
      mockAuthCallback.current?.('SIGNED_IN', { user: currentUser });
    });
    await waitFor(() => {
      expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
    });

    await act(async () => {
      staleRefresh.resolve(createBlankUserData(oldUser));
      await staleRefresh.promise;
    });

    expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
  });

  it('ignores a sign-in dataset fetch after the active account switches', async () => {
    const staleFetch = deferred<ReturnType<typeof createBlankUserData>>();
    let oldFetches = 0;
    mockDatasetFetch.mockImplementation((userId: string, email: string) => {
      if (userId === oldUser.id) {
        oldFetches += 1;
        return oldFetches === 1 ? Promise.resolve(createBlankUserData({ ...oldUser, email })) : staleFetch.promise;
      }
      if (userId === currentUser.id) return Promise.resolve(createBlankUserData({ ...currentUser, email }));
      throw new Error('Unexpected user: ' + userId);
    });
    mockSignInWithPassword.mockResolvedValue({ data: { user: oldUser }, error: null });
    render(<LedgerProvider><ProfileHarness /></LedgerProvider>);
    await waitFor(() => expect(screen.getByTestId('profile-id')).toHaveTextContent(oldUser.id));
    await act(async () => { screen.getByRole('button', { name: 'Sign in old' }).click(); });
    await waitFor(() => expect(mockDatasetFetch).toHaveBeenCalledTimes(2));
    mockCurrentUser.current = currentUser;
    await act(async () => { mockAuthCallback.current?.('SIGNED_IN', { user: currentUser }); });
    await waitFor(() => expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id));
    await act(async () => { staleFetch.resolve(createBlankUserData(oldUser)); await staleFetch.promise; });
    expect(screen.getByTestId('profile-id')).toHaveTextContent(currentUser.id);
  });
});
