import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockUpload, mockCreateSignedUrl, mockRemove, mockFrom } = vi.hoisted(() => ({
  mockUpload: vi.fn(),
  mockCreateSignedUrl: vi.fn(),
  mockRemove: vi.fn(),
  mockFrom: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    storage: { from: mockFrom },
  },
}));

import {
  ALLOWED_MEDIA_MIMES,
  MAX_MEDIA_BYTES,
  MEDIA_BUCKET,
  deleteUserMedia,
  extractStoragePath,
  resolveUserMediaUrl,
  storageValueForMedia,
  uploadUserMedia,
  validateMediaFile,
} from '../lib/mediaStorage';

describe('private media storage helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFrom.mockReturnValue({
      upload: mockUpload,
      createSignedUrl: mockCreateSignedUrl,
      remove: mockRemove,
    });
    mockUpload.mockResolvedValue({ error: null });
    mockCreateSignedUrl.mockResolvedValue({
      data: { signedUrl: 'https://test.supabase.co/storage/v1/object/sign/expensa-media/u1/avatars/a.png?token=test' },
      error: null,
    });
    mockRemove.mockResolvedValue({ data: [], error: null });
  });

  it('allows only supported non-empty images up to 5 MB', () => {
    expect(ALLOWED_MEDIA_MIMES).toEqual(new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']));
    expect(validateMediaFile(new File(['png'], 'avatar.png', { type: 'image/png' }))).toBeNull();
    expect(validateMediaFile(new File([], 'empty.png', { type: 'image/png' }))).toMatch(/empty/i);
    expect(validateMediaFile(new File(['x'], 'script.svg', { type: 'image/svg+xml' }))).toMatch(/unsupported/i);
    expect(
      validateMediaFile(new File([new Uint8Array(MAX_MEDIA_BYTES + 1)], 'large.png', { type: 'image/png' })),
    ).toMatch(/5 MB/i);
  });

  it('extracts private bucket paths and preserves data URLs', () => {
    expect(
      extractStoragePath('https://test.supabase.co/storage/v1/object/sign/expensa-media/user-1/avatars/a.png?token=abc'),
    ).toBe('user-1/avatars/a.png');
    expect(extractStoragePath('user-1/goals/g1.webp')).toBe('user-1/goals/g1.webp');
    expect(extractStoragePath('data:image/png;base64,abc')).toBeNull();
    expect(storageValueForMedia('https://test.supabase.co/storage/v1/object/sign/expensa-media/u1/a.jpg?token=x'))
      .toBe('u1/a.jpg');
    expect(storageValueForMedia(null)).toBeNull();
  });

  it('creates a fresh 24-hour signed URL for a stored private path', async () => {
    const url = await resolveUserMediaUrl('user-1/avatars/a.png');

    expect(mockFrom).toHaveBeenCalledWith(MEDIA_BUCKET);
    expect(mockCreateSignedUrl).toHaveBeenCalledWith('user-1/avatars/a.png', 24 * 60 * 60);
    expect(url).toContain('/object/sign/expensa-media/');
  });

  it('uploads to the user-owned folder and signs the uploaded object', async () => {
    const file = new File(['image'], 'avatar.png', { type: 'image/png' });
    const result = await uploadUserMedia({
      userId: 'user-1',
      folder: 'avatars',
      entityId: 'profile',
      file,
    });

    expect(result.error).toBeUndefined();
    expect(result.path).toMatch(/^user-1\/avatars\/profile-[0-9a-f-]+\.png$/i);
    expect(mockUpload).toHaveBeenCalledWith(result.path, file, {
      contentType: 'image/png',
      upsert: true,
    });
    expect(mockCreateSignedUrl).toHaveBeenCalledWith(result.path, 24 * 60 * 60);
  });

  it('removes an uploaded object when signing its URL fails', async () => {
    mockCreateSignedUrl.mockResolvedValueOnce({
      data: null,
      error: { message: 'signing failed' },
    });
    const file = new File(['image'], 'goal.webp', { type: 'image/webp' });

    const result = await uploadUserMedia({
      userId: 'user-1',
      folder: 'goals',
      entityId: 'goal-1',
      file,
    });

    expect(result).toEqual({ error: 'signing failed' });
    expect(mockRemove).toHaveBeenCalledWith([expect.stringMatching(/^user-1\/goals\/goal-1-/)]);
  });

  it('reports when an uploaded object cannot be cleaned up after signing fails', async () => {
    mockCreateSignedUrl.mockResolvedValueOnce({
      data: null,
      error: { message: 'signing failed' },
    });
    mockRemove.mockResolvedValueOnce({
      data: null,
      error: { message: 'cleanup denied' },
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await uploadUserMedia({
      userId: 'user-1',
      folder: 'goals',
      entityId: 'goal-1',
      file: new File(['image'], 'goal.webp', { type: 'image/webp' }),
    });

    expect(result.error).toBe('signing failed');
    expect(result.cleanupError).toBe('cleanup denied');
    expect(result.path).toMatch(/^user-1\\/goals\\/goal-1-/);
    expect(errorSpy).toHaveBeenCalledWith(
      'Private media cleanup failed after upload could not be finalized.',
      'cleanup denied',
    );
    errorSpy.mockRestore();
  });

  it('attempts cleanup when signed URL creation throws after upload', async () => {
    mockCreateSignedUrl.mockRejectedValueOnce(new Error('network unavailable'));

    const result = await uploadUserMedia({
      userId: 'user-1',
      folder: 'avatars',
      entityId: 'profile',
      file: new File(['image'], 'avatar.png', { type: 'image/png' }),
    });

    expect(result.error).toBe('network unavailable');
    expect(result.cleanupError).toBeUndefined();
    expect(mockRemove).toHaveBeenCalledWith([expect.stringMatching(/^user-1\\/avatars\\/profile-/)]);
  });

  it('reports a returned Storage error when deleting private media', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockRemove.mockResolvedValueOnce({ data: null, error: { message: 'permission denied' } });

    await expect(deleteUserMedia('user-1/avatars/a.png')).resolves.toBe(false);

    expect(errorSpy).toHaveBeenCalledWith('Private media cleanup failed.', 'permission denied');
    errorSpy.mockRestore();
  });

  it('reports a thrown Storage error when deleting private media', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockRemove.mockRejectedValueOnce(new Error('network unavailable'));

    await expect(deleteUserMedia('user-1/avatars/a.png')).resolves.toBe(false);

    expect(errorSpy).toHaveBeenCalledWith('Private media cleanup failed.', 'network unavailable');
    errorSpy.mockRestore();
  });

  it('deletes only the object path extracted from a private media URL', async () => {
    await expect(deleteUserMedia(
      'https://test.supabase.co/storage/v1/object/sign/expensa-media/user-1/avatars/a.png?token=abc',
    )).resolves.toBe(true);

    expect(mockFrom).toHaveBeenCalledWith(MEDIA_BUCKET);
    expect(mockRemove).toHaveBeenCalledWith(['user-1/avatars/a.png']);
  });
});
