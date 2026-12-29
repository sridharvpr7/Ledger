export type AccountDeletionCleanupResult = {
  deleted: true;
  storageCleanupPending: boolean;
};

type DeleteAccountAndCleanupParams = {
  listUserFiles: () => Promise<string[]>;
  deleteAuthUser: () => Promise<void>;
  removeFiles: (paths: string[]) => Promise<void>;
  batchSize?: number;
};

/**
 * Keep Storage intact until Auth confirms account deletion. Once the account
 * is deleted, attempt every Storage batch and report any cleanup still pending.
 */
export async function deleteAccountAndCleanupMedia({
  listUserFiles,
  deleteAuthUser,
  removeFiles,
  batchSize = 100,
}: DeleteAccountAndCleanupParams): Promise<AccountDeletionCleanupResult> {
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new Error('Storage cleanup batch size must be a positive integer.');
  }

  const files = await listUserFiles();
  await deleteAuthUser();

  let storageCleanupPending = false;
  for (let start = 0; start < files.length; start += batchSize) {
    try {
      await removeFiles(files.slice(start, start + batchSize));
    } catch {
      storageCleanupPending = true;
    }
  }

  return { deleted: true, storageCleanupPending };
}
