export type AvatarRemovalResult = 'removed' | 'account-mismatch' | 'no-avatar';

type RemoveAvatarParams = {
  getAuthenticatedUser: () => Promise<{
    data: { user: { id: string } | null };
    error: unknown | null;
  }>;
  profileUserId: string;
  avatarUrl: string | null | undefined;
  updateProfile: (patch: { avatarUrl: null }) => void;
  deleteMedia: (url: string) => Promise<void>;
};

export async function removeAvatarForCurrentUser({
  getAuthenticatedUser,
  profileUserId,
  avatarUrl,
  updateProfile,
  deleteMedia,
}: RemoveAvatarParams): Promise<AvatarRemovalResult> {
  const { data, error } = await getAuthenticatedUser();
  const authenticatedUserId = data.user?.id;
  if (error || !authenticatedUserId || authenticatedUserId !== profileUserId) {
    return 'account-mismatch';
  }
  if (!avatarUrl) return 'no-avatar';

  updateProfile({ avatarUrl: null });
  await deleteMedia(avatarUrl);
  return 'removed';
}
