import { afterEach, describe, expect, it, vi } from 'vitest';

describe('clearPersistedSupabaseSession', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it('removes only the default token for the configured Supabase project', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://expensa-test.supabase.co');
    vi.resetModules();
    const { clearPersistedSupabaseSession } = await import('../lib/supabase');

    localStorage.setItem('sb-expensa-test-auth-token', 'session-token');
    localStorage.setItem('sb-another-project-auth-token', 'other-session');

    expect(clearPersistedSupabaseSession()).toBe(true);
    expect(localStorage.getItem('sb-expensa-test-auth-token')).toBeNull();
    expect(localStorage.getItem('sb-another-project-auth-token')).toBe('other-session');
  });

  it('reports failure when localStorage cannot remove the token', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://expensa-test.supabase.co');
    vi.resetModules();
    const { clearPersistedSupabaseSession } = await import('../lib/supabase');
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('storage unavailable');
    });

    expect(clearPersistedSupabaseSession()).toBe(false);
  });
});
