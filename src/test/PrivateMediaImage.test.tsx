import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockResolve } = vi.hoisted(() => ({ mockResolve: vi.fn() }));

vi.mock('../lib/mediaStorage', () => ({
  extractStoragePath: (value: string) => value.includes('/expensa-media/')
    ? value.split('/expensa-media/')[1].split('?')[0]
    : (value.includes('://') ? null : value),
  resolveUserMediaUrl: mockResolve,
}));

import { PrivateMediaImage } from '../components/ui/PrivateMediaImage';

describe('PrivateMediaImage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('re-signs a private object path once when its signed URL expires', async () => {
    mockResolve.mockResolvedValue('https://example.test/storage/v1/object/sign/expensa-media/u1/avatar.png?token=fresh');
    render(
      <PrivateMediaImage
        src="https://example.test/storage/v1/object/sign/expensa-media/u1/avatar.png?token=expired"
        alt="Profile"
      />,
    );

    fireEvent.error(screen.getByAltText('Profile'));

    await waitFor(() => {
      expect(screen.getByAltText('Profile')).toHaveAttribute('src', expect.stringContaining('token=fresh'));
    });
    expect(mockResolve).toHaveBeenCalledWith('u1/avatar.png');
  });

  it('renders the fallback if refreshing the signed URL fails', async () => {
    mockResolve.mockRejectedValue(new Error('permission denied'));
    render(<PrivateMediaImage src="u1/avatar.png" alt="Goal" fallback={<span>Goal icon</span>} />);

    fireEvent.error(screen.getByAltText('Goal'));

    expect(await screen.findByText('Goal icon')).toBeInTheDocument();
  });

  it('does not attempt to sign non-storage URLs', async () => {
    render(<PrivateMediaImage src="https://example.test/public/image.png" alt="Public image" />);
    fireEvent.error(screen.getByAltText('Public image'));

    expect(mockResolve).not.toHaveBeenCalled();
  });
});
