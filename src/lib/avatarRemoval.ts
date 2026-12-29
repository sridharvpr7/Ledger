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

  // Keep the profile reference until Storage confirms removal. If cleanup fails,
  // the caller can retry and the user does not lose the only object path.
  await deleteMedia(avatarUrl);
  updateProfile({ avatarUrl: null });
  return 'removed';
}
