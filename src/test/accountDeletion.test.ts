import { describe, expect, it, vi } from 'vitest';
import { deleteAccountAndCleanupMedia } from '../../supabase/functions/_shared/accountDeletion';

describe('deleteAccountAndCleanupMedia', () => {
  it('enumerates media, deletes Auth, and only then removes Storage objects', async () => {
    const calls: string[] = [];
    const result = await deleteAccountAndCleanupMedia({
      listUserFiles: async () => { calls.push(calls.includes('auth-delete') ? 'list-after' : 'list-before'); return ['u/a.png', 'u/b.png']; },
      deleteAuthUser: async () => { calls.push('auth-delete'); },
      removeFiles: async (paths) => { calls.push(`storage-delete:${paths.join(',')}`); },
    });

    expect(result).toEqual({ deleted: true, storageCleanupPending: false });
    expect(calls).toEqual(['list-before', 'auth-delete', 'list-after', 'storage-delete:u/a.png,u/b.png']);
  });

  it('does not delete any Storage object when Auth deletion fails', async () => {
    const removeFiles = vi.fn();
    await expect(deleteAccountAndCleanupMedia({
      listUserFiles: async () => ['u/avatar.png'],
      deleteAuthUser: async () => { throw new Error('Auth API unavailable'); },
      removeFiles,
    })).rejects.toThrow('Auth API unavailable');

    expect(removeFiles).not.toHaveBeenCalled();
  });

  it('continues later cleanup batches and reports pending cleanup when a batch fails', async () => {
    const removeFiles = vi.fn()
      .mockRejectedValueOnce(new Error('Storage temporarily unavailable'))
      .mockResolvedValueOnce(undefined);

    const result = await deleteAccountAndCleanupMedia({
      listUserFiles: async () => ['u/1.png', 'u/2.png', 'u/3.png'],
      deleteAuthUser: vi.fn().mockResolvedValue(undefined),
      removeFiles,
      batchSize: 2,
    });

    expect(removeFiles).toHaveBeenNthCalledWith(1, ['u/1.png', 'u/2.png']);
    expect(removeFiles).toHaveBeenNthCalledWith(2, ['u/3.png']);
    expect(result).toEqual({ deleted: true, storageCleanupPending: true });
  });

  it('still cleans preflight files and reports pending cleanup if post-delete enumeration fails', async () => {
    const listUserFiles = vi.fn()
      .mockResolvedValueOnce(['u/preflight.png'])
      .mockRejectedValueOnce(new Error('Storage listing unavailable'));
    const removeFiles = vi.fn().mockResolvedValue(undefined);

    const result = await deleteAccountAndCleanupMedia({
      listUserFiles,
      deleteAuthUser: vi.fn().mockResolvedValue(undefined),
      removeFiles,
    });

    expect(listUserFiles).toHaveBeenCalledTimes(2);
    expect(removeFiles).toHaveBeenCalledWith(['u/preflight.png']);
    expect(result).toEqual({ deleted: true, storageCleanupPending: true });
  });

  it('rejects an invalid cleanup batch size before touching account data', async () => {
    const listUserFiles = vi.fn();
    await expect(deleteAccountAndCleanupMedia({
      listUserFiles,
      deleteAuthUser: vi.fn(),
      removeFiles: vi.fn(),
      batchSize: 0,
    })).rejects.toThrow(/positive integer/i);
    expect(listUserFiles).not.toHaveBeenCalled();
  });
});
