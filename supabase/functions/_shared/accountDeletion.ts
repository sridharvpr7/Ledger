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

  // Preflight enumeration prevents deleting Auth if Storage cannot be listed.
  const initialFiles = await listUserFiles();
  await deleteAuthUser();

  // Re-list after Auth deletion to catch uploads that were already in flight
  // during the preflight enumeration. Admin listing remains available post-delete.
  let files = initialFiles;
  let storageCleanupPending = false;
  try {
    files = [...new Set([...initialFiles, ...await listUserFiles()])];
  } catch {
    storageCleanupPending = true;
  }

  for (let start = 0; start < files.length; start += batchSize) {
    try {
      await removeFiles(files.slice(start, start + batchSize));
    } catch {
      storageCleanupPending = true;
    }
  }

  return { deleted: true, storageCleanupPending };
}
