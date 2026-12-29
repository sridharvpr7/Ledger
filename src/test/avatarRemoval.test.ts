import { describe, expect, it, vi } from 'vitest';
import { removeAvatarForCurrentUser } from '../lib/avatarRemoval';

describe('removeAvatarForCurrentUser', () => {
  it('does not change the profile or delete media when the active account differs', async () => {
    const updateProfile = vi.fn();
    const deleteMedia = vi.fn().mockResolvedValue(true);

    const result = await removeAvatarForCurrentUser({
      getAuthenticatedUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'active-account' } },
        error: null,
      }),
      profileUserId: 'stale-profile-account',
      avatarUrl: 'https://storage.example/expensa-media/stale/avatar.jpg',
      persistProfile: vi.fn().mockResolvedValue(true),
      updateProfile,
      deleteMedia,
    });

    expect(result).toBe('account-mismatch');
    expect(updateProfile).not.toHaveBeenCalled();
    expect(deleteMedia).not.toHaveBeenCalled();
  });

  it('does not change the profile when authentication lookup fails', async () => {
    const updateProfile = vi.fn();
    const deleteMedia = vi.fn().mockResolvedValue(true);

    const result = await removeAvatarForCurrentUser({
      getAuthenticatedUser: vi.fn().mockResolvedValue({
        data: { user: null },
        error: new Error('session unavailable'),
      }),
      profileUserId: 'profile-account',
      avatarUrl: 'https://storage.example/expensa-media/profile/avatar.jpg',
      persistProfile: vi.fn().mockResolvedValue(true),
      updateProfile,
      deleteMedia,
    });

    expect(result).toBe('account-mismatch');
    expect(updateProfile).not.toHaveBeenCalled();
    expect(deleteMedia).not.toHaveBeenCalled();
  });

  it('persists the cleared profile reference before deleting matching media', async () => {
    const calls: string[] = [];
    const updateProfile = vi.fn(() => calls.push('profile'));
    const deleteMedia = vi.fn(async () => { calls.push('media'); return true; });

    const result = await removeAvatarForCurrentUser({
      getAuthenticatedUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'matching-account' } },
        error: null,
      }),
      profileUserId: 'matching-account',
      avatarUrl: 'https://storage.example/expensa-media/matching/avatar.jpg',
      persistProfile: vi.fn(async () => { calls.push('persist-profile'); return true; }),
      updateProfile,
      deleteMedia,
    });

    expect(result).toBe('removed');
    expect(updateProfile).toHaveBeenCalledWith({ avatarUrl: null });
    expect(deleteMedia).toHaveBeenCalledWith('https://storage.example/expensa-media/matching/avatar.jpg');
    expect(calls).toEqual(['persist-profile', 'profile', 'media']);
  });

  it('does not delete the object when clearing the profile reference fails', async () => {
    const updateProfile = vi.fn();
    const deleteMedia = vi.fn().mockResolvedValue(true);

    const result = await removeAvatarForCurrentUser({
      getAuthenticatedUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'matching-account' } },
        error: null,
      }),
      profileUserId: 'matching-account',
      avatarUrl: 'https://storage.example/expensa-media/matching/avatar.jpg',
      persistProfile: vi.fn().mockResolvedValue(false),
      updateProfile,
      deleteMedia,
    });

    expect(result).toBe('profile-error');
    expect(deleteMedia).not.toHaveBeenCalled();
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it('clears the profile reference before reporting a Storage cleanup failure', async () => {
    const calls: string[] = [];
    const updateProfile = vi.fn(() => calls.push('local-profile'));
    const persistProfile = vi.fn(async () => { calls.push('persist-profile'); return true; });
    const deleteMedia = vi.fn(async () => { calls.push('delete-media'); return false; });

    const result = await removeAvatarForCurrentUser({
      getAuthenticatedUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'matching-account' } },
        error: null,
      }),
      profileUserId: 'matching-account',
      avatarUrl: 'https://storage.example/expensa-media/matching/avatar.jpg',
      persistProfile,
      updateProfile,
      deleteMedia,
    });

    expect(result).toBe('storage-error');
    expect(calls).toEqual(['persist-profile', 'local-profile', 'delete-media']);
  });

  it('clears the profile reference even when Storage deletion fails', async () => {
    const updateProfile = vi.fn();
    const persistProfile = vi.fn().mockResolvedValue(true);
    const deleteMedia = vi.fn().mockResolvedValue(false);

    const result = await removeAvatarForCurrentUser({
      getAuthenticatedUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'matching-account' } },
        error: null,
      }),
      profileUserId: 'matching-account',
      avatarUrl: 'https://storage.example/expensa-media/matching/avatar.jpg',
      persistProfile,
      updateProfile,
      deleteMedia,
    });

    expect(result).toBe('storage-error');
    expect(persistProfile).toHaveBeenCalledWith({ avatarUrl: null });
    expect(deleteMedia).toHaveBeenCalledOnce();
    expect(updateProfile).toHaveBeenCalledWith({ avatarUrl: null });
  });

  it('does nothing when the matching profile has no avatar', async () => {
    const updateProfile = vi.fn();
    const deleteMedia = vi.fn().mockResolvedValue(true);

    const result = await removeAvatarForCurrentUser({
      getAuthenticatedUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'matching-account' } },
        error: null,
      }),
      profileUserId: 'matching-account',
      avatarUrl: null,
      persistProfile: vi.fn().mockResolvedValue(true),
      updateProfile,
      deleteMedia,
    });

    expect(result).toBe('no-avatar');
    expect(updateProfile).not.toHaveBeenCalled();
    expect(deleteMedia).not.toHaveBeenCalled();
  });
});
