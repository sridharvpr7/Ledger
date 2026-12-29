import { describe, expect, it, vi } from 'vitest';
import { removeAvatarForCurrentUser } from '../lib/avatarRemoval';

describe('removeAvatarForCurrentUser', () => {
  it('does not change the profile or delete media when the active account differs', async () => {
    const updateProfile = vi.fn();
    const deleteMedia = vi.fn().mockResolvedValue(undefined);

    const result = await removeAvatarForCurrentUser({
      getAuthenticatedUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'active-account' } },
        error: null,
      }),
      profileUserId: 'stale-profile-account',
      avatarUrl: 'https://storage.example/expensa-media/stale/avatar.jpg',
      updateProfile,
      deleteMedia,
    });

    expect(result).toBe('account-mismatch');
    expect(updateProfile).not.toHaveBeenCalled();
    expect(deleteMedia).not.toHaveBeenCalled();
  });

  it('does not change the profile when authentication lookup fails', async () => {
    const updateProfile = vi.fn();
    const deleteMedia = vi.fn().mockResolvedValue(undefined);

    const result = await removeAvatarForCurrentUser({
      getAuthenticatedUser: vi.fn().mockResolvedValue({
        data: { user: null },
        error: new Error('session unavailable'),
      }),
      profileUserId: 'profile-account',
      avatarUrl: 'https://storage.example/expensa-media/profile/avatar.jpg',
      updateProfile,
      deleteMedia,
    });

    expect(result).toBe('account-mismatch');
    expect(updateProfile).not.toHaveBeenCalled();
    expect(deleteMedia).not.toHaveBeenCalled();
  });

  it('clears the matching profile avatar and then deletes its media', async () => {
    const calls: string[] = [];
    const updateProfile = vi.fn(() => calls.push('profile'));
    const deleteMedia = vi.fn(async () => { calls.push('media'); });

    const result = await removeAvatarForCurrentUser({
      getAuthenticatedUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'matching-account' } },
        error: null,
      }),
      profileUserId: 'matching-account',
      avatarUrl: 'https://storage.example/expensa-media/matching/avatar.jpg',
      updateProfile,
      deleteMedia,
    });

    expect(result).toBe('removed');
    expect(updateProfile).toHaveBeenCalledWith({ avatarUrl: null });
    expect(deleteMedia).toHaveBeenCalledWith('https://storage.example/expensa-media/matching/avatar.jpg');
    expect(calls).toEqual(['media', 'profile']);
  });

  it('preserves the profile reference when Storage cleanup fails', async () => {
    const updateProfile = vi.fn();
    const deleteMedia = vi.fn().mockRejectedValue(new Error('Storage unavailable'));

    await expect(removeAvatarForCurrentUser({
      getAuthenticatedUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'matching-account' } },
        error: null,
      }),
      profileUserId: 'matching-account',
      avatarUrl: 'https://storage.example/expensa-media/matching/avatar.jpg',
      updateProfile,
      deleteMedia,
    })).rejects.toThrow('Storage unavailable');

    expect(deleteMedia).toHaveBeenCalledOnce();
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it('does nothing when the matching profile has no avatar', async () => {
    const updateProfile = vi.fn();
    const deleteMedia = vi.fn().mockResolvedValue(undefined);

    const result = await removeAvatarForCurrentUser({
      getAuthenticatedUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'matching-account' } },
        error: null,
      }),
      profileUserId: 'matching-account',
      avatarUrl: null,
      updateProfile,
      deleteMedia,
    });

    expect(result).toBe('no-avatar');
    expect(updateProfile).not.toHaveBeenCalled();
    expect(deleteMedia).not.toHaveBeenCalled();
  });
});

