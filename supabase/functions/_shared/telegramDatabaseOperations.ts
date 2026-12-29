export type TelegramDatabaseResult<T = unknown> = {
  data: T;
  error: { message?: string } | null;
};

export function unwrapTelegramDatabaseResult<T>(
  operation: string,
  result: TelegramDatabaseResult<T>,
): T {
  if (result.error) {
    const detail = result.error.message?.trim() || 'Unknown database error';
    throw new Error(`Telegram ${operation} failed: ${detail}`);
  }
  return result.data;
}

export type TelegramLinkTokenOperations = {
  invalidateUnusedTokens: () => Promise<TelegramDatabaseResult>;
  createReplacementToken: () => Promise<TelegramDatabaseResult>;
};

/** A replacement token is created only after old unused tokens are invalidated. */
export async function replaceUnusedTelegramLinkToken(
  operations: TelegramLinkTokenOperations,
): Promise<void> {
  unwrapTelegramDatabaseResult('link-token invalidation', await operations.invalidateUnusedTokens());
  unwrapTelegramDatabaseResult('link-token creation', await operations.createReplacementToken());
}

export type TelegramDisconnectOperations = {
  deleteConnection: () => Promise<TelegramDatabaseResult>;
  deleteLinkTokens: () => Promise<TelegramDatabaseResult>;
  deletePendingActions: () => Promise<TelegramDatabaseResult>;
};

/**
 * Deletes are deliberately sequential and idempotent. If a later step fails,
 * a retry safely repeats earlier deletes and continues the remaining cleanup.
 */
export async function cleanupTelegramDisconnect(
  operations: TelegramDisconnectOperations,
): Promise<void> {
  unwrapTelegramDatabaseResult('connection cleanup', await operations.deleteConnection());
  unwrapTelegramDatabaseResult('link-token cleanup', await operations.deleteLinkTokens());
  unwrapTelegramDatabaseResult('pending-action cleanup', await operations.deletePendingActions());
}
