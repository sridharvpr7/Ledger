export type AvatarRemovalResult =
  | 'removed'
  | 'account-mismatch'
  | 'no-avatar'
  | 'profile-error'
  | 'storage-error';

type RemoveAvatarParams = {
  getAuthenticatedUser: () => Promise<{
    data: { user: { id: string } | null };
    error: unknown | null;
  }>;
  profileUserId: string;
  avatarUrl: string | null | undefined;
  persistProfile: (patch: { avatarUrl: null }) => Promise<boolean>;
  updateProfile: (patch: { avatarUrl: null }) => void;
  deleteMedia: (url: string) => Promise<boolean>;
};

export async function removeAvatarForCurrentUser({
  getAuthenticatedUser,
  profileUserId,
  avatarUrl,
  persistProfile,
  updateProfile,
  deleteMedia,
}: RemoveAvatarParams): Promise<AvatarRemovalResult> {
  const { data, error } = await getAuthenticatedUser();
  const authenticatedUserId = data.user?.id;
  if (error || !authenticatedUserId || authenticatedUserId !== profileUserId) {
    return 'account-mismatch';
  }
  if (!avatarUrl) return 'no-avatar';

  // Persist the reference removal before deleting the object. If the database
  // write fails, keep the existing image intact; if Storage cleanup fails,
  // the profile remains valid and the leftover object can be cleaned later.
  const persisted = await persistProfile({ avatarUrl: null });
  if (!persisted) return 'profile-error';

  updateProfile({ avatarUrl: null });
  const deleted = await deleteMedia(avatarUrl);
  if (!deleted) return 'storage-error';

  return 'removed';
}
