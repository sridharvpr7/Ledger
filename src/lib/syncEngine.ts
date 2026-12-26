import type { LedgerDataset } from '../types/ledger';

export interface OfflineMutation {
  id: string;
  table: string;
  operation: 'insert' | 'upsert' | 'update' | 'delete';
  payload: Record<string, unknown>;
  match?: Record<string, unknown>;
  onConflict?: string;
  queuedAt: string;
}

const CACHE_PREFIX = 'expensa_user_cache_v1_';
const QUEUE_PREFIX = 'expensa_offline_queue_v1_';

export function saveUserCache(userId: string, dataset: LedgerDataset): void {
  if (!userId) return;
  try {
    localStorage.setItem(`${CACHE_PREFIX}${userId}`, JSON.stringify(dataset));
  } catch {
    // ignore storage quota errors
  }
}

export function loadUserCache(userId: string): LedgerDataset | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LedgerDataset;
    if (parsed?.profile?.id !== userId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearUserCache(userId: string): void {
  if (!userId) return;
  try {
    localStorage.removeItem(`${CACHE_PREFIX}${userId}`);
  } catch {
    // ignore
  }
}

export function loadOfflineQueue(userId: string): OfflineMutation[] {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(`${QUEUE_PREFIX}${userId}`);
    return raw ? (JSON.parse(raw) as OfflineMutation[]) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineMutation(userId: string, mutation: OfflineMutation): void {
  if (!userId) return;
  const current = loadOfflineQueue(userId);
  // Deduplicate by id
  const filtered = current.filter((m) => m.id !== mutation.id);
  filtered.push(mutation);
  try {
    localStorage.setItem(`${QUEUE_PREFIX}${userId}`, JSON.stringify(filtered));
  } catch {
    // ignore
  }
}

export function saveOfflineQueue(userId: string, queue: OfflineMutation[]): void {
  if (!userId) return;
  try {
    if (queue.length === 0) {
      localStorage.removeItem(`${QUEUE_PREFIX}${userId}`);
    } else {
      localStorage.setItem(`${QUEUE_PREFIX}${userId}`, JSON.stringify(queue));
    }
  } catch {
    // ignore
  }
}

/**
 * Merges remote cloud dataset with any newer local records only if they have pending offline mutations,
 * ensuring stale local cache never silently overwrites newer cloud records.
 */
export function mergeCloudWithPendingOffline(
  remote: LedgerDataset,
  localCache: LedgerDataset | null,
  pendingQueue: OfflineMutation[],
): LedgerDataset {
  if (!localCache || pendingQueue.length === 0) {
    return remote;
  }

  const pendingTables = new Set(pendingQueue.map((m) => m.table));
  const pendingCategoryDeletes = new Set(
    pendingQueue
      .filter((m) => m.table === 'categories' && m.operation === 'delete' && m.match?.id)
      .map((m) => String(m.match?.id)),
  );
  const categories = pendingTables.has('categories')
    ? mergeById(
        remote.categories.filter((c) => !pendingCategoryDeletes.has(c.id)),
        localCache.categories.filter((c) => !pendingCategoryDeletes.has(c.id)),
      )
    : remote.categories;

  const pendingWalletDeletes = new Set(
    pendingQueue
      .filter((m) => m.table === 'wallets' && m.operation === 'delete' && m.match?.id)
      .map((m) => String(m.match?.id)),
  );
  const pendingWalletUpdates = new Map(
    pendingQueue
      .filter((m) => m.table === 'wallets' && m.operation === 'update' && m.match?.id)
      .map((m) => [String(m.match?.id), m.payload]),
  );
  const wallets = pendingTables.has('wallets')
    ? mergeById(
        remote.wallets.filter((w) => !pendingWalletDeletes.has(w.id)),
        localCache.wallets.filter((w) => !pendingWalletDeletes.has(w.id)),
      ).map((w) => {
        const patch = pendingWalletUpdates.get(w.id);
        if (!patch) return w;
        return {
          ...w,
          ...(typeof patch.name === 'string' ? { name: patch.name } : {}),
          ...(typeof patch.type === 'string' ? { type: patch.type as typeof w.type } : {}),
          ...(typeof patch.icon === 'string' ? { icon: patch.icon } : {}),
          ...(typeof patch.color === 'string' ? { color: patch.color } : {}),
          ...(typeof patch.balance === 'number' ? { balance: patch.balance } : {}),
        };
      })
    : remote.wallets;

  return {
    ...remote,
    categories,
    transactions: pendingTables.has('transactions')
      ? mergeById(remote.transactions, localCache.transactions)
      : remote.transactions,
    wallets,
    reminders: pendingTables.has('user_reminders')
      ? mergeById(remote.reminders, localCache.reminders)
      : remote.reminders,
  };
}

function mergeById<T extends { id: string; updatedAt?: string }>(remoteList: T[], localList: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of remoteList) map.set(item.id, item);
  for (const localItem of localList) {
    const existing = map.get(localItem.id);
    if (!existing) {
      map.set(localItem.id, localItem);
    } else if (
      localItem.updatedAt &&
      existing.updatedAt &&
      new Date(localItem.updatedAt).getTime() > new Date(existing.updatedAt).getTime()
    ) {
      map.set(localItem.id, localItem);
    }
  }
  return Array.from(map.values());
}
