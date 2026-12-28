import { describe, expect, it } from 'vitest';
import {
  ALLOWED_MEDIA_MIMES,
  MAX_MEDIA_BYTES,
  validateMediaFile,
} from '../lib/mediaStorage';

describe('private user media validation', () => {
  it('accepts supported non-empty image formats within the 5 MB limit', () => {
    for (const type of ALLOWED_MEDIA_MIMES) {
      expect(validateMediaFile({ type, size: 1024 })).toBeNull();
    }
    expect(validateMediaFile({ type: 'image/jpeg', size: MAX_MEDIA_BYTES })).toBeNull();
  });

  it('rejects unsupported formats and files with an empty or missing payload', () => {
    expect(validateMediaFile({ type: 'image/gif', size: 1024 })).toMatch(/unsupported image format/i);
    expect(validateMediaFile({ type: '', size: 1024 })).toMatch(/unsupported image format/i);
    expect(validateMediaFile({ type: 'image/png', size: 0 })).toMatch(/empty/i);
  });

  it('rejects images larger than the configured 5 MB limit', () => {
    expect(validateMediaFile({ type: 'image/webp', size: MAX_MEDIA_BYTES + 1 })).toMatch(/5 MB/i);
  });
});
