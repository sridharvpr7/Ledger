import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildNotificationRecord,
  getBudgetThresholdCrossed,
  getGoalMilestoneCrossed,
  hasDuplicateNotification,
  type NotificationDraft,
} from '../lib/notifications';
import { computeLoanRepaymentBreakdown } from '../lib/loanCalculator';
import { computeBudgetProgress, computeOverallBudgetProgress } from '../lib/finance';
import type {
  AppRoute,
  AssetLiability,
  Bill,
  Budget,
  Category,
  Goal,
  GoalTransaction,
  Investment,
  LedgerDataset,
  Loan,
  LoanTransaction,
  Profile,
  RecurringWalletTransfer,
  RecurringTransferCadence,
  RecurringTransferStatus,
  ReceiptScanRecord,
  Subscription,
  SubscriptionPayment,
  TelegramNotificationPreferences,
  Transaction,
  UserReminder,
  Wallet,
} from '../types/ledger';
import type {
  InvestmentTrackingSettings,
  InvestmentTxRecord,
  WatchlistItem,
} from '../features/investments/types/market';
import { createBlankUserData, createDemoDataset } from '../data/defaultData';
import { clearPersistedSupabaseSession, isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  fetchOrSeedUserDataset,
  flushOfflineQueue,
  newUuid,
  runSupabaseSync,
  syncProfilePatch,
} from '../lib/supabaseRepo';
import { parseLedgerBackupJSON } from '../lib/backup';
import { toMonthKey } from '../lib/format';
import {
  computeDeleteTransactionDeltas,
  computeTransactionWalletDeltas,
  evaluateNegativeBalanceImpact,
} from '../lib/balancePolicy';
import { applyChallengeAction, type ChallengeAction } from '../lib/savingChallenges';
import {
  buildWalletUpdatePayload,
  validateWalletInput,
  walletHasTransactions,
} from '../lib/walletValidation';
import {
  computeNextReminderSchedule,
  computeSnoozeUntil,
  computeTriggerTimestamp,
} from '../lib/reminders';
import { subscribeToWebPush, unsubscribeFromWebPush } from '../lib/pushNotifications';
import { deleteUserMedia, storageValueForMedia } from '../lib/mediaStorage';
import { deleteGoalAndCleanupMedia } from '../lib/goalMediaLifecycle';
import { createPinVerifier, verifyPinVerifier } from '../lib/pinSecurity';
import {
  enqueueOfflineMutation,
  enqueueOfflineMutations,
  loadOfflineQueue,
  loadUserCache,
  mergeCloudWithPendingOffline,
  saveUserCache,
} from '../lib/syncEngine';

export type AuthScreenMode = 'welcome' | 'login' | 'signup' | 'forgot';
export type SessionMode = 'unauthenticated' | 'demo' | 'supabase';

interface LedgerContextValue {
  runSavingChallenge: (action: ChallengeAction) => Promise<void>;
  data: LedgerDataset;
  sessionMode: SessionMode;
  authScreen: AuthScreenMode;
  setAuthScreen: (screen: AuthScreenMode) => void;
  route: AppRoute;
  setRoute: (route: AppRoute) => void;
  selectedMonth: string;
  setSelectedMonth: (monthKey: string) => void;
  isLocked: boolean;
  unlockWithPin: (pin: string) => Promise<boolean>;
  unlockWithBiometrics: () => Promise<boolean>;
  loading: boolean;
  authRestoring: boolean;
  isOnline: boolean;
  oauthError: string | null;
  toast: { message: string; tone: 'success' | 'error' | 'info' } | null;
  showToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
  clearToast: () => void;

  // Auth actions
  enterDemoMode: () => void;
  signIn: (email: string, password: string) => Promise<{ error?: string }>;
  signInWithGoogle: () => Promise<{ error?: string }>;
  signUp: (fullName: string, email: string, password: string) => Promise<{ error?: string }>;
  sendPasswordReset: (email: string) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;

  // CRUD actions
  addTransaction: (tx: Omit<Transaction, 'id'>, options?: { allowNegative?: boolean }) => void;
  addTransactionsBatch: (items: Array<Omit<Transaction, 'id'>>, options?: { allowNegative?: boolean }) => { imported?: number; error?: string };
  updateTransaction: (tx: Transaction, options?: { allowNegative?: boolean }) => void;
  deleteTransaction: (id: string, options?: { allowNegative?: boolean }) => void;
  transferBetweenWallets: (params: {
    fromWalletId: string;
    toWalletId: string;
    amount: number;
    description?: string;
    occurredAt?: string;
    allowNegative?: boolean;
  }) => { error?: string };

  createRecurringWalletTransfer: (input: Omit<RecurringWalletTransfer, 'id' | 'status' | 'createdAt' | 'updatedAt' | 'nextRunAt' | 'timezone'>) => boolean;
  updateRecurringWalletTransfer: (schedule: RecurringWalletTransfer) => boolean;
  setRecurringWalletTransferStatus: (id: string, status: Extract<RecurringTransferStatus, 'active' | 'paused' | 'cancelled'>) => void;
  processDueRecurringWalletTransfers: () => Promise<void>;

  addWallet: (wallet: Omit<Wallet, 'id' | 'sortOrder'>) => void;
  updateWallet: (wallet: Wallet) => Promise<{ error?: string }>;
  deleteWallet: (id: string) => void;

  upsertBudget: (budget: Omit<Budget, 'id'>) => void;
  upsertOverallBudget: (params: { amount: number; monthKey: string; startDate?: string; endDate?: string }) => void;
  updateBudget: (budget: Budget) => void;
  deleteBudget: (id: string) => void;

  addGoal: (goal: Omit<Goal, 'id'>) => boolean;
  updateGoal: (goal: Goal) => Promise<boolean>;
  addMoneyToGoal: (goalId: string, amount: number, walletId?: string, options?: { allowNegative?: boolean; note?: string }) => void;
  deleteGoal: (id: string) => Promise<boolean>;

  addAssetLiability: (item: Omit<AssetLiability, 'id'>) => void;
  deleteAssetLiability: (id: string) => void;

  addInvestment: (inv: Omit<Investment, 'id'>) => void;
  updateInvestmentValue: (id: string, currentValue: number) => void;
  deleteInvestment: (id: string) => void;

  addSubscription: (sub: Omit<Subscription, 'id'>) => void;
  updateSubscription: (sub: Subscription) => void;
  toggleSubscriptionStatus: (id: string) => void;
  recordSubscriptionPayment: (subscriptionId: string, amount: number, walletId: string, paidAt: string, options?: { allowNegative?: boolean }) => boolean;
  reverseSubscriptionPayment: (paymentId: string) => void;
  deleteSubscription: (id: string) => void;

  addBill: (bill: Omit<Bill, 'id'>) => void;
  updateBill: (bill: Bill) => boolean;
  markBillPaid: (id: string, options?: { allowNegative?: boolean }) => void;
  deleteBill: (id: string) => void;

  addLoan: (loan: Omit<Loan, 'id'>) => void;
  updateLoan: (loan: Loan) => boolean;
  recordLoanRepayment: (loanId: string, amount: number, options?: { allowNegative?: boolean; description?: string }) => void;
  recordLoanAdjustment: (loanId: string, txType: 'interest' | 'adjustment', amount: number, description?: string) => void;
  deleteLoan: (id: string) => void;

  addCategory: (cat: Omit<Category, 'id' | 'sortOrder'>) => void;
  updateCategory: (id: string, patch: Partial<Pick<Category, 'name' | 'type' | 'icon' | 'color'>>) => void;
  reorderCategory: (id: string, direction: 'up' | 'down') => void;
  deleteCategory: (id: string) => void;
  refreshFromCloud: () => Promise<void>;

  pushNotification: (draft: NotificationDraft) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  deleteNotification: (id: string) => void;
  clearAllNotifications: () => void;
  retryPushNotification: (id: string) => Promise<void>;

  // Reminders & Push
  addReminder: (
    reminder: Omit<
      UserReminder,
      'id' | 'status' | 'nextTriggerAt' | 'lastNotifiedAt' | 'completedAt' | 'snoozedUntil'
    >,
  ) => void;
  updateReminder: (reminder: UserReminder) => void;
  deleteReminder: (id: string) => void;
  completeReminder: (id: string) => void;
  snoozeReminder: (id: string, minutes?: number) => void;
  dismissReminder: (id: string) => void;
  toggleReminderActive: (id: string) => void;
  enablePushOnDevice: () => Promise<{ error?: string }>;
  disablePushOnDevice: () => Promise<void>;
  removePushSubscription: (id: string) => void;

  // Telegram Assistant & Receipt Scanner
  createTelegramLinkToken: () => Promise<{
    token?: string;
    deepLink?: string;
    command?: string;
    expiresAt?: string;
    error?: string;
  }>;
  testTelegramConnection: () => Promise<{ error?: string }>;
  disconnectTelegram: () => Promise<{ error?: string }>;
  updateTelegramPreferences: (patch: Partial<TelegramNotificationPreferences>) => void;
  addReceiptScan: (scan: ReceiptScanRecord) => void;
  updateReceiptScanStatus: (
    id: string,
    status: ReceiptScanRecord['status'],
    transactionId?: string,
  ) => void;

  updateProfile: (patch: Partial<Profile>, options?: { persist?: boolean }) => void;
  updateInvestmentTrackingSettings: (patch: Partial<InvestmentTrackingSettings>) => void;
  addInvestmentTransaction: (tx: Omit<InvestmentTxRecord, 'id'>) => void;
  addToWatchlist: (item: Omit<WatchlistItem, 'id' | 'addedAt'>) => void;
  removeFromWatchlist: (id: string) => void;
  importBackupJSON: (raw: string) => void;
  resetDemoData: () => void;
}

const STORAGE_KEY_DEMO = 'ledger_demo_dataset_v1';
const STORAGE_KEY_SESSION = 'ledger_session_mode_v1';

const LedgerContext = createContext<LedgerContextValue | null>(null);

function makeId(_prefix: string): string {
  return newUuid();
}

function queuePushDelivery(
  userId: string,
  record: ReturnType<typeof buildNotificationRecord>,
  pushEnabled: boolean,
  onError: (message: string) => void,
): void {
  if (!supabase || !userId || !pushEnabled) return;
  try {
    enqueueOfflineMutation(userId, {
      id: makeId('mutation'),
      table: 'push_notification',
      operation: 'upsert',
      payload: {
        userId,
        notificationId: record.id,
        title: record.title,
        body: record.body,
        actionRoute: record.actionRoute ?? 'overview',
      },
      queuedAt: new Date().toISOString(),
    });
  } catch (err) {
    onError(String(err));
  }
}


function queueNotificationRecord(
  userId: string,
  record: ReturnType<typeof buildNotificationRecord>,
  isOnline: boolean,
  onError: (message: string) => void,
  persistToCloud = true,
  pushEnabled = false,
): void {
  if (!supabase || !userId || !persistToCloud) return;
  try {
    enqueueOfflineMutation(userId, {
      id: makeId('mutation'),
      table: 'notifications',
      operation: 'insert',
      payload: {
        id: record.id, user_id: userId, title: record.title, body: record.body,
        kind: record.kind, is_read: false, action_route: record.actionRoute ?? null,
        dedupe_key: record.dedupeKey ?? null, entity_id: record.entityId ?? null,
      },
      queuedAt: new Date().toISOString(),
    });
    queuePushDelivery(userId, record, pushEnabled, onError);
    if (isOnline) void flushOfflineQueue(userId).catch(err => onError(String(err)));
  } catch (err) {
    onError(String(err));
  }
}

function nextRecurringRun(iso: string, cadence: RecurringTransferCadence): string {
  const date = new Date(iso);
  if (cadence === 'daily') date.setDate(date.getDate() + 1);
  else if (cadence === 'weekly') date.setDate(date.getDate() + 7);
  else if (cadence === 'monthly') date.setMonth(date.getMonth() + 1);
  else date.setFullYear(date.getFullYear() + 1);
  return date.toISOString();
}

function addMoney(balance: number, change: number): number {
  return (Math.round(balance * 100) + Math.round(change * 100)) / 100;
}

function validTransaction(tx: Omit<Transaction, 'id'>, wallets: Wallet[]): boolean {
  return Number.isFinite(tx.amount) && tx.amount > 0 && tx.amount <= 999999999999.99
    && Number(tx.amount.toFixed(2)) === tx.amount
    && wallets.some(w => w.id === tx.walletId)
    && (tx.type !== 'transfer' || (tx.toWalletId !== tx.walletId
      && wallets.some(w => w.id === tx.toWalletId)));
}

function transactionRow(tx: Transaction, userId: string, allowNegative = false) {
  return {
    id: tx.id, user_id: userId, type: tx.type, amount: tx.amount,
    description: tx.description, category_id: tx.categoryId ?? null,
    wallet_id: tx.walletId, to_wallet_id: tx.toWalletId ?? null,
    occurred_at: tx.occurredAt, memo: tx.memo ?? null,
    is_recurring: Boolean(tx.isRecurring), recurring_interval: tx.recurringInterval ?? null,
    receipt_url: tx.receiptName ?? null,
    ...(allowNegative ? { allow_negative: true } : {}),
  };
}

function queueTransactionChange(
  userId: string, tx: Transaction, operation: 'upsert' | 'delete',
  online: boolean, onError: (message: string) => void, previous?: Transaction, allowNegative = false,
) {
  try {
    const queuedAt = new Date().toISOString();
    const mutations: Parameters<typeof enqueueOfflineMutations>[1] = [{
      id: makeId('mutation'), table: 'ledger_transaction', operation,
      payload: transactionRow(tx, userId, allowNegative),
      ...(previous ? { expected: transactionRow(previous, userId) } : {}),
      queuedAt,
    }];
    enqueueOfflineMutations(userId, mutations);
    if (online) void flushOfflineQueue(userId).catch(err => onError(String(err)));
    return true;
  } catch (err) {
    onError('Could not save pending changes on this device: ' + String(err));
    return false;
  }
}

function queueFinancialMutation(
  userId: string, table: string, operation: 'upsert' | 'delete',
  payload: Record<string, unknown>, online: boolean, onError: (message: string) => void,
) {
  try {
    enqueueOfflineMutation(userId, {
      id: makeId('mutation'), table, operation, payload,
      ...(operation === 'delete' ? { match: { id: payload.id, user_id: userId } } : {}),
      queuedAt: new Date().toISOString(),
    });
    if (online) void flushOfflineQueue(userId).catch(err => onError(String(err)));
    return true;
  } catch (err) {
    onError('Could not save pending changes on this device: ' + String(err));
    return false;
  }
}

function billRow(bill: Bill, userId: string) {
  return { id: bill.id, user_id: userId, name: bill.name, amount: bill.amount,
    due_date: bill.dueDate, status: bill.status, reminder_days_before: bill.reminderDaysBefore,
    category_id: bill.categoryId ?? null, wallet_id: bill.walletId ?? null, paid_at: bill.paidAt ?? null };
}

function loanRow(loan: Loan, userId: string) {
  return {
    id: loan.id,
    user_id: userId,
    name: loan.name,
    counterparty: loan.counterparty,
    direction: loan.direction,
    total_amount: loan.totalAmount,
    remaining_amount: loan.remainingAmount,
    interest_rate: loan.interestRate ?? 0,
    interest_rate_period: loan.interestRatePeriod ?? 'annual',
    calculation_method: loan.calculationMethod ?? 'reducing_balance',
    duration_months: loan.durationMonths ?? null,
    start_date: loan.startDate ?? null,
    next_payment_date: loan.nextPaymentDate ?? null,
    description: loan.description ?? null,
    due_date: loan.dueDate ?? null,
    wallet_id: loan.walletId ?? null,
  };
}

export function LedgerProvider({ children }: { children: React.ReactNode }) {
  const [sessionMode, setSessionMode] = useState<SessionMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_SESSION);
    if (saved === 'demo') return 'demo';
    return 'unauthenticated';
  });
  const [authScreen, setAuthScreen] = useState<AuthScreenMode>('welcome');
  const [data, setData] = useState<LedgerDataset>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_DEMO);
      if (saved) return JSON.parse(saved) as LedgerDataset;
    } catch {
      // ignore corrupted storage
    }
    return createDemoDataset();
  });
  const [route, setRoute] = useState<AppRoute>(() => {
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('route') as AppRoute | null;
      if (param) return param;
    }
    return data.profile.startupScreen || 'overview';
  });
  const [selectedMonth, setSelectedMonth] = useState<string>(() => toMonthKey(new Date()));
  const [isLocked, setIsLocked] = useState<boolean>(() => Boolean(data.profile.pinEnabled));
  const [loading, setLoading] = useState<boolean>(false);
  const [authRestoring, setAuthRestoring] = useState<boolean>(() => Boolean(supabase));
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' | 'info' } | null>(null);
  const pendingDeletedCategoryIdsRef = useRef<Set<string>>(new Set());

  const showToast = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, tone });
  }, []);

  const clearToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Apply theme to <html data-theme="...">
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', data.profile.appearance);
  }, [data.profile.appearance]);

  // Persist per-user cache for offline resilience (isolated by userId)
  useEffect(() => {
    if (sessionMode === 'demo') {
      try {
        localStorage.setItem(STORAGE_KEY_DEMO, JSON.stringify(data));
      } catch {
        // ignore quota errors
      }
    } else if (sessionMode === 'supabase' && data.profile.id) {
      saveUserCache(data.profile.id, data);
    }
  }, [data, sessionMode]);

  // Listen for Service Worker notification click navigation
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'EXPENSA_NAVIGATE' && event.data.route) {
        setRoute(event.data.route as AppRoute);
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);

  // Track online/offline state and flush queued offline mutations upon reconnection
  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      if (sessionMode === 'supabase' && supabase && data.profile.id) {
        const userId = data.profile.id;
        const email = data.profile.email;
        const fullName = data.profile.fullName;
        try {
          const flushed = await flushOfflineQueue(userId);
          if (flushed > 0) {
            showToast(`Synced ${flushed} offline change(s) to cloud`, 'success');
          }
          const { data: authState } = await supabase.auth.getUser();
          if (authState.user?.id !== userId) return;
          const remote = await fetchOrSeedUserDataset(userId, email, fullName);
          setData((prev) => {
            if (prev.profile.id !== userId) return prev;
            const merged = mergeCloudWithPendingOffline(remote, prev, loadOfflineQueue(userId));
            return {
              ...merged,
              profile: { ...remote.profile, authProvider: prev.profile.authProvider },
            };
          });
        } catch {
          // ignore transient reconnection error
        }
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      showToast('You are offline — changes will sync when reconnected', 'info');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [data.profile.email, data.profile.fullName, data.profile.id, sessionMode, showToast]);

  // Retry persisted writes after transient failures, with a bounded delay.
  useEffect(() => {
    if (sessionMode !== 'supabase' || !isOnline || !data.profile.id) return;
    let stopped = false;
    let delay = 15000;
    let timer: ReturnType<typeof setTimeout>;
    const retry = async () => {
      try {
        if (loadOfflineQueue(data.profile.id).length) await flushOfflineQueue(data.profile.id);
        delay = 15000;
      } catch {
        delay = Math.min(delay * 2, 300000);
      }
      if (!stopped) timer = setTimeout(retry, delay);
    };
    timer = setTimeout(retry, delay);
    return () => { stopped = true; clearTimeout(timer); };
  }, [sessionMode, isOnline, data.profile.id]);

  // Parse OAuth callback error params (e.g. cancelled Google login)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const errCode = searchParams.get('error') || hashParams.get('error');
    const errDesc = searchParams.get('error_description') || hashParams.get('error_description');
    if (errCode || errDesc) {
      const msg =
        errCode === 'access_denied'
          ? 'Google sign-in was cancelled.'
          : errDesc || 'Authentication failed. Please try again.';
      setOauthError(msg);
      showToast(msg, 'error');
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [showToast]);

  // Check active Supabase session on mount and subscribe to auth changes
  useEffect(() => {
    if (!supabase) {
      setAuthRestoring(false);
      return;
    }
    const authClient = supabase;
    let active = true;
    let hydrationGeneration = 0;
    let authEventVersion = 0;
    const initialAuthEventVersion = authEventVersion;

    const hydrateUser = async (user: {
      id: string;
      email?: string;
      app_metadata?: Record<string, unknown>;
      user_metadata?: Record<string, unknown>;
    }) => {
      const generation = ++hydrationGeneration;
      const isCurrentSession = async () => {
        try {
          const { data: authState } = await authClient.auth.getUser();
          return active && generation === hydrationGeneration && authState.user?.id === user.id;
        } catch {
          // A failed identity check must never authorize cached or remote data
          // to be applied to the active workspace.
          return false;
        }
      };
      setSessionMode('supabase');
      setOauthError(null);
      const provider =
        user.app_metadata?.provider === 'google' ? ('google' as const) : ('email' as const);
      const fullNameFallback =
        (user.user_metadata?.full_name as string) ||
        (user.user_metadata?.name as string) ||
        'User';
      const avatarFromOAuth = user.user_metadata?.avatar_url as string | undefined;

      try {
        try {
          await flushOfflineQueue(user.id);
        } catch (err) {
          if (active && generation === hydrationGeneration) {
            showToast('Pending changes could not sync: ' + String(err), 'error');
          }
        }
        if (!active || generation !== hydrationGeneration) return;
        const remote = await fetchOrSeedUserDataset(
          user.id,
          user.email ?? '',
          fullNameFallback,
        );
        if (!(await isCurrentSession())) return;
        const cached = loadUserCache(user.id);
        const pending = loadOfflineQueue(user.id);
        const merged = mergeCloudWithPendingOffline(remote, cached, pending);
        setData({
          ...merged,
          profile: {
            ...merged.profile,
            authProvider: provider,
            avatarUrl: merged.profile.avatarUrl ?? avatarFromOAuth,
          },
        });
        setRoute(merged.profile.startupScreen || 'overview');
        setIsLocked(Boolean(merged.profile.pinEnabled));
      } catch {
        const cached = loadUserCache(user.id);
        if ((await isCurrentSession()) && cached) {
          setData(cached);
          showToast('Offline — loaded cached workspace', 'info');
        } else if (active && generation === hydrationGeneration) {
          showToast('Offline or sync unavailable', 'error');
        }
      } finally {
        if (active && generation === hydrationGeneration) setAuthRestoring(false);
      }
    };

    supabase.auth.getSession().then(({ data: sessionRes }) => {
      if (!active || authEventVersion !== initialAuthEventVersion) return;
      if (sessionRes.session?.user) {
        void hydrateUser(sessionRes.session.user);
      } else {
        setAuthRestoring(false);
      }
    }).catch(() => {
      // A newer auth event owns restoration state; never let this stale failure
      // overwrite the state established by SIGNED_IN or SIGNED_OUT.
      if (!active || authEventVersion !== initialAuthEventVersion) return;
      setAuthRestoring(false);
      showToast('Could not restore your session. Please sign in again.', 'error');
    });

    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      // INITIAL_SESSION is the SDK's initial snapshot, not a newer auth transition.
      // Let getSession() complete for that snapshot; real auth changes invalidate it.
      const handledAuthTransition = event === 'SIGNED_OUT'
        || ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && Boolean(session?.user));
      if (handledAuthTransition) authEventVersion += 1;
      if (event === 'SIGNED_OUT') {
        hydrationGeneration += 1;
        localStorage.removeItem(STORAGE_KEY_SESSION);
        setSessionMode('unauthenticated');
        setIsLocked(false);
        setData(createBlankUserData());
        setAuthScreen('welcome');
        setAuthRestoring(false);
      } else if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user) {
        void hydrateUser(session.user);
      }
    });

    return () => {
      active = false;
      authSub.subscription.unsubscribe();
    };
  }, [showToast]);

  // Multi-device Realtime synchronization when signed into Supabase
  useEffect(() => {
    if (sessionMode !== 'supabase' || !supabase || !data.profile.id) return;
    const userId = data.profile.id;
    let active = true;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleRefresh = () => {
      if (!active) return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(async () => {
        try {
          const remote = await fetchOrSeedUserDataset(
            userId,
            data.profile.email,
            data.profile.fullName,
          );
          // The request may outlive this account's channel subscription.
          if (!active) return;
          setData((prev) => {
            // Also guard at commit time in case the workspace changed while
            // React was processing the state update.
            if (prev.profile.id !== userId) return prev;
            const merged = mergeCloudWithPendingOffline(remote, prev, loadOfflineQueue(userId));
            return {
              ...merged,
              categories: merged.categories.filter(
                (c) => !pendingDeletedCategoryIdsRef.current.has(c.id),
              ),
              profile: { ...remote.profile, authProvider: prev.profile.authProvider },
            };
          });
        } catch {
          // ignore transient realtime refresh errors
        }
      }, 350);
    };

    const client = supabase;
    const channel = client
      .channel(`expensa-sync-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'categories', filter: `user_id=eq.${userId}` },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'transactions', filter: `user_id=eq.${userId}` },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wallets', filter: `user_id=eq.${userId}` },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_reminders', filter: `user_id=eq.${userId}` },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'budgets', filter: `user_id=eq.${userId}` },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'goals', filter: `user_id=eq.${userId}` },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bills', filter: `user_id=eq.${userId}` },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'telegram_connections', filter: `user_id=eq.${userId}` },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'telegram_pending_receipts', filter: `user_id=eq.${userId}` },
        scheduleRefresh,
      )
      .subscribe();

    return () => {
      active = false;
      if (refreshTimer) clearTimeout(refreshTimer);
      void client.removeChannel(channel);
    };
  }, [data.profile.email, data.profile.fullName, data.profile.id, sessionMode]);

  const enterDemoMode = useCallback(() => {
    localStorage.setItem(STORAGE_KEY_SESSION, 'demo');
    setSessionMode('demo');
    setData(createDemoDataset());
    setRoute('overview');
    showToast('Exploring EXPENSA demo workspace', 'info');
  }, [showToast]);

  const signInWithGoogle = useCallback(async (): Promise<{ error?: string }> => {
    setOauthError(null);
    if (!isSupabaseConfigured || !supabase) {
      return {
        error:
          'Google OAuth requires Supabase configuration (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY).',
      };
    }
    setLoading(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
        queryParams: {
          access_type: 'offline',
          prompt: 'select_account',
        },
      },
    });
    setLoading(false);
    if (error) {
      setOauthError(error.message);
      return { error: error.message };
    }
    return {};
  }, []);

  const signIn = useCallback(
    async (email: string, password: string): Promise<{ error?: string }> => {
      if (!email.trim() || !password.trim()) {
        return { error: 'Please enter both email and password.' };
      }
      if (!isSupabaseConfigured || !supabase) {
        // Local fallback auth if Supabase env vars are not yet configured
        localStorage.setItem(STORAGE_KEY_SESSION, 'demo');
        setSessionMode('demo');
        setData((prev) => ({
          ...prev,
          profile: { ...prev.profile, email: email.trim() },
        }));
        setRoute(data.profile.startupScreen || 'overview');
        showToast('Signed in (local workspace)', 'success');
        return {};
      }

      setLoading(true);
      const { data: authData, error } = await supabase.auth.signInWithPassword({ email, password });
      setLoading(false);
      if (error) return { error: error.message };

      if (authData.user) {
        setSessionMode('supabase');
        const userId = authData.user.id;
        try {
          const remote = await fetchOrSeedUserDataset(
            userId,
            authData.user.email ?? email,
            (authData.user.user_metadata?.full_name as string) || 'User',
          );
          const { data: authState } = await supabase.auth.getUser();
          if (authState.user?.id !== userId) return {};
          setData((prev) => (prev.profile.id === userId ? remote : prev));
          setRoute(remote.profile.startupScreen || 'overview');
          if (remote.profile.pinEnabled) setIsLocked(true);
        } catch {
          // The auth-state hydration handler owns recovery for the active session.
        }
        showToast('Welcome back to Ledger', 'success');
      }
      return {};
    },
    [showToast],
  );

  const signUp = useCallback(
    async (fullName: string, email: string, password: string): Promise<{ error?: string }> => {
      if (!fullName.trim() || !email.trim() || password.length < 6) {
        return { error: 'Enter your name, valid email, and a password of at least 6 characters.' };
      }
      if (!isSupabaseConfigured || !supabase) {
        const blank = createBlankUserData({ fullName: fullName.trim(), email: email.trim() });
        setData(blank);
        localStorage.setItem(STORAGE_KEY_SESSION, 'demo');
        setSessionMode('demo');
        setRoute(blank.profile.startupScreen || 'overview');
        showToast('Account created (local workspace)', 'success');
        return {};
      }

      setLoading(true);
      const { data: authData, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName.trim() } },
      });
      setLoading(false);
      if (error) return { error: error.message };

      if (authData.user) {
        setSessionMode('supabase');
        const userId = authData.user.id;
        try {
          const remote = await fetchOrSeedUserDataset(
            userId,
            email.trim(),
            fullName.trim(),
          );
          const { data: authState } = await supabase.auth.getUser();
          if (authState.user?.id !== userId) return {};
          setData((prev) => (prev.profile.id === userId ? remote : prev));
        } catch {
          // Only create a local fallback for the account that is still authenticated.
          try {
            const { data: authState } = await supabase.auth.getUser();
            if (authState.user?.id !== userId) return {};
            const blank = createBlankUserData({
              id: userId,
              fullName: fullName.trim(),
              email: email.trim(),
            });
            setData((prev) => (prev.profile.id === userId ? blank : prev));
          } catch {
            // A failed identity check must not authorize a fallback workspace.
          }
        }
        showToast('Account created! Welcome to Ledger.', 'success');
      }
      return {};
    },
    [showToast],
  );

  const sendPasswordReset = useCallback(
    async (email: string): Promise<{ error?: string }> => {
      if (!email.trim()) return { error: 'Enter your account email address.' };
      if (!isSupabaseConfigured || !supabase) {
        showToast('Password reset link simulated (configure Supabase for live emails).', 'info');
        return {};
      }
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
      if (error) return { error: error.message };
      showToast('Password reset email sent.', 'success');
      return {};
    },
    [showToast],
  );

  const signOut = useCallback(async () => {
    let revokeWarning = false;
    let localCleanupFailed = false;
    if (supabase) {
      try {
        const { error } = await supabase.auth.signOut();
        if (error) throw error;
      } catch {
        // A global sign-out can fail when offline. Still revoke this device's
        // persisted session so a reload cannot silently restore the workspace.
        revokeWarning = true;
        try {
          const { error } = await supabase.auth.signOut({ scope: 'local' });
          if (error) throw error;
        } catch {
          // If the SDK cannot clear its local session, remove Supabase's
          // documented default localStorage token as a last-resort fallback.
          localCleanupFailed = !clearPersistedSupabaseSession();
        }
      }
    }
    localStorage.removeItem(STORAGE_KEY_SESSION);
    setIsLocked(false);
    setSessionMode('unauthenticated');
    setData(createBlankUserData());
    setAuthScreen('welcome');
    showToast(
      localCleanupFailed
        ? 'Workspace cleared, but the saved sign-in could not be removed. Close this app and clear its site data before sharing this device.'
        : revokeWarning
          ? 'Signed out on this device. Server session revocation could not be confirmed.'
          : 'Signed out',
      revokeWarning ? 'error' : 'info',
    );
  }, [showToast]);

  const unlockWithPin = useCallback(async (pin: string) => {
    const storedVerifier = data.profile.pinHash;
    if (!storedVerifier) return false;
    try {
      const result = await verifyPinVerifier(pin, storedVerifier);
      if (!result.valid) return false;
      if (result.needsUpgrade) {
        const upgraded = await createPinVerifier(pin);
        setData((prev) => ({ ...prev, profile: { ...prev.profile, pinHash: upgraded } }));
        if (sessionMode === 'supabase' && supabase) {
          syncProfilePatch(data.profile.id, { pinHash: upgraded }, () => undefined);
        }
      }
      setIsLocked(false);
      return true;
    } catch {
      return false;
    }
  }, [data.profile.id, data.profile.pinHash, sessionMode]);

  const unlockWithBiometrics = useCallback(async () => {
    showToast('Passkey verification is not configured. Please enter your PIN.', 'error');
    return false;
  }, [showToast]);

  // Transactions
  const addTransaction = useCallback(
    (tx: Omit<Transaction, 'id'>, options?: { allowNegative?: boolean }) => {
      if (!validTransaction(tx, data.wallets)) {
        showToast('Enter a valid amount and select existing wallets.', 'error');
        return;
      }
      const impact = evaluateNegativeBalanceImpact(
        data.wallets,
        computeTransactionWalletDeltas(tx),
      );
      if (impact.requiresConfirmation && !options?.allowNegative) {
        showToast('Negative balance confirmation required.', 'error');
        return;
      }
      const id = makeId('tx');
      const updatedWallets = data.wallets.map((w) => {
        if (tx.type === 'income' && w.id === tx.walletId) {
          return { ...w, balance: addMoney(w.balance, tx.amount) };
        }
        if (tx.type === 'expense' && w.id === tx.walletId) {
          return { ...w, balance: addMoney(w.balance, -tx.amount) };
        }
        if (tx.type === 'transfer') {
          if (w.id === tx.walletId) return { ...w, balance: addMoney(w.balance, -tx.amount) };
          if (w.id === tx.toWalletId) return { ...w, balance: addMoney(w.balance, tx.amount) };
        }
        return w;
      });
      if (sessionMode === 'supabase' && supabase && !queueTransactionChange(data.profile.id, { ...tx, id }, 'upsert',
        isOnline, msg => showToast('Sync error: ' + msg, 'error'), undefined, Boolean(options?.allowNegative))) return;
      const notification = buildNotificationRecord(makeId('notif'), {
        title: `${tx.type === 'income' ? 'Income' : tx.type === 'expense' ? 'Expense' : 'Transfer'} recorded: ${tx.description}`,
        body: `${tx.amount.toFixed(2)} ${data.profile.currency} recorded in your wallet.`,
        kind: 'transaction',
        actionRoute: 'transactions',
        entityId: id,
        dedupeKey: `transaction-created-${id}`,
      });
      let notificationQueued = false;
      if (sessionMode === 'supabase' && supabase) {
        try {
          enqueueOfflineMutation(data.profile.id, {
            id: makeId('mutation'), table: 'notifications', operation: 'insert',
            payload: {
              id: notification.id, user_id: data.profile.id, title: notification.title,
              body: notification.body, kind: notification.kind, is_read: false,
              action_route: notification.actionRoute, dedupe_key: notification.dedupeKey,
              entity_id: notification.entityId,
            },
            queuedAt: new Date().toISOString(),
          });
          notificationQueued = true;
        } catch (err) {
          showToast(`Transaction saved, but notification could not be queued: ${String(err)}`, 'error');
        }
      }
      if (sessionMode === 'supabase' && notificationQueued) {
        queuePushDelivery(data.profile.id, notification, data.profile.pushNotificationsEnabled,
          msg => showToast(`Transaction saved; push delivery failed: ${msg}`, 'error'));
        if (isOnline) void flushOfflineQueue(data.profile.id).catch(err => showToast(String(err), 'error'));
      }
      setData((prev) => ({
        ...prev,
        wallets: updatedWallets,
        transactions: [{ ...tx, id }, ...prev.transactions],
        notifications: hasDuplicateNotification(prev.notifications, notification.dedupeKey)
          ? prev.notifications : [notification, ...prev.notifications],
      }));
      showToast('Transaction added', 'success');
    },
    [data.profile.id, data.wallets, isOnline, sessionMode, showToast],
  );

  const updateTransaction = useCallback(
    (updated: Transaction, options?: { allowNegative?: boolean }) => {
      const old = data.transactions.find((t) => t.id === updated.id);
      if (old?.financialRecordId) {
        showToast('Linked payments cannot be edited until reversal is available.', 'error');
        return;
      }
      if (!old || !validTransaction(updated, data.wallets)) {
        showToast('Could not update this transaction. Check the amount and wallets.', 'error');
        return;
      }
      const impact = evaluateNegativeBalanceImpact(
        data.wallets,
        computeTransactionWalletDeltas(updated, old),
      );
      if (impact.requiresConfirmation && !options?.allowNegative) {
        showToast('Negative balance confirmation required.', 'error');
        return;
      }
      let updatedWallets = data.wallets;
      if (old) {
        updatedWallets = data.wallets.map((w) => {
          let bal = w.balance;
          if (old.type === 'income' && w.id === old.walletId) bal = addMoney(bal, -old.amount);
          if (old.type === 'expense' && w.id === old.walletId) bal = addMoney(bal, old.amount);
          if (old.type === 'transfer') {
            if (w.id === old.walletId) bal = addMoney(bal, old.amount);
            if (w.id === old.toWalletId) bal = addMoney(bal, -old.amount);
          }
          if (updated.type === 'income' && w.id === updated.walletId) bal = addMoney(bal, updated.amount);
          if (updated.type === 'expense' && w.id === updated.walletId) bal = addMoney(bal, -updated.amount);
          if (updated.type === 'transfer') {
            if (w.id === updated.walletId) bal = addMoney(bal, -updated.amount);
            if (w.id === updated.toWalletId) bal = addMoney(bal, updated.amount);
          }
          return { ...w, balance: bal };
        });
      }
      if (sessionMode === 'supabase' && supabase && !queueTransactionChange(data.profile.id, updated, 'upsert',
        isOnline, msg => showToast('Sync error: ' + msg, 'error'), old, Boolean(options?.allowNegative))) return;
      setData((prev) => ({
        ...prev,
        wallets: updatedWallets,
        transactions: prev.transactions.map((t) => (t.id === updated.id ? updated : t)),
      }));
      showToast('Transaction updated', 'success');
    },
    [data.profile.id, data.transactions, data.wallets, isOnline, sessionMode, showToast],
  );

  const deleteTransaction = useCallback(
    (id: string, options?: { allowNegative?: boolean }) => {
      const target = data.transactions.find((t) => t.id === id);
      if (!target) return;
      if (target.financialRecordId) {
        showToast('Linked payments cannot be deleted until reversal is available.', 'error');
        return;
      }
      const impact = evaluateNegativeBalanceImpact(
        data.wallets,
        computeDeleteTransactionDeltas(target),
      );
      if (impact.requiresConfirmation && !options?.allowNegative) {
        showToast('Negative balance confirmation required.', 'error');
        return;
      }
      const updatedWallets = data.wallets.map((w) => {
        if (target.type === 'income' && w.id === target.walletId) return { ...w, balance: addMoney(w.balance, -target.amount) };
        if (target.type === 'expense' && w.id === target.walletId) return { ...w, balance: addMoney(w.balance, target.amount) };
        if (target.type === 'transfer') {
          if (w.id === target.walletId) return { ...w, balance: addMoney(w.balance, target.amount) };
          if (w.id === target.toWalletId) return { ...w, balance: addMoney(w.balance, -target.amount) };
        }
        return w;
      });
      if (sessionMode === 'supabase' && supabase && !queueTransactionChange(data.profile.id, target, 'delete',
        isOnline, msg => showToast('Sync error: ' + msg, 'error'), target, Boolean(options?.allowNegative))) return;
      setData((prev) => ({
        ...prev,
        wallets: updatedWallets,
        transactions: prev.transactions.filter((t) => t.id !== id),
      }));
      showToast('Transaction reversed; audit history retained.', 'success');
    },
    [data.profile.id, data.transactions, data.wallets, isOnline, sessionMode, showToast],
  );

  const transferBetweenWallets = useCallback(
    ({
      fromWalletId,
      toWalletId,
      amount,
      description = 'Wallet transfer',
      occurredAt = new Date().toISOString(),
      allowNegative = false,
    }: {
      fromWalletId: string;
      toWalletId: string;
      amount: number;
      description?: string;
      occurredAt?: string;
      allowNegative?: boolean;
    }): { error?: string } => {
      if (amount <= 0) return { error: 'Enter an amount greater than zero.' };
      if (fromWalletId === toWalletId) return { error: 'Source and destination wallets must be different.' };

      if (!data.wallets.some(w => w.id === fromWalletId) || !data.wallets.some(w => w.id === toWalletId)) {
        return { error: 'Select two existing wallets.' };
      }
      if (!Number.isFinite(amount)) return { error: 'Enter a valid amount.' };

      addTransaction(
        {
          type: 'transfer',
          amount,
          description,
          walletId: fromWalletId,
          toWalletId,
          occurredAt,
        },
        { allowNegative },
      );
      return {};
    },
    [addTransaction, data.profile.id, data.wallets, isOnline, sessionMode, showToast],
  );

  const addTransactionsBatch = useCallback(
    (items: Array<Omit<Transaction, 'id'>>, options?: { allowNegative?: boolean }) => {
      if (!items.length) return { error: 'There are no transactions to import.' };
      if (items.length > 10000) return { error: 'A maximum of 10,000 transactions can be imported at once.' };
      const categoryMap = new Map(data.categories.map(category => [category.id, category]));
      for (const item of items) {
        if (!validTransaction(item, data.wallets)) return { error: 'Every row must have a valid amount and existing wallet.' };
        if (item.categoryId) {
          const category = categoryMap.get(item.categoryId);
          if (!category || category.type !== item.type) return { error: 'A transaction category does not match its transaction type.' };
        }
        if (!Number.isFinite(new Date(item.occurredAt).getTime())) return { error: 'Every transaction must have a valid date.' };
      }
      const deltas = items.flatMap(item => computeTransactionWalletDeltas(item));
      const impact = evaluateNegativeBalanceImpact(data.wallets, deltas);
      if (impact.requiresConfirmation && !options?.allowNegative) {
        return { error: 'Import would create a negative wallet balance. Review and explicitly confirm to continue.' };
      }
      const transactions = items.map(item => ({ ...item, id: makeId('tx') }));
      if (sessionMode === 'supabase' && supabase) {
        try {
          enqueueOfflineMutations(data.profile.id, transactions.map(tx => ({
            id: makeId('mutation'),
            table: 'ledger_transaction' as const,
            operation: 'upsert' as const,
            payload: transactionRow(tx, data.profile.id, Boolean(options?.allowNegative)),
            queuedAt: new Date().toISOString(),
          })));
        } catch (err) {
          const error = 'Could not safely queue the complete import: ' + String(err);
          showToast(error, 'error');
          return { error };
        }
      }
      const deltaByWallet = new Map<string, number>();
      for (const delta of deltas) {
        deltaByWallet.set(delta.walletId, addMoney(deltaByWallet.get(delta.walletId) ?? 0, delta.delta));
      }
      setData(prev => ({
        ...prev,
        wallets: prev.wallets.map(wallet => ({
          ...wallet,
          balance: addMoney(wallet.balance, deltaByWallet.get(wallet.id) ?? 0),
        })),
        transactions: [...transactions, ...prev.transactions],
      }));
      if (sessionMode === 'supabase' && supabase && isOnline) {
        void flushOfflineQueue(data.profile.id).catch(err => showToast('Import saved locally; cloud sync failed: ' + String(err), 'error'));
      }
      showToast(`Imported ${transactions.length} transaction(s)`, 'success');
      return { imported: transactions.length };
    },
    [data.categories, data.profile.id, data.wallets, isOnline, sessionMode, showToast],
  );

  const createRecurringWalletTransfer = useCallback(
    (input: Omit<RecurringWalletTransfer, 'id' | 'status' | 'createdAt' | 'updatedAt' | 'nextRunAt' | 'timezone'>) => {
      const source = data.wallets.find(wallet => wallet.id === input.fromWalletId);
      const destination = data.wallets.find(wallet => wallet.id === input.toWalletId);
      const amount = Math.round(input.amount * 100) / 100;
      const start = new Date(input.startAt);
      const end = input.endAt ? new Date(input.endAt) : null;
      if (!source || !destination || source.id === destination.id) {
        showToast('Choose two different existing wallets.', 'error'); return false;
      }
      if (source.currency !== destination.currency || source.currency !== input.currency) {
        showToast('Source and destination wallets must use the same currency.', 'error'); return false;
      }
      if (!Number.isFinite(amount) || amount <= 0 || amount > 999999999999.99 || Number(amount.toFixed(2)) !== amount) {
        showToast('Enter a valid transfer amount with at most two decimals.', 'error'); return false;
      }
      if (Number.isNaN(start.getTime()) || (end && (Number.isNaN(end.getTime()) || end < start))) {
        showToast('Choose a valid start date and an end date after the start.', 'error'); return false;
      }
      const now = new Date().toISOString();
      const schedule: RecurringWalletTransfer = {
        ...input, amount, timezone: data.profile.timezone,
        id: makeId('recurring'), status: 'active',
        startAt: start.toISOString(), nextRunAt: start.toISOString(),
        endAt: end?.toISOString(), createdAt: now, updatedAt: now,
        description: input.description.trim() || 'Recurring wallet transfer',
      };
      if (sessionMode === 'supabase' && supabase) {
        try {
          enqueueOfflineMutation(data.profile.id, {
            id: makeId('mutation'), table: 'recurring_wallet_transfers', operation: 'upsert',
            payload: {
              id: schedule.id, user_id: data.profile.id, from_wallet_id: schedule.fromWalletId,
              to_wallet_id: schedule.toWalletId, amount: schedule.amount, currency: schedule.currency,
              timezone: schedule.timezone, description: schedule.description, cadence: schedule.cadence,
              start_at: schedule.startAt, next_run_at: schedule.nextRunAt, end_at: schedule.endAt ?? null,
              status: schedule.status, allow_negative: schedule.allowNegative,
            }, queuedAt: now,
          });
          if (isOnline) void flushOfflineQueue(data.profile.id).catch(err => showToast(String(err), 'error'));
        } catch (err) { showToast(`Could not queue recurring transfer: ${String(err)}`, 'error'); return false; }
      }
      setData(prev => ({ ...prev, recurringWalletTransfers: [schedule, ...(prev.recurringWalletTransfers ?? [])] }));
      showToast('Recurring transfer scheduled', 'success');
      return true;
    },
    [data.profile.id, data.profile.timezone, data.wallets, isOnline, sessionMode, showToast],
  );

  const updateRecurringWalletTransfer = useCallback(
    (schedule: RecurringWalletTransfer) => {
      const source = data.wallets.find(wallet => wallet.id === schedule.fromWalletId);
      const destination = data.wallets.find(wallet => wallet.id === schedule.toWalletId);
      if (!source || !destination || source.id === destination.id || source.currency !== destination.currency
        || source.currency !== schedule.currency || !Number.isFinite(schedule.amount)
        || schedule.amount <= 0 || Number(schedule.amount.toFixed(2)) !== schedule.amount) {
        showToast('Check the recurring transfer amount and wallets.', 'error'); return false;
      }
      const old = (data.recurringWalletTransfers ?? []).find(item => item.id === schedule.id);
      const start = new Date(schedule.startAt);
      const end = schedule.endAt ? new Date(schedule.endAt) : null;
      if (!old || old.status === 'cancelled' || old.status === 'completed'
        || Number.isNaN(start.getTime()) || (end && (Number.isNaN(end.getTime()) || end < start))) return false;
      const next = { ...schedule, timezone: data.profile.timezone, description: schedule.description.trim() || 'Recurring wallet transfer', updatedAt: new Date().toISOString() };
      if (sessionMode === 'supabase' && supabase) {
        try {
          enqueueOfflineMutation(data.profile.id, {
            id: makeId('mutation'), table: 'recurring_wallet_transfers', operation: 'upsert',
            payload: {
              id: next.id, user_id: data.profile.id, from_wallet_id: next.fromWalletId,
              to_wallet_id: next.toWalletId, amount: next.amount, currency: next.currency,
              timezone: next.timezone, description: next.description, cadence: next.cadence,
              start_at: next.startAt, next_run_at: next.nextRunAt ?? null, end_at: next.endAt ?? null,
              status: next.status, allow_negative: next.allowNegative,
            }, queuedAt: new Date().toISOString(),
          });
          if (isOnline) void flushOfflineQueue(data.profile.id).catch(err => showToast(String(err), 'error'));
        } catch (err) { showToast(`Could not queue recurring transfer update: ${String(err)}`, 'error'); return false; }
      }
      setData(prev => ({
        ...prev,
        recurringWalletTransfers: (prev.recurringWalletTransfers ?? []).map(item => item.id === next.id ? next : item),
      }));
      showToast('Recurring transfer updated', 'success');
      return true;
    },
    [data.profile.id, data.profile.timezone, data.recurringWalletTransfers, data.wallets, isOnline, sessionMode, showToast],
  );

  const setRecurringWalletTransferStatus = useCallback(
    (id: string, status: Extract<RecurringTransferStatus, 'active' | 'paused' | 'cancelled'>) => {
      const existing = (data.recurringWalletTransfers ?? []).find(item => item.id === id);
      if (!existing || existing.status === 'completed' || existing.status === 'cancelled') return;
      const nextRunAt = status === 'cancelled' ? undefined : existing.nextRunAt ?? existing.startAt;
      const updated = { ...existing, status, nextRunAt, updatedAt: new Date().toISOString() };
      if (sessionMode === 'supabase' && supabase) {
        try {
          enqueueOfflineMutation(data.profile.id, {
            id: makeId('mutation'), table: 'recurring_wallet_transfers', operation: 'update',
            payload: { status, next_run_at: nextRunAt ?? null },
            match: { id, user_id: data.profile.id }, queuedAt: new Date().toISOString(),
          });
          if (isOnline) void flushOfflineQueue(data.profile.id).catch(err => showToast(String(err), 'error'));
        } catch (err) { showToast(`Could not queue recurring transfer status: ${String(err)}`, 'error'); return; }
      }
      setData(prev => ({
        ...prev,
        recurringWalletTransfers: (prev.recurringWalletTransfers ?? []).map(item => item.id === id ? updated : item),
      }));
      showToast(status === 'paused' ? 'Recurring transfer paused' : status === 'cancelled' ? 'Recurring transfer cancelled' : 'Recurring transfer resumed', 'info');
    },
    [data.profile.id, data.recurringWalletTransfers, isOnline, sessionMode, showToast],
  );

  // Wallets
  const addWallet = useCallback(
    (wallet: Omit<Wallet, 'id' | 'sortOrder'>) => {
      const id = makeId('wal');
      const sortOrder = data.wallets.length + 1;
      setData((prev) => ({
        ...prev,
        wallets: [...prev.wallets, { ...wallet, id, sortOrder }],
      }));
      showToast(`Wallet "${wallet.name}" added`, 'success');
      if (sessionMode === 'supabase' && supabase) {
        try {
          enqueueOfflineMutation(data.profile.id, {
            id: makeId('mutation'), table: 'wallets', operation: 'upsert',
            payload: {
            id,
            user_id: data.profile.id,
            name: wallet.name,
            type: wallet.type,
            currency: wallet.currency,
            balance: wallet.balance,
            ...(wallet.creditLimit !== undefined ? { credit_limit: wallet.creditLimit } : {}),
            ...(wallet.statementDay !== undefined ? { statement_day: wallet.statementDay } : {}),
            ...(wallet.dueDay !== undefined ? { due_day: wallet.dueDay } : {}),
            color: wallet.color,
            icon: wallet.icon,
            sort_order: sortOrder,
            }, queuedAt: new Date().toISOString(),
          });
          if (isOnline) void flushOfflineQueue(data.profile.id).catch(err => showToast(String(err), 'error'));
        } catch (err) {
          showToast('Could not save pending wallet: ' + String(err), 'error');
        }
      }
    },
    [data.profile.id, data.wallets.length, sessionMode, showToast],
  );

  const updateWallet = useCallback(
    async (wallet: Wallet): Promise<{ error?: string }> => {
      const existing = data.wallets.find((w) => w.id === wallet.id);
      if (!existing) {
        const msg = 'Wallet not found or no longer accessible.';
        showToast(msg, 'error');
        return { error: msg };
      }
      if (data.savingChallenges?.some(c => c.walletId === wallet.id && c.currency !== wallet.currency)) {
        const error = 'A challenge savings wallet must keep its original currency.';
        showToast(error, 'error');
        return { error };
      }

      const hasTransactions = walletHasTransactions(wallet.id, data.transactions);
      const validation = validateWalletInput({
        walletId: wallet.id,
        name: wallet.name,
        type: wallet.type,
        icon: wallet.icon,
        color: wallet.color,
        balanceInput: wallet.balance,
        creditLimitInput: wallet.type === 'credit_card' ? wallet.creditLimit : undefined,
        statementDayInput: wallet.type === 'credit_card' ? wallet.statementDay : undefined,
        dueDayInput: wallet.type === 'credit_card' ? wallet.dueDay : undefined,
        allowBalanceEdit: !hasTransactions,
        existingWallets: data.wallets,
      });

      if (!validation.ok) {
        showToast(validation.error, 'error');
        return { error: validation.error };
      }

      const nextWallet: Wallet = {
        ...existing,
        id: existing.id,
        currency: existing.currency,
        sortOrder: existing.sortOrder,
        name: validation.normalizedName,
        type: validation.type,
        icon: validation.icon,
        color: validation.color,
        balance: hasTransactions ? existing.balance : (validation.balance ?? existing.balance),
        creditLimit: validation.type === 'credit_card' ? validation.creditLimit : undefined,
        statementDay: validation.type === 'credit_card' ? validation.statementDay : undefined,
        dueDay: validation.type === 'credit_card' ? validation.dueDay : undefined,
      };

      const payload = buildWalletUpdatePayload(nextWallet, hasTransactions);

      if (sessionMode === 'supabase' && supabase) {
        const userId = data.profile.id;
        if (!userId) {
          const msg = 'You must be signed in to update a wallet.';
          showToast(msg, 'error');
          return { error: msg };
        }

        if (!isOnline) {
          setData((prev) => ({
            ...prev,
            wallets: prev.wallets.map((w) => (w.id === existing.id ? nextWallet : w)),
          }));
          enqueueOfflineMutation(userId, {
            id: `wallet-update-${existing.id}`,
            table: 'wallets',
            operation: 'update',
            payload,
            match: { id: existing.id, user_id: userId },
            queuedAt: new Date().toISOString(),
          });
          showToast('Wallet saved offline — will sync when online', 'info');
          return {};
        }

        try {
          const { data: updatedRow, error } = await supabase
            .from('wallets')
            .update(payload)
            .eq('id', existing.id)
            .eq('user_id', userId)
            .select('*')
            .maybeSingle();

          if (error || !updatedRow) {
            const msg = error?.message || 'Wallet could not be updated or permission was denied.';
            showToast(`Could not update wallet: ${msg}`, 'error');
            return { error: msg };
          }

          const syncedWallet: Wallet = {
            id: String(updatedRow.id),
            name: String(updatedRow.name),
            type: updatedRow.type as Wallet['type'],
            currency: updatedRow.currency as Wallet['currency'],
            balance: Number(updatedRow.balance),
            ...(updatedRow.credit_limit !== null && updatedRow.credit_limit !== undefined
              ? { creditLimit: Number(updatedRow.credit_limit) }
              : {}),
            ...(updatedRow.statement_day !== null && updatedRow.statement_day !== undefined
              ? { statementDay: Number(updatedRow.statement_day) }
              : {}),
            ...(updatedRow.due_day !== null && updatedRow.due_day !== undefined
              ? { dueDay: Number(updatedRow.due_day) }
              : {}),
            color: String(updatedRow.color),
            icon: String(updatedRow.icon),
            sortOrder: Number(updatedRow.sort_order),
          };

          setData((prev) => ({
            ...prev,
            wallets: prev.wallets.map((w) => (w.id === syncedWallet.id ? syncedWallet : w)),
          }));

          try {
            const remote = await fetchOrSeedUserDataset(
              userId,
              data.profile.email,
              data.profile.fullName,
            );
            setData((prev) => ({
              ...mergeCloudWithPendingOffline(remote, prev, loadOfflineQueue(userId)),
              categories: mergeCloudWithPendingOffline(remote, prev, loadOfflineQueue(userId)).categories.filter(
                (c) => !pendingDeletedCategoryIdsRef.current.has(c.id),
              ),
              profile: { ...remote.profile, authProvider: prev.profile.authProvider },
            }));
          } catch {
            // Keep authoritative syncedWallet update even if background refresh transiently fails.
          }

          showToast(`Wallet "${syncedWallet.name}" updated`, 'success');
          return {};
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to update wallet.';
          showToast(`Could not update wallet: ${msg}`, 'error');
          return { error: msg };
        }
      }

      setData((prev) => ({
        ...prev,
        wallets: prev.wallets.map((w) => (w.id === existing.id ? nextWallet : w)),
      }));
      showToast(`Wallet "${nextWallet.name}" updated`, 'success');
      return {};
    },
    [
      data.profile.email,
      data.profile.fullName,
      data.profile.id,
      data.transactions,
      data.wallets,
      data.savingChallenges,
      isOnline,
      sessionMode,
      showToast,
    ],
  );

  const deleteWallet = useCallback(
    (id: string) => {
      if (data.savingChallenges?.some(c => c.walletId === id)) {
        showToast('Wallet belongs to a savings challenge and cannot be deleted.', 'error');
        return;
      }
      if (walletHasTransactions(id, data.transactions)) {
        showToast('Wallet has transactions and cannot be deleted.', 'error');
        return;
      }
      setData((prev) => ({
        ...prev,
        wallets: prev.wallets.filter((w) => w.id !== id),
        recurringWalletTransfers: (prev.recurringWalletTransfers ?? []).filter(
          schedule => schedule.fromWalletId !== id && schedule.toWalletId !== id,
        ),
        recurringWalletTransferOccurrences: (prev.recurringWalletTransferOccurrences ?? []).map(
          occurrence => occurrence.scheduleId && (prev.recurringWalletTransfers ?? []).some(
            schedule => schedule.id === occurrence.scheduleId
              && (schedule.fromWalletId === id || schedule.toWalletId === id),
          ) ? { ...occurrence, scheduleId: undefined } : occurrence,
        ),
      }));
      showToast('Wallet removed', 'info');
      if (sessionMode === 'supabase' && supabase) {
        try {
          enqueueOfflineMutation(data.profile.id, {
            id: makeId('mutation'), table: 'wallets', operation: 'delete', payload: {},
            match: { id, user_id: data.profile.id }, queuedAt: new Date().toISOString(),
          });
          if (isOnline) void flushOfflineQueue(data.profile.id).catch(err => showToast(String(err), 'error'));
        } catch (err) {
          showToast('Could not save pending wallet deletion: ' + String(err), 'error');
        }
      }
    },
    [data.profile.id, data.transactions, data.savingChallenges, data.recurringWalletTransfers, isOnline, sessionMode, showToast],
  );

  // Budgets
  const upsertBudget = useCallback(
    (budget: Omit<Budget, 'id'>) => {
      const existing = data.budgets.find(
        (b) => !b.isOverall && b.categoryId === budget.categoryId && b.monthKey === budget.monthKey,
      );
      const id = existing ? existing.id : makeId('bud');
      setData((prev) => {
        if (existing) {
          return {
            ...prev,
            budgets: prev.budgets.map((b) =>
              b.id === existing.id
                ? { ...b, amount: budget.amount, startDate: budget.startDate, endDate: budget.endDate }
                : b,
            ),
          };
        }
        return {
          ...prev,
          budgets: [...prev.budgets, { ...budget, id, isOverall: false }],
        };
      });
      showToast('Budget saved', 'success');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase.from('budgets').upsert(
            {
              id,
              user_id: data.profile.id,
              category_id: budget.categoryId ?? null,
              is_overall: false,
              amount: budget.amount,
              month_key: budget.monthKey,
              start_date: budget.startDate ?? null,
              end_date: budget.endDate ?? null,
            },
            { onConflict: 'user_id,category_id,month_key' },
          ),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.budgets, data.profile.id, sessionMode, showToast],
  );

  const upsertOverallBudget = useCallback(
    (params: { amount: number; monthKey: string; startDate?: string; endDate?: string }) => {
      if (!Number.isFinite(params.amount) || params.amount <= 0) return;
      const existing = data.budgets.find(
        (b) => (b.isOverall || !b.categoryId) && b.monthKey === params.monthKey,
      );
      const id = existing ? existing.id : makeId('bud');
      const next: Budget = {
        id,
        isOverall: true,
        amount: Math.round(params.amount * 100) / 100,
        monthKey: params.monthKey,
        startDate: params.startDate,
        endDate: params.endDate,
      };
      setData((prev) => ({
        ...prev,
        budgets: existing
          ? prev.budgets.map((b) => (b.id === existing.id ? next : b))
          : [...prev.budgets, next],
      }));
      showToast('Overall monthly budget saved', 'success');
      if (sessionMode === 'supabase' && supabase) {
        const row = {
          id,
          user_id: data.profile.id,
          category_id: null,
          is_overall: true,
          amount: next.amount,
          month_key: next.monthKey,
          start_date: next.startDate ?? null,
          end_date: next.endDate ?? null,
        };
        void runSupabaseSync(
          existing
            ? supabase.from('budgets').update(row).eq('id', existing.id).eq('user_id', data.profile.id)
            : supabase.from('budgets').insert(row),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.budgets, data.profile.id, sessionMode, showToast],
  );

  const updateBudget = useCallback(
    (budget: Budget) => {
      if (!Number.isFinite(budget.amount) || budget.amount <= 0) return;
      setData((prev) => ({
        ...prev,
        budgets: prev.budgets.map((b) => (b.id === budget.id ? budget : b)),
      }));
      showToast('Budget updated', 'success');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase
            .from('budgets')
            .update({
              category_id: budget.isOverall ? null : (budget.categoryId ?? null),
              is_overall: Boolean(budget.isOverall),
              amount: budget.amount,
              month_key: budget.monthKey,
              start_date: budget.startDate ?? null,
              end_date: budget.endDate ?? null,
            })
            .eq('id', budget.id)
            .eq('user_id', data.profile.id),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  const deleteBudget = useCallback(
    (id: string) => {
      setData((prev) => ({ ...prev, budgets: prev.budgets.filter((b) => b.id !== id) }));
      showToast('Budget deleted', 'info');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase.from('budgets').delete().eq('id', id).eq('user_id', data.profile.id),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  // Goals
  const addGoal = useCallback(
    (goal: Omit<Goal, 'id'>): boolean => {
      const id = makeId('goal');
      if (sessionMode === 'supabase' && !supabase) {
        showToast('Could not create goal: cloud connection is unavailable.', 'error');
        return false;
      }
      if (sessionMode === 'supabase' && supabase && !queueFinancialMutation(data.profile.id, 'goals', 'upsert', {
        id, user_id: data.profile.id, name: goal.name, icon: goal.icon, color: goal.color,
        target_amount: goal.targetAmount, current_amount: goal.currentAmount, target_date: goal.targetDate ?? null,
        image_url: storageValueForMedia(goal.imageUrl) ?? null, description: goal.description ?? null,
      }, isOnline, msg => showToast(`Sync error: ${msg}`, 'error'))) return false;
      setData((prev) => ({ ...prev, goals: [...prev.goals, { ...goal, id }] }));
      showToast(`Goal "${goal.name}" created`, 'success');
      return true;
    },
    [data.profile.id, isOnline, sessionMode, showToast],
  );

  const updateGoal = useCallback(
    async (goal: Goal): Promise<boolean> => {
      if (!goal.name.trim() || !Number.isFinite(goal.targetAmount) || goal.targetAmount <= 0) return false;
      const clean: Goal = {
        ...goal,
        name: goal.name.trim(),
        description: goal.description?.trim() || undefined,
      };

      if (sessionMode === 'supabase') {
        if (!supabase) {
          showToast('Could not save goal: cloud connection is unavailable.', 'error');
          return false;
        }
        try {
          const { data: saved, error } = await supabase
            .from('goals')
            .update({
              name: clean.name,
              icon: clean.icon,
              color: clean.color,
              target_amount: clean.targetAmount,
              target_date: clean.targetDate ?? null,
              description: clean.description ?? null,
              image_url: storageValueForMedia(clean.imageUrl) ?? null,
            })
            .eq('id', clean.id)
            .eq('user_id', data.profile.id)
            .select('id')
            .maybeSingle();
          if (error || !saved?.id) {
            showToast(`Could not save goal: ${error?.message ?? 'goal was not found or could not be updated'}`, 'error');
            return false;
          }
        } catch (err) {
          showToast(`Could not save goal: ${err instanceof Error ? err.message : 'network error'}`, 'error');
          return false;
        }
      }

      setData((prev) => ({
        ...prev,
        goals: prev.goals.map((g) => (g.id === clean.id ? clean : g)),
      }));
      showToast('Goal updated', 'success');
      return true;
    },
    [data.profile.id, sessionMode, showToast],
  );

  const addMoneyToGoal = useCallback(
    (
      goalId: string,
      amount: number,
      walletId?: string,
      options?: { allowNegative?: boolean; note?: string },
    ) => {
      if (!Number.isFinite(amount) || amount <= 0 || Number(amount.toFixed(2)) !== amount) return;
      const targetGoal = data.goals.find((g) => g.id === goalId);
      const targetWallet = walletId ? data.wallets.find((w) => w.id === walletId) : undefined;
      if (!targetGoal || (walletId && !targetWallet)) return;
      if (walletId) {
        const impact = evaluateNegativeBalanceImpact(data.wallets, [{ walletId, delta: -amount }]);
        if (impact.requiresConfirmation && !options?.allowNegative) {
          showToast('Negative balance confirmation required.', 'error'); return;
        }
      }
      const contribId = makeId('contribution');
      const prevBal = targetGoal.currentAmount;
      const nextBal = addMoney(prevBal, amount);
      const goalTx: GoalTransaction = {
        id: contribId, goalId, walletId: walletId || undefined, type: 'contribution', amount,
        note: options?.note?.trim() || (targetWallet ? `From ${targetWallet.name}` : 'Goal contribution'),
        previousBalance: prevBal, newBalance: nextBal, occurredAt: new Date().toISOString(),
      };
      if (sessionMode === 'supabase' && supabase && !queueFinancialMutation(data.profile.id, 'goal_contribution', 'upsert', {
        id: contribId, goal_id: goalId, wallet_id: walletId ?? null, amount,
        ...(options?.allowNegative ? { allow_negative: true } : {}),
        ...(goalTx.note ? { note: goalTx.note } : {}),
      }, isOnline, msg => showToast(`Sync error: ${msg}`, 'error'))) return;

      const pct = targetGoal.targetAmount > 0 ? Math.round((nextBal / targetGoal.targetAmount) * 100) : 0;
      const milestone = getGoalMilestoneCrossed(pct);
      const notificationRecords = [buildNotificationRecord(makeId('notif'), {
        title: `Goal contribution: ${targetGoal.name}`,
        body: `Added ${amount} (${nextBal} of ${targetGoal.targetAmount}).`,
        kind: 'goal', actionRoute: 'goals', entityId: goalId,
        dedupeKey: `goal-contrib-${contribId}`,
      })];
      if (milestone) notificationRecords.push(buildNotificationRecord(makeId('notif'), {
        title: milestone === 100 ? `Goal achieved: ${targetGoal.name}!` : `Goal milestone (${milestone}%): ${targetGoal.name}`,
        body: milestone === 100
          ? `You reached your target of ${targetGoal.targetAmount} for ${targetGoal.name}.`
          : `${targetGoal.name} reached ${milestone}% of its target.`,
        kind: 'goal', actionRoute: 'goals', entityId: goalId,
        dedupeKey: `goal-${goalId}-milestone-${milestone}`,
      }));
      for (const notification of notificationRecords) {
        if (!hasDuplicateNotification(data.notifications, notification.dedupeKey)) {
          queueNotificationRecord(data.profile.id, notification, isOnline,
            msg => showToast(`Goal saved; notification sync pending: ${msg}`, 'error'), sessionMode === 'supabase', data.profile.pushNotificationsEnabled);
        }
      }
      setData(prev => ({
        ...prev,
        goals: prev.goals.map(g => g.id === goalId ? { ...g, currentAmount: nextBal } : g),
        goalTransactions: [goalTx, ...(prev.goalTransactions ?? [])],
        wallets: walletId
          ? prev.wallets.map(w => w.id === walletId ? { ...w, balance: addMoney(w.balance, -amount) } : w)
          : prev.wallets,
        notifications: [...notificationRecords.filter(n => !hasDuplicateNotification(prev.notifications, n.dedupeKey)), ...prev.notifications],
      }));
      showToast('Contribution added to goal', 'success');
    },
    [data.goals, data.notifications, data.profile.id, data.profile.pushNotificationsEnabled, data.wallets, isOnline, sessionMode, showToast],
  );

  const deleteGoal = useCallback(
    async (id: string): Promise<boolean> => {
      const goal = data.goals.find(g => g.id === id);
      if (!goal) return false;
      if (goal.currentAmount !== 0) {
        showToast('Funded goals cannot be deleted.', 'error');
        return false;
      }

      if (sessionMode === 'supabase') {
        const client = supabase;
        if (!client) {
          showToast('Could not delete goal: cloud connection is unavailable.', 'error');
          return false;
        }
        const result = await deleteGoalAndCleanupMedia({
          deleteGoal: async () => {
            const { error } = await client.rpc('delete_empty_goal', {
              p_goal: id,
              p_user: data.profile.id,
            });
            if (error) throw error;
            return true;
          },
          imageUrl: goal.imageUrl,
          deleteMedia: async (urlOrPath) =>
            urlOrPath ? deleteUserMedia(urlOrPath) : true,
        });
        if (!result.deleted) {
          showToast('Could not delete goal. Your goal and image were kept; please retry.', 'error');
          return false;
        }
        setData((prev) => ({ ...prev, goals: prev.goals.filter((g) => g.id !== id) }));
        showToast(
          result.cleanupPending
            ? 'Goal deleted, but its private image needs cleanup.'
            : 'Goal deleted',
          result.cleanupPending ? 'error' : 'info',
        );
        return true;
      }

      setData((prev) => ({ ...prev, goals: prev.goals.filter((g) => g.id !== id) }));
      if (goal.imageUrl) await deleteUserMedia(goal.imageUrl);
      showToast('Goal deleted', 'info');
      return true;
    },
    [data.goals, data.profile.id, sessionMode, showToast],
  );

  // Assets & Liabilities
  const addAssetLiability = useCallback(
    (item: Omit<AssetLiability, 'id'>) => {
      const id = makeId('al');
      setData((prev) => ({
        ...prev,
        assetsLiabilities: [...prev.assetsLiabilities, { ...item, id }],
      }));
      showToast(`${item.kind === 'asset' ? 'Asset' : 'Liability'} added`, 'success');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase.from('assets_liabilities').insert({
            id,
            user_id: data.profile.id,
            name: item.name,
            kind: item.kind,
            category: item.category,
            value: item.value,
            icon: item.icon,
          }),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  const deleteAssetLiability = useCallback(
    (id: string) => {
      setData((prev) => ({
        ...prev,
        assetsLiabilities: prev.assetsLiabilities.filter((a) => a.id !== id),
      }));
      showToast('Item removed', 'info');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase.from('assets_liabilities').delete().eq('id', id).eq('user_id', data.profile.id),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  // Investments
  const addInvestment = useCallback(
    (inv: Omit<Investment, 'id'>) => {
      const id = makeId('inv');
      setData((prev) => ({
        ...prev,
        investments: [...prev.investments, { ...inv, id }],
      }));
      showToast(`Holding "${inv.name}" added`, 'success');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase.from('investments').insert({
            id,
            user_id: data.profile.id,
            name: inv.name,
            asset_type: inv.assetType,
            invested_amount: inv.investedAmount,
            current_value: inv.currentValue,
            purchased_at: inv.purchasedAt,
            notes: inv.notes ?? null,
          }),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  const updateInvestmentValue = useCallback(
    (id: string, currentValue: number) => {
      setData((prev) => ({
        ...prev,
        investments: prev.investments.map((i) => (i.id === id ? { ...i, currentValue } : i)),
      }));
      showToast('Valuation updated', 'success');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase
            .from('investments')
            .update({ current_value: currentValue })
            .eq('id', id)
            .eq('user_id', data.profile.id),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  const deleteInvestment = useCallback(
    (id: string) => {
      setData((prev) => ({
        ...prev,
        investments: prev.investments.filter((i) => i.id !== id),
      }));
      showToast('Holding removed', 'info');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase.from('investments').delete().eq('id', id).eq('user_id', data.profile.id),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  // Subscriptions
  const addSubscription = useCallback(
    (sub: Omit<Subscription, 'id'>) => {
      const id = makeId('sub');
      const color = sub.color ?? '#A791FF';
      setData((prev) => ({
        ...prev,
        subscriptions: [...prev.subscriptions, { ...sub, color, id }],
      }));
      showToast(`Subscription "${sub.name}" added`, 'success');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase.from('subscriptions').insert({
            id,
            user_id: data.profile.id,
            name: sub.name,
            amount: sub.amount,
            billing_cycle: sub.billingCycle,
            next_renewal_date: sub.nextRenewalDate,
            status: sub.status,
            category_id: sub.categoryId ?? null,
            wallet_id: sub.walletId ?? null,
            icon: sub.icon,
            color,
          }),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  const recordSubscriptionPayment = useCallback(
    (subscriptionId: string, amount: number, walletId: string, paidAt: string, options?: { allowNegative?: boolean }) => {
      const subscription = data.subscriptions.find(item => item.id === subscriptionId);
      const wallet = data.wallets.find(item => item.id === walletId);
      const cleanAmount = Math.round(amount * 100) / 100;
      const paidTimestamp = new Date(paidAt);
      if (!subscription || subscription.status !== 'active') { showToast('Choose an active subscription.', 'error'); return false; }
      if (!wallet) { showToast('Choose a valid payment wallet.', 'error'); return false; }
      if (wallet.currency !== data.profile.currency) { showToast('Choose a wallet using your profile currency for this payment.', 'error'); return false; }
      if (!Number.isFinite(cleanAmount) || cleanAmount <= 0 || cleanAmount > 999999999999.99 || Number(cleanAmount.toFixed(2)) !== cleanAmount) {
        showToast('Enter a valid payment amount with at most two decimals.', 'error'); return false;
      }
      if (!paidAt || Number.isNaN(paidTimestamp.getTime())) { showToast('Choose a valid payment date and time.', 'error'); return false; }
      const impact = evaluateNegativeBalanceImpact(data.wallets, [{ walletId, delta: -cleanAmount }]);
      if (impact.requiresConfirmation && !options?.allowNegative) {
        showToast('This payment will make the wallet balance negative. Confirm to continue.', 'error'); return false;
      }
      const paymentId = makeId('subpay');
      const transactionId = makeId('tx');
      const transaction: Transaction = {
        id: transactionId, type: 'expense', amount: cleanAmount, description: subscription.name,
        categoryId: subscription.categoryId, walletId, occurredAt: paidTimestamp.toISOString(),
        memo: 'Subscription payment',
        financialRecordId: paymentId,
        financialRecordKind: 'subscription',
      };
      const payment: SubscriptionPayment = {
        id: paymentId, subscriptionId, walletId, transactionId, amount: cleanAmount,
        currency: data.profile.currency, paidAt: paidTimestamp.toISOString(), status: 'paid',
      };
      if (sessionMode === 'supabase' && supabase && !queueFinancialMutation(data.profile.id,
        'subscription_payment', 'upsert', {
          payment_id: paymentId, subscription_id: subscriptionId, wallet_id: walletId,
          amount: cleanAmount, currency: data.profile.currency, paid_at: paidTimestamp.toISOString(),
          idempotency_key: paymentId, transaction: transactionRow(transaction, data.profile.id, Boolean(options?.allowNegative)),
        }, isOnline, msg => showToast(`Sync error: ${msg}`, 'error'))) return false;
      const paymentNotification = buildNotificationRecord(makeId('notif'), {
        title: `Subscription payment recorded: ${subscription.name}`,
        body: `${cleanAmount.toFixed(2)} ${data.profile.currency} paid from ${wallet.name}.`,
        kind: 'transaction',
        actionRoute: 'subscriptions',
        entityId: paymentId,
        dedupeKey: `subscription-payment-${paymentId}`,
      });
      let paymentNotificationQueued = false;
      if (sessionMode === 'supabase' && supabase) {
        try {
          enqueueOfflineMutation(data.profile.id, {
            id: makeId('mutation'), table: 'notifications', operation: 'insert',
            payload: {
              id: paymentNotification.id, user_id: data.profile.id,
              title: paymentNotification.title, body: paymentNotification.body,
              kind: paymentNotification.kind, is_read: false,
              action_route: paymentNotification.actionRoute,
              dedupe_key: paymentNotification.dedupeKey, entity_id: paymentNotification.entityId,
            },
            queuedAt: new Date().toISOString(),
          });
          paymentNotificationQueued = true;
        } catch (err) {
          showToast(`Payment saved, but notification could not be queued: ${String(err)}`, 'error');
        }
      }
      if (sessionMode === 'supabase' && paymentNotificationQueued) {
        queuePushDelivery(data.profile.id, paymentNotification, data.profile.pushNotificationsEnabled,
          msg => showToast(`Payment saved; push delivery failed: ${msg}`, 'error'));
        if (isOnline) void flushOfflineQueue(data.profile.id).catch(err => showToast(String(err), 'error'));
      }
      setData(prev => ({
        ...prev,
        transactions: [transaction, ...prev.transactions],
        subscriptionPayments: [payment, ...(prev.subscriptionPayments ?? [])],
        wallets: prev.wallets.map(item => item.id === walletId ? { ...item, balance: addMoney(item.balance, -cleanAmount) } : item),
        notifications: hasDuplicateNotification(prev.notifications, paymentNotification.dedupeKey)
          ? prev.notifications : [paymentNotification, ...prev.notifications],
      }));
      showToast('Subscription payment recorded', 'success');
      return true;
    },
    [data.profile.currency, data.profile.id, data.profile.pushNotificationsEnabled, data.subscriptions, data.wallets, isOnline, sessionMode, showToast],
  );

  const reverseSubscriptionPayment = useCallback(
    (paymentId: string) => {
      const payment = (data.subscriptionPayments ?? []).find(item => item.id === paymentId);
      if (!payment || payment.status === 'reversed') return;
      if (sessionMode === 'supabase' && supabase && !queueFinancialMutation(data.profile.id,
        'subscription_payment_reversal', 'upsert', { payment_id: paymentId },
        isOnline, msg => showToast(`Sync error: ${msg}`, 'error'))) return;
      setData(prev => ({
        ...prev,
        subscriptionPayments: (prev.subscriptionPayments ?? []).map(item => item.id === paymentId
          ? { ...item, status: 'reversed', reversedAt: new Date().toISOString() } : item),
        transactions: prev.transactions.filter(item => item.id !== payment.transactionId),
        wallets: payment.walletId ? prev.wallets.map(item => item.id === payment.walletId
          ? { ...item, balance: addMoney(item.balance, payment.amount) } : item) : prev.wallets,
      }));
      showToast('Subscription payment reversed', 'success');
    },
    [data.profile.id, data.subscriptionPayments, isOnline, sessionMode, showToast],
  );

  const updateSubscription = useCallback(
    (sub: Subscription) => {
      if (!sub.name.trim() || !Number.isFinite(sub.amount) || sub.amount <= 0) return;
      const clean: Subscription = {
        ...sub,
        name: sub.name.trim(),
        color: sub.color ?? '#A791FF',
      };
      setData((prev) => ({
        ...prev,
        subscriptions: prev.subscriptions.map((s) => (s.id === clean.id ? clean : s)),
      }));
      showToast('Subscription updated', 'success');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase
            .from('subscriptions')
            .update({
              name: clean.name,
              amount: clean.amount,
              billing_cycle: clean.billingCycle,
              next_renewal_date: clean.nextRenewalDate,
              status: clean.status,
              category_id: clean.categoryId ?? null,
              wallet_id: clean.walletId ?? null,
              icon: clean.icon,
              color: clean.color,
            })
            .eq('id', clean.id)
            .eq('user_id', data.profile.id),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  const toggleSubscriptionStatus = useCallback(
    (id: string) => {
      const current = data.subscriptions.find((s) => s.id === id);
      const nextStatus = current?.status === 'active' ? 'cancelled' : 'active';
      setData((prev) => ({
        ...prev,
        subscriptions: prev.subscriptions.map((s) =>
          s.id === id ? { ...s, status: nextStatus } : s,
        ),
      }));
      showToast('Subscription status updated', 'info');
      if (sessionMode === 'supabase' && supabase && current) {
        void runSupabaseSync(
          supabase
            .from('subscriptions')
            .update({ status: nextStatus })
            .eq('id', id)
            .eq('user_id', data.profile.id),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, data.subscriptions, sessionMode, showToast],
  );

  const deleteSubscription = useCallback(
    (id: string) => {
      setData((prev) => ({
        ...prev,
        subscriptions: prev.subscriptions.filter((s) => s.id !== id),
      }));
      showToast('Subscription deleted', 'info');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase.from('subscriptions').delete().eq('id', id).eq('user_id', data.profile.id),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  // Bills
  const updateBill = useCallback((bill: Bill) => {
    const old = data.bills.find(b => b.id === bill.id);
    if (!old || old.status === 'paid' || !bill.name.trim() || !Number.isFinite(bill.amount)
      || bill.amount <= 0 || Number(bill.amount.toFixed(2)) !== bill.amount) return false;
    const next = { ...old, name: bill.name.trim(), amount: bill.amount, dueDate: bill.dueDate,
      categoryId: bill.categoryId, walletId: bill.walletId };
    if (sessionMode === 'supabase' && supabase && !queueFinancialMutation(data.profile.id, 'financial_edit', 'upsert', {
      id: bill.id, kind: 'bill', row: billRow(next, data.profile.id), expected: billRow(old, data.profile.id),
    }, isOnline, msg => showToast(`Sync error: ${msg}`, 'error'))) return false;
    setData(prev => ({ ...prev, bills: prev.bills.map(b => b.id === next.id ? next : b) }));
    showToast('Bill updated');
    return true;
  }, [data.bills, data.profile.id, isOnline, sessionMode, showToast]);

  const addBill = useCallback(
    (bill: Omit<Bill, 'id'>) => {
      const id = makeId('bill');
      if (sessionMode === 'supabase' && supabase && !queueFinancialMutation(data.profile.id, 'bills', 'upsert',
        billRow({ ...bill, id }, data.profile.id), isOnline, msg => showToast(`Sync error: ${msg}`, 'error'))) return;
      setData((prev) => ({ ...prev, bills: [...prev.bills, { ...bill, id }] }));
      showToast(`Bill "${bill.name}" added`, 'success');
    },
    [data.profile.id, isOnline, sessionMode, showToast],
  );

  const markBillPaid = useCallback(
    (id: string, options?: { allowNegative?: boolean }) => {
      const target = data.bills.find((b) => b.id === id);
      if (!target || target.status === 'paid') return;
      const paidAt = new Date().toISOString();
      const wallet = target.walletId
        ? data.wallets.find((w) => w.id === target.walletId)
        : data.wallets[0];
      if (!wallet) { showToast('Select an existing wallet before paying this bill.', 'error'); return; }
      const impact = evaluateNegativeBalanceImpact(data.wallets, [
        { walletId: wallet.id, delta: -target.amount },
      ]);
      if (impact.requiresConfirmation && !options?.allowNegative) {
        showToast('Negative balance confirmation required.', 'error');
        return;
      }
      const billsCategory = data.categories.find(
        (c) => c.type === 'expense' && c.name.toLowerCase().includes('bill'),
      );
      const txId = makeId('tx');
      const newTx: Transaction | null = wallet
        ? {
            id: txId,
            type: 'expense',
            amount: target.amount,
            description: target.name,
            categoryId: target.categoryId ?? billsCategory?.id,
            walletId: wallet.id,
            occurredAt: paidAt,
            memo: 'Bill payment',
            financialRecordId: id,
            financialRecordKind: 'bill',
          }
        : null;

      if (sessionMode === 'supabase' && supabase && newTx && !queueFinancialMutation(data.profile.id,
        'financial_payment', 'upsert', { id: newTx.id, kind: 'bill', record_id: id,
          transaction: transactionRow(newTx, data.profile.id, Boolean(options?.allowNegative)) }, isOnline,
        msg => showToast(`Sync error: ${msg}`, 'error'))) return;

      const billNotification = buildNotificationRecord(makeId('notif'), {
        title: `Bill paid: ${target.name}`,
        body: `${target.amount.toFixed(2)} ${wallet.currency} paid from ${wallet.name}.`,
        kind: 'bill', actionRoute: 'bills', entityId: id, dedupeKey: `bill-paid-${id}`,
      });
      if (!hasDuplicateNotification(data.notifications, billNotification.dedupeKey)) {
        queueNotificationRecord(data.profile.id, billNotification, isOnline,
          msg => showToast(`Bill saved; notification sync pending: ${msg}`, 'error'), sessionMode === 'supabase', data.profile.pushNotificationsEnabled);
      }
      setData(prev => ({
        ...prev,
        bills: prev.bills.map(b => b.id === id ? { ...b, status: 'paid', paidAt } : b),
        wallets: prev.wallets.map(w => w.id === wallet.id ? { ...w, balance: addMoney(w.balance, -target.amount) } : w),
        transactions: newTx ? [newTx, ...prev.transactions] : prev.transactions,
        notifications: hasDuplicateNotification(prev.notifications, billNotification.dedupeKey)
          ? prev.notifications : [billNotification, ...prev.notifications],
      }));
      showToast('Bill marked as paid', 'success');

    },
    [data.bills, data.categories, data.notifications, data.profile.id, data.profile.pushNotificationsEnabled, data.wallets, isOnline, sessionMode, showToast],
  );

  const deleteBill = useCallback(
    (id: string) => {
      const bill = data.bills.find(b => b.id === id);
      if (!bill) return;
      if (bill.status === 'paid') { showToast('Paid bills retain their payment history.', 'error'); return; }
      if (sessionMode === 'supabase' && supabase && !queueFinancialMutation(data.profile.id, 'bills', 'delete',
        billRow(bill, data.profile.id), isOnline, msg => showToast(`Sync error: ${msg}`, 'error'))) return;
      setData((prev) => ({ ...prev, bills: prev.bills.filter((b) => b.id !== id) }));
      showToast('Bill deleted', 'info');
    },
    [data.bills, data.profile.id, isOnline, sessionMode, showToast],
  );

  // Loans
  const updateLoan = useCallback((loan: Loan) => {
    const old = data.loans.find(l => l.id === loan.id);
    if (!old || !loan.name.trim() || !loan.counterparty.trim() || !Number.isFinite(loan.totalAmount)
      || loan.totalAmount <= 0 || Number(loan.totalAmount.toFixed(2)) !== loan.totalAmount) return false;
    const remaining = addMoney(loan.totalAmount, -(old.totalAmount - old.remainingAmount));
    if (remaining < 0) return false;
    const next: Loan = {
      ...old,
      name: loan.name.trim(),
      counterparty: loan.counterparty.trim(),
      totalAmount: loan.totalAmount,
      remainingAmount: remaining,
      interestRate: loan.interestRate ?? old.interestRate ?? 0,
      interestRatePeriod: loan.interestRatePeriod ?? old.interestRatePeriod ?? 'annual',
      calculationMethod: loan.calculationMethod ?? old.calculationMethod ?? 'reducing_balance',
      durationMonths: loan.durationMonths ?? old.durationMonths,
      startDate: loan.startDate ?? old.startDate,
      nextPaymentDate: loan.nextPaymentDate ?? old.nextPaymentDate,
      description: loan.description?.trim() || undefined,
      dueDate: loan.dueDate,
      walletId: loan.walletId,
    };
    if (sessionMode === 'supabase' && supabase && !queueFinancialMutation(data.profile.id, 'financial_edit', 'upsert', {
      id: loan.id, kind: 'loan', row: loanRow(next, data.profile.id), expected: loanRow(old, data.profile.id),
    }, isOnline, msg => showToast(`Sync error: ${msg}`, 'error'))) return false;
    setData(prev => ({ ...prev, loans: prev.loans.map(l => l.id === next.id ? next : l) }));
    showToast('Loan updated');
    return true;
  }, [data.loans, data.profile.id, isOnline, sessionMode, showToast]);

  const addLoan = useCallback(
    (loan: Omit<Loan, 'id'>) => {
      const id = makeId('loan');
      if (sessionMode === 'supabase' && supabase && !queueFinancialMutation(data.profile.id, 'loans', 'upsert',
        loanRow({ ...loan, id }, data.profile.id), isOnline, msg => showToast(`Sync error: ${msg}`, 'error'))) return;
      setData((prev) => ({ ...prev, loans: [...prev.loans, { ...loan, id }] }));
      showToast(`Loan "${loan.name}" added`, 'success');
    },
    [data.profile.id, isOnline, sessionMode, showToast],
  );

  const recordLoanRepayment = useCallback(
    (loanId: string, amount: number, options?: { allowNegative?: boolean; description?: string }) => {
      if (!Number.isFinite(amount) || amount <= 0) return;
      const loan = data.loans.find((l) => l.id === loanId);
      if (!loan) return;
      const applied = Math.round(amount * 100) / 100;
      if (applied <= 0) return;
      const breakdown = computeLoanRepaymentBreakdown(loan, applied);
      if (breakdown.excessAmount > 0) {
        showToast(`Payment exceeds the remaining principal and calculated interest by ${breakdown.excessAmount.toFixed(2)}. Reduce the amount and try again.`, 'error');
        return;
      }
      const nextRemaining = breakdown.nextRemainingBalance;
      const wallet = loan.walletId
        ? data.wallets.find((w) => w.id === loan.walletId)
        : data.wallets[0];
      if (!wallet) { showToast('Select an existing wallet before recording repayment.', 'error'); return; }
      const isOwedByMe = loan.direction === 'owed_by_me';
      if (isOwedByMe) {
        const impact = evaluateNegativeBalanceImpact(data.wallets, [
          { walletId: wallet.id, delta: -applied },
        ]);
        if (impact.requiresConfirmation && !options?.allowNegative) {
          showToast('Negative balance confirmation required.', 'error');
          return;
        }
      }
      const nextBalance = wallet
        ? isOwedByMe
          ? addMoney(wallet.balance, -applied)
          : addMoney(wallet.balance, applied)
        : undefined;
      const nowIso = new Date().toISOString();
      const payment: Transaction = {
        id: makeId('tx'), type: isOwedByMe ? 'expense' : 'income', amount: applied,
        description: loan.name, walletId: wallet.id, occurredAt: nowIso,
        memo: options?.description?.trim() || (isOwedByMe ? 'Loan repayment' : 'Debt payment received'),
        financialRecordId: loanId, financialRecordKind: 'loan',
      };
      const loanTx: LoanTransaction = {
        id: payment.id,
        loanId,
        walletId: wallet.id,
        txType: 'repayment',
        amount: applied,
        principalAmount: breakdown.principalAmount,
        interestAmount: breakdown.interestAmount,
        remainingBalance: nextRemaining,
        description: options?.description?.trim() || (isOwedByMe ? 'Repayment' : 'Debt payment received'),
        occurredAt: nowIso,
      };

      if (sessionMode === 'supabase' && supabase && !queueFinancialMutation(data.profile.id,
        'financial_payment', 'upsert', { id: payment.id, kind: 'loan', record_id: loanId,
          transaction: transactionRow(payment, data.profile.id, Boolean(options?.allowNegative)),
          loan_history: {
            id: loanTx.id, user_id: data.profile.id, loan_id: loanTx.loanId,
            wallet_id: loanTx.walletId ?? null, tx_type: loanTx.txType,
            amount: loanTx.amount, principal_amount: loanTx.principalAmount,
            interest_amount: loanTx.interestAmount, remaining_balance: loanTx.remainingBalance,
            description: loanTx.description ?? null, occurred_at: loanTx.occurredAt,
          } }, isOnline,
        msg => showToast(`Sync error: ${msg}`, 'error'))) return;

      const kindLabel = isOwedByMe ? 'loan' : 'debt';
      const repayNotif = buildNotificationRecord(makeId('notif'), {
        title: nextRemaining === 0
          ? `${isOwedByMe ? 'Loan fully repaid' : 'Debt settled'}: ${loan.name}`
          : `${isOwedByMe ? 'Loan' : 'Debt'} payment recorded: ${loan.name}`,
        body: nextRemaining === 0
          ? `${loan.name} has been settled in full.`
          : `Recorded ${applied}. Remaining balance: ${nextRemaining}.`,
        kind: kindLabel, actionRoute: 'loans', entityId: loanId,
        dedupeKey: `loan-repay-${payment.id}`,
      });
      if (!hasDuplicateNotification(data.notifications, repayNotif.dedupeKey)) {
        queueNotificationRecord(data.profile.id, repayNotif, isOnline,
          msg => showToast(`Repayment saved; notification sync pending: ${msg}`, 'error'), sessionMode === 'supabase', data.profile.pushNotificationsEnabled);
      }
      setData(prev => ({
        ...prev,
        transactions: [payment, ...prev.transactions],
        loanTransactions: [loanTx, ...(prev.loanTransactions ?? [])],
        loans: prev.loans.map(l => l.id === loanId ? { ...l, remainingAmount: nextRemaining } : l),
        wallets: wallet && nextBalance !== undefined
          ? prev.wallets.map(w => w.id === wallet.id ? { ...w, balance: nextBalance } : w)
          : prev.wallets,
        notifications: hasDuplicateNotification(prev.notifications, repayNotif.dedupeKey)
          ? prev.notifications : [repayNotif, ...prev.notifications],
      }));
      showToast(isOwedByMe ? 'Repayment recorded' : 'Payment received recorded', 'success');

    },
    [data.loans, data.notifications, data.profile.id, data.profile.pushNotificationsEnabled, data.wallets, isOnline, sessionMode, showToast],
  );

  const recordLoanAdjustment = useCallback(
    (loanId: string, txType: 'interest' | 'adjustment', amount: number, description?: string) => {
      if (!Number.isFinite(amount) || amount === 0
        || Math.abs(amount) > 999999999999.99
        || Number(amount.toFixed(2)) !== amount
        || (txType === 'interest' && amount < 0)) {
        showToast(txType === 'interest'
          ? 'Interest must be a positive amount with at most two decimals.'
          : 'Adjustment must be non-zero and have at most two decimals.', 'error');
        return;
      }
      const loan = data.loans.find((l) => l.id === loanId);
      if (!loan) { showToast('Loan not found.', 'error'); return; }
      const cleanAmt = amount;
      const nextRemaining = addMoney(loan.remainingAmount, cleanAmt);
      if (nextRemaining < 0) {
        showToast('Adjustment cannot reduce the remaining balance below zero.', 'error');
        return;
      }
      const nowIso = new Date().toISOString();
      const entry: LoanTransaction = {
        id: makeId('ltx'),
        loanId,
        txType,
        amount: Math.abs(cleanAmt),
        principalAmount: txType === 'adjustment' ? cleanAmt : 0,
        interestAmount: txType === 'interest' ? cleanAmt : 0,
        remainingBalance: nextRemaining,
        description: description?.trim() || (txType === 'interest' ? 'Interest charge' : 'Balance adjustment'),
        occurredAt: nowIso,
      };
      if (sessionMode === 'supabase' && supabase && !queueFinancialMutation(
        data.profile.id, 'loan_adjustment', 'upsert',
        { id: entry.id, loan_id: loanId, tx_type: txType, amount: cleanAmt,
          description: entry.description ?? null },
        isOnline, (msg) => showToast(`Sync error: ${msg}`, 'error'),
      )) return;
      const adjustmentNotification = buildNotificationRecord(makeId('notif'), {
        title: txType === 'interest' ? `Interest added: ${loan.name}` : `Loan balance adjusted: ${loan.name}`,
        body: `${entry.description}. Remaining balance: ${nextRemaining}.`,
        kind: 'loan', actionRoute: 'loans', entityId: loanId,
        dedupeKey: `loan-adjustment-${entry.id}`,
      });
      if (!hasDuplicateNotification(data.notifications, adjustmentNotification.dedupeKey)) {
        queueNotificationRecord(data.profile.id, adjustmentNotification, isOnline,
          msg => showToast(`Loan updated; notification sync pending: ${msg}`, 'error'), sessionMode === 'supabase', data.profile.pushNotificationsEnabled);
      }
      setData(prev => ({
        ...prev,
        loans: prev.loans.map(l => l.id === loanId ? { ...l, remainingAmount: nextRemaining } : l),
        loanTransactions: [entry, ...(prev.loanTransactions ?? [])],
        notifications: hasDuplicateNotification(prev.notifications, adjustmentNotification.dedupeKey)
          ? prev.notifications : [adjustmentNotification, ...prev.notifications],
      }));
      showToast(txType === 'interest' ? 'Interest entry recorded' : 'Loan adjustment recorded', 'info');
    },
    [data.loans, data.notifications, data.profile.id, data.profile.pushNotificationsEnabled, isOnline, sessionMode, showToast],
  );

  const deleteLoan = useCallback(
    (id: string) => {
      const loan = data.loans.find(l => l.id === id);
      if (!loan) return;
      if (loan.remainingAmount !== loan.totalAmount) {
        showToast('Loans with repayments retain their payment history.', 'error'); return;
      }
      if (sessionMode === 'supabase' && supabase && !queueFinancialMutation(data.profile.id, 'loans', 'delete',
        loanRow(loan, data.profile.id), isOnline, msg => showToast(`Sync error: ${msg}`, 'error'))) return;
      setData((prev) => ({ ...prev, loans: prev.loans.filter((l) => l.id !== id) }));
      showToast('Loan removed', 'info');
    },
    [data.loans, data.profile.id, isOnline, sessionMode, showToast],
  );

  // Categories
  const addCategory = useCallback(
    (cat: Omit<Category, 'id' | 'sortOrder'>) => {
      const id = makeId('cat');
      const sortOrder = data.categories.length + 1;
      setData((prev) => ({
        ...prev,
        categories: [...prev.categories, { ...cat, id, sortOrder }],
      }));
      showToast(`Category "${cat.name}" added`, 'success');
      if (sessionMode === 'supabase' && supabase) {
        const userId = data.profile.id;
        const payload = {
          id,
          user_id: userId,
          name: cat.name,
          type: cat.type,
          icon: cat.icon,
          color: cat.color,
          sort_order: sortOrder,
        };
        if (!isOnline) {
          enqueueOfflineMutation(userId, {
            id: `cat-insert-${id}`,
            table: 'categories',
            operation: 'insert',
            payload,
            queuedAt: new Date().toISOString(),
          });
          return;
        }
        void runSupabaseSync(
          supabase.from('categories').insert(payload),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.categories.length, data.profile.id, isOnline, sessionMode, showToast],
  );

  const updateCategory = useCallback(
    (id: string, patch: Partial<Pick<Category, 'name' | 'type' | 'icon' | 'color'>>) => {
      const cleanPatch = {
        ...patch,
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      };
      if (cleanPatch.name !== undefined && !cleanPatch.name) return;

      setData((prev) => ({
        ...prev,
        categories: prev.categories.map((c) => (c.id === id ? { ...c, ...cleanPatch } : c)),
      }));
      showToast('Category updated', 'success');

      if (sessionMode === 'supabase' && supabase) {
        const userId = data.profile.id;
        if (!isOnline) {
          enqueueOfflineMutation(userId, {
            id: `cat-update-${id}`,
            table: 'categories',
            operation: 'update',
            payload: cleanPatch,
            match: { id, user_id: userId },
            queuedAt: new Date().toISOString(),
          });
          return;
        }
        void runSupabaseSync(
          supabase.from('categories').update(cleanPatch).eq('id', id).eq('user_id', userId),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, isOnline, sessionMode, showToast],
  );

  const reorderCategory = useCallback(
    (id: string, direction: 'up' | 'down') => {
      const target = data.categories.find((c) => c.id === id);
      if (!target) return;
      const sameType = data.categories.filter((c) => c.type === target.type);
      const idx = sameType.findIndex((c) => c.id === id);
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= sameType.length) return;

      const updatedSame = [...sameType];
      [updatedSame[idx], updatedSame[swapIdx]] = [updatedSame[swapIdx], updatedSame[idx]];
      const reindexed = updatedSame.map((c, i) => ({ ...c, sortOrder: i + 1 }));
      const otherType = data.categories.filter((c) => c.type !== target.type);

      setData((prev) => ({ ...prev, categories: [...reindexed, ...otherType] }));

      if (sessionMode === 'supabase' && supabase) {
        const userId = data.profile.id;
        const onErr = (msg: string) => showToast(`Sync error: ${msg}`, 'error');
        for (const c of reindexed) {
          void runSupabaseSync(
            supabase
              .from('categories')
              .update({ sort_order: c.sortOrder })
              .eq('id', c.id)
              .eq('user_id', userId),
            onErr,
          );
        }
      }
    },
    [data.categories, data.profile.id, sessionMode, showToast],
  );

  const deleteCategory = useCallback(
    (id: string) => {
      pendingDeletedCategoryIdsRef.current.add(id);
      setData((prev) => ({
        ...prev,
        categories: prev.categories.filter((c) => c.id !== id),
      }));
      showToast('Category deleted', 'info');
      if (sessionMode === 'supabase' && supabase) {
        const userId = data.profile.id;
        if (!isOnline) {
          enqueueOfflineMutation(userId, {
            id: `cat-delete-${id}`,
            table: 'categories',
            operation: 'delete',
            payload: {},
            match: { id, user_id: userId },
            queuedAt: new Date().toISOString(),
          });
          return;
        }
        void runSupabaseSync(
          supabase
            .from('categories')
            .delete()
            .eq('id', id)
            .eq('user_id', userId)
            .then((res) => {
              if (!res.error) pendingDeletedCategoryIdsRef.current.delete(id);
              return res;
            }),
          (msg) => {
            pendingDeletedCategoryIdsRef.current.delete(id);
            showToast(`Sync error: ${msg}`, 'error');
          },
        );
      }
    },
    [data.profile.id, isOnline, sessionMode, showToast],
  );

  const runSavingChallenge = useCallback(async (action: ChallengeAction) => {
    if (sessionMode === 'demo') {
      try {
        setData(applyChallengeAction(data, action));
      } catch (error) {
        if (action.kind === 'save' && error instanceof Error && error.message.includes('Insufficient')) {
          const id = action.operationId;
          setData(prev => prev.notifications.some(n => n.id === id) ? prev : { ...prev,
            notifications: [{ id, title: 'Insufficient wallet balance', body: 'Savings transfer could not be completed.',
              kind: 'system', isRead: false, actionRoute: 'saving-challenges', createdAt: action.at }, ...prev.notifications] });
        }
        throw error;
      }
      return;
    }
    if (sessionMode !== 'supabase' || !supabase || !isOnline)
      throw new Error('Connect to the internet to update a savings challenge.');
    if ((action.kind === 'save' || action.kind === 'undo' || action.kind === 'delete') && loadOfflineQueue(data.profile.id).length)
      throw new Error('Sync or resolve pending ledger changes before transferring savings.');
    const { data: result, error } = action.kind === 'delete'
      ? await supabase.rpc('delete_saving_challenge', { p_goal: action.id, p_user: data.profile.id })
      : await supabase.rpc('apply_saving_challenge', { p_user: data.profile.id, p_action: action });
    if (error) throw new Error(error.message);
    const remote = await fetchOrSeedUserDataset(data.profile.id, data.profile.email, data.profile.fullName);
    setData(prev => ({
      ...mergeCloudWithPendingOffline(remote, prev, loadOfflineQueue(data.profile.id)),
      profile: { ...remote.profile, authProvider: prev.profile.authProvider },
    }));
    if (result?.error) throw new Error(result.error);
  }, [data, sessionMode, isOnline]);

  const refreshFromCloud = useCallback(async () => {
    if (sessionMode !== 'supabase' || !supabase || !data.profile.id) return;
    const userId = data.profile.id;
    try {
      const remote = await fetchOrSeedUserDataset(
        userId,
        data.profile.email,
        data.profile.fullName,
      );
      setData((prev) => {
        // A manual refresh can finish after sign-out or an account switch.
        if (prev.profile.id !== userId) return prev;
        const merged = mergeCloudWithPendingOffline(remote, prev, loadOfflineQueue(userId));
        return {
          ...merged,
          categories: merged.categories.filter(
            (c) => !pendingDeletedCategoryIdsRef.current.has(c.id),
          ),
          profile: { ...remote.profile, authProvider: prev.profile.authProvider },
        };
      });
    } catch {
      // ignore transient refresh failure
    }
  }, [data.profile.email, data.profile.fullName, data.profile.id, sessionMode]);

  // Notifications
  const queueNotificationMutation = useCallback((
    mutation: {
      operation: 'insert' | 'update' | 'delete';
      payload: Record<string, unknown>;
      match?: Record<string, unknown>;
    },
    flush = true,
  ): boolean => {
    if (sessionMode !== 'supabase' || !supabase) return true;
    try {
      enqueueOfflineMutation(data.profile.id, {
        id: makeId('mutation'),
        table: 'notifications',
        operation: mutation.operation,
        payload: mutation.payload,
        ...(mutation.match ? { match: mutation.match } : {}),
        queuedAt: new Date().toISOString(),
      });
      if (isOnline && flush) {
        void flushOfflineQueue(data.profile.id).catch(err =>
          showToast(`Notification sync pending: ${err instanceof Error ? err.message : String(err)}`, 'error'),
        );
      }
      return true;
    } catch (err) {
      showToast(`Could not queue notification change: ${err instanceof Error ? err.message : String(err)}`, 'error');
      return false;
    }
  }, [data.profile.id, isOnline, sessionMode, showToast]);

  const processDueRecurringWalletTransfers = useCallback(async () => {
    const now = new Date();
    const due = (data.recurringWalletTransfers ?? []).filter(schedule =>
      schedule.status === 'active' && schedule.nextRunAt && new Date(schedule.nextRunAt) <= now,
    );
    if (due.length === 0) { showToast('No recurring transfers are due right now.', 'info'); return; }
    if (sessionMode === 'supabase' && supabase) {
      for (const schedule of due) {
        const { data: result, error } = await supabase.rpc('execute_recurring_wallet_transfer', {
          p_schedule_id: schedule.id,
          p_scheduled_for: schedule.nextRunAt!,
        });
        if (error) showToast(`Recurring transfer failed: ${error.message}`, 'error');
        else if (result?.status === 'failed') showToast(`Recurring transfer failed: ${result.error ?? 'Insufficient funds or invalid wallet'}`, 'error');
      }
      await refreshFromCloud();
      return;
    }
    let wallets = [...data.wallets];
    let transactions = [...data.transactions];
    let schedules = [...(data.recurringWalletTransfers ?? [])];
    let occurrences = [...(data.recurringWalletTransferOccurrences ?? [])];
    let executed = 0;
    for (const schedule of due) {
      const source = wallets.find(wallet => wallet.id === schedule.fromWalletId);
      const destination = wallets.find(wallet => wallet.id === schedule.toWalletId);
      if (!source || !destination || source.currency !== destination.currency) continue;
      const impact = evaluateNegativeBalanceImpact(wallets, [
        { walletId: source.id, delta: -schedule.amount },
        { walletId: destination.id, delta: schedule.amount },
      ]);
      const scheduledFor = schedule.nextRunAt!;
      if (impact.requiresConfirmation && !schedule.allowNegative) {
        occurrences.unshift({
          id: makeId('occurrence'), scheduleId: schedule.id, scheduledFor,
          amount: schedule.amount, currency: schedule.currency, status: 'failed',
          errorMessage: 'Negative balance confirmation required',
          retryAfter: new Date(Date.now() + 5 * 60_000).toISOString(), createdAt: now.toISOString(),
        });
        continue;
      }
      const transactionId = makeId('tx');
      transactions.unshift({
        id: transactionId, type: 'transfer', amount: schedule.amount,
        description: schedule.description, walletId: source.id, toWalletId: destination.id,
        occurredAt: scheduledFor, memo: 'Recurring transfer', isRecurring: true,
        recurringInterval: schedule.cadence,
      });
      wallets = wallets.map(wallet => wallet.id === source.id
        ? { ...wallet, balance: addMoney(wallet.balance, -schedule.amount) }
        : wallet.id === destination.id
          ? { ...wallet, balance: addMoney(wallet.balance, schedule.amount) } : wallet);
      occurrences.unshift({
        id: makeId('occurrence'), scheduleId: schedule.id, transactionId,
        scheduledFor, amount: schedule.amount, currency: schedule.currency,
        status: 'executed', createdAt: now.toISOString(),
      });
      const nextRunAt = nextRecurringRun(scheduledFor, schedule.cadence);
      const completed = Boolean(schedule.endAt && new Date(nextRunAt) > new Date(schedule.endAt));
      schedules = schedules.map(item => item.id === schedule.id
        ? { ...item, nextRunAt: completed ? undefined : nextRunAt, status: completed ? 'completed' : 'active' }
        : item);
      executed += 1;
    }
    setData(prev => ({
      ...prev, wallets, transactions,
      recurringWalletTransfers: schedules,
      recurringWalletTransferOccurrences: occurrences,
    }));
    showToast(executed ? `${executed} recurring transfer(s) executed` : 'No recurring transfers could be executed.', executed ? 'success' : 'error');
  }, [data.recurringWalletTransfers, data.recurringWalletTransferOccurrences, data.transactions, data.wallets, refreshFromCloud, sessionMode, showToast]);

  const pushNotification = useCallback(
    (draft: NotificationDraft) => {
      if (hasDuplicateNotification(data.notifications, draft.dedupeKey)) return;
      const record = buildNotificationRecord(makeId('notif'), draft);
      if (!queueNotificationMutation({
        operation: 'insert',
        payload: {
          id: record.id,
          user_id: data.profile.id,
          title: record.title,
          body: record.body,
          kind: record.kind,
          is_read: false,
          action_route: record.actionRoute ?? null,
          dedupe_key: record.dedupeKey ?? null,
          entity_id: record.entityId ?? null,
        },
      }, false)) return;
      if (sessionMode === 'supabase') {
        queuePushDelivery(data.profile.id, record, data.profile.pushNotificationsEnabled,
          msg => showToast(`Notification saved; push delivery failed: ${msg}`, 'error'));
        if (isOnline) void flushOfflineQueue(data.profile.id).catch(err => showToast(String(err), 'error'));
      }
      setData(prev => hasDuplicateNotification(prev.notifications, draft.dedupeKey)
        ? prev
        : { ...prev, notifications: [record, ...prev.notifications] });
    },
    [data.notifications, data.profile.id, data.profile.pushNotificationsEnabled, isOnline, queueNotificationMutation, sessionMode, showToast],
  );

  const deleteNotification = useCallback(
    (id: string) => {
      if (!queueNotificationMutation({
        operation: 'delete',
        payload: {},
        match: { id, user_id: data.profile.id },
      })) return;
      setData(prev => ({ ...prev, notifications: prev.notifications.filter(n => n.id !== id) }));
    },
    [data.profile.id, queueNotificationMutation],
  );

  // Automatic budget threshold notifications (50%, 75%, 90%, 100%) with deduplication
  useEffect(() => {
    if (!data.profile.budgetWarnings || !data.profile.id) return;
    const catProgress = computeBudgetProgress(
      data.budgets,
      data.transactions,
      data.categories,
      selectedMonth,
    );
    const overallProgress = computeOverallBudgetProgress(
      data.budgets,
      data.transactions,
      selectedMonth,
    );

    const pending: NotificationDraft[] = [];
    for (const item of catProgress) {
      const crossed = getBudgetThresholdCrossed(item.percentage);
      if (!crossed) continue;
      const key = `budget-${item.budget.id}-${selectedMonth}-${crossed}`;
      if (!hasDuplicateNotification(data.notifications, key)) {
        pending.push({
          title:
            item.percentage > 100
              ? `Budget exceeded: ${item.category?.name ?? 'Category'}`
              : `Budget alert (${crossed}%): ${item.category?.name ?? 'Category'}`,
          body: `Used ${item.percentage}% (${item.spent} of ${item.budget.amount}).`,
          kind: 'budget',
          actionRoute: 'budgets',
          dedupeKey: key,
          entityId: item.budget.id,
        });
      }
    }
    if (overallProgress) {
      const crossed = getBudgetThresholdCrossed(overallProgress.percentage);
      if (crossed) {
        const key = `overall-budget-${overallProgress.budget.id}-${selectedMonth}-${crossed}`;
        if (!hasDuplicateNotification(data.notifications, key)) {
          pending.push({
            title:
              overallProgress.percentage > 100
                ? 'Overall monthly budget exceeded'
                : `Overall monthly budget at ${crossed}%`,
            body: `Total spending reached ${overallProgress.percentage}% (${overallProgress.spent} of ${overallProgress.budget.amount}).`,
            kind: 'budget',
            actionRoute: 'budgets',
            dedupeKey: key,
            entityId: overallProgress.budget.id,
          });
        }
      }
    }

    if (pending.length > 0) {
      pending.forEach((draft) => pushNotification(draft));
    }
  }, [
    data.budgets,
    data.categories,
    data.notifications,
    data.profile.budgetWarnings,
    data.profile.id,
    data.transactions,
    pushNotification,
    selectedMonth,
  ]);

  const markNotificationRead = useCallback(
    (id: string) => {
      if (!queueNotificationMutation({
        operation: 'update',
        payload: { is_read: true },
        match: { id, user_id: data.profile.id },
      })) return;
      setData(prev => ({
        ...prev,
        notifications: prev.notifications.map(n => n.id === id ? { ...n, isRead: true } : n),
      }));
    },
    [data.profile.id, queueNotificationMutation],
  );

  const markAllNotificationsRead = useCallback(() => {
    if (!queueNotificationMutation({
      operation: 'update',
      payload: { is_read: true },
      match: { user_id: data.profile.id, is_read: false },
    })) return;
    setData(prev => ({
      ...prev,
      notifications: prev.notifications.map(n => ({ ...n, isRead: true })),
    }));
    showToast('All notifications marked as read', 'info');
  }, [data.profile.id, queueNotificationMutation, showToast]);

  const clearAllNotifications = useCallback(() => {
    if (data.notifications.length === 0) return;
    if (!queueNotificationMutation({
      operation: 'delete',
      payload: {},
      match: { user_id: data.profile.id },
    })) return;
    setData(prev => ({ ...prev, notifications: [] }));
  }, [data.notifications.length, data.profile.id, queueNotificationMutation]);

  const retryPushNotification = useCallback(async (id: string) => {
    const notification = data.notifications.find(item => item.id === id);
    if (!notification) return;
    if (!data.profile.pushNotificationsEnabled) {
      showToast('Enable push notifications in Settings first.', 'info'); return;
    }
    if (sessionMode !== 'supabase' || !supabase) {
      showToast('Sign in to retry push delivery.', 'info'); return;
    }
    if (!isOnline) {
      showToast('Connect to the internet before retrying push delivery.', 'error'); return;
    }
    try {
      await flushOfflineQueue(data.profile.id);
      const { data: result, error } = await supabase.functions.invoke('send-push', {
        body: {
          userId: data.profile.id,
          notificationId: notification.id,
          title: notification.title,
          body: notification.body,
          actionRoute: notification.actionRoute ?? 'overview',
        },
      });
      if (error) throw error;
      showToast(
        result?.sent > 0
          ? `Push sent to ${result.sent} device(s)`
          : result?.failed > 0
            ? `Push failed on ${result.failed} device(s)`
            : 'No active device subscription needs delivery.',
        result?.failed > 0 ? 'error' : 'success',
      );
    } catch (err) {
      showToast(`Push retry failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }, [data.notifications, data.profile.id, data.profile.pushNotificationsEnabled, isOnline, sessionMode, showToast]);

  // Reminders & Web Push
  const addReminder = useCallback(
    (
      reminder: Omit<
        UserReminder,
        'id' | 'status' | 'nextTriggerAt' | 'lastNotifiedAt' | 'completedAt' | 'snoozedUntil'
      >,
    ) => {
      const id = makeId('rem');
      const nextTriggerAt = computeTriggerTimestamp(
        reminder.dueDate,
        reminder.reminderTime,
        reminder.timezone,
      );
      const created: UserReminder = {
        ...reminder,
        id,
        status: 'pending',
        nextTriggerAt,
        updatedAt: new Date().toISOString(),
      };
      setData((prev) => ({ ...prev, reminders: [created, ...prev.reminders] }));
      showToast(`Reminder "${reminder.title}" created`, 'success');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase.from('user_reminders').insert({
            id,
            user_id: data.profile.id,
            title: created.title,
            description: created.description ?? null,
            category: created.category,
            amount: created.amount ?? null,
            due_date: created.dueDate,
            reminder_time: created.reminderTime,
            timezone: created.timezone,
            repeat_frequency: created.repeatFrequency,
            notify_push: created.notifyPush,
            notify_in_app: created.notifyInApp,
            is_active: created.isActive,
            status: created.status,
            next_trigger_at: created.nextTriggerAt ?? null,
          }),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  const updateReminder = useCallback(
    (updated: UserReminder) => {
      const nextTriggerAt =
        updated.status === 'completed' || updated.status === 'dismissed'
          ? undefined
          : computeTriggerTimestamp(updated.dueDate, updated.reminderTime, updated.timezone);
      const next: UserReminder = {
        ...updated,
        nextTriggerAt,
        updatedAt: new Date().toISOString(),
      };
      setData((prev) => ({
        ...prev,
        reminders: prev.reminders.map((r) => (r.id === updated.id ? next : r)),
      }));
      showToast('Reminder updated', 'success');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase
            .from('user_reminders')
            .update({
              title: next.title,
              description: next.description ?? null,
              category: next.category,
              amount: next.amount ?? null,
              due_date: next.dueDate,
              reminder_time: next.reminderTime,
              timezone: next.timezone,
              repeat_frequency: next.repeatFrequency,
              notify_push: next.notifyPush,
              notify_in_app: next.notifyInApp,
              is_active: next.isActive,
              status: next.status,
              next_trigger_at: next.nextTriggerAt ?? null,
              snoozed_until: next.snoozedUntil ?? null,
              completed_at: next.completedAt ?? null,
            })
            .eq('id', next.id)
            .eq('user_id', data.profile.id),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  const deleteReminder = useCallback(
    (id: string) => {
      setData((prev) => ({ ...prev, reminders: prev.reminders.filter((r) => r.id !== id) }));
      showToast('Reminder deleted', 'info');
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase.from('user_reminders').delete().eq('id', id).eq('user_id', data.profile.id),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  const completeReminder = useCallback(
    (id: string) => {
      const target = data.reminders.find((r) => r.id === id);
      if (!target) return;
      const nowIso = new Date().toISOString();

      if (target.repeatFrequency !== 'none') {
        const { nextDueDate, nextTriggerAt } = computeNextReminderSchedule(target);
        const advanced: UserReminder = {
          ...target,
          dueDate: nextDueDate,
          nextTriggerAt: nextTriggerAt ?? undefined,
          status: 'pending',
          snoozedUntil: undefined,
          lastNotifiedAt: nowIso,
          updatedAt: nowIso,
        };
        updateReminder(advanced);
        showToast(`Completed & scheduled next (${nextDueDate})`, 'success');
      } else {
        const completed: UserReminder = {
          ...target,
          status: 'completed',
          isActive: false,
          completedAt: nowIso,
          nextTriggerAt: undefined,
          updatedAt: nowIso,
        };
        updateReminder(completed);
        showToast('Reminder completed', 'success');
      }
    },
    [data.reminders, showToast, updateReminder],
  );

  const snoozeReminder = useCallback(
    (id: string, minutes = 60) => {
      const target = data.reminders.find((r) => r.id === id);
      if (!target) return;
      const snoozedUntil = computeSnoozeUntil(minutes);
      updateReminder({
        ...target,
        status: 'snoozed',
        snoozedUntil,
        nextTriggerAt: snoozedUntil,
      });
      showToast(`Snoozed for ${minutes} minutes`, 'info');
    },
    [data.reminders, showToast, updateReminder],
  );

  const dismissReminder = useCallback(
    (id: string) => {
      const target = data.reminders.find((r) => r.id === id);
      if (!target) return;
      updateReminder({
        ...target,
        status: 'dismissed',
        isActive: false,
        nextTriggerAt: undefined,
      });
      showToast('Reminder dismissed', 'info');
    },
    [data.reminders, showToast, updateReminder],
  );

  const toggleReminderActive = useCallback(
    (id: string) => {
      const target = data.reminders.find((r) => r.id === id);
      if (!target) return;
      updateReminder({ ...target, isActive: !target.isActive });
    },
    [data.reminders, updateReminder],
  );

  const enablePushOnDevice = useCallback(async (): Promise<{ error?: string }> => {
    const res = await subscribeToWebPush();
    if (res.error || !res.subscription) {
      if (res.error) showToast(res.error, 'info');
      return { error: res.error };
    }
    const sub = res.subscription;
    const id = makeId('psub');
    const nowIso = new Date().toISOString();

    setData((prev) => ({
      ...prev,
      profile: { ...prev.profile, pushNotificationsEnabled: true },
      pushSubscriptions: [
        ...prev.pushSubscriptions.filter((s) => s.endpoint !== sub.endpoint),
        {
          id,
          endpoint: sub.endpoint,
          p256dh: sub.p256dh,
          auth: sub.auth,
          deviceLabel: sub.deviceLabel,
          userAgent: sub.userAgent,
          isActive: true,
          lastSeenAt: nowIso,
        },
      ],
    }));

    if (sessionMode === 'supabase' && supabase) {
      const onErr = (msg: string) => showToast(`Push sync error: ${msg}`, 'error');
      void runSupabaseSync(
        supabase.from('push_subscriptions').upsert(
          {
            id,
            user_id: data.profile.id,
            endpoint: sub.endpoint,
            p256dh: sub.p256dh,
            auth: sub.auth,
            device_label: sub.deviceLabel,
            user_agent: sub.userAgent,
            is_active: true,
            last_seen_at: nowIso,
          },
          { onConflict: 'user_id,endpoint' },
        ),
        onErr,
      );
      syncProfilePatch(data.profile.id, { pushNotificationsEnabled: true }, onErr);
    }

    showToast(`Push notifications enabled on ${sub.deviceLabel}`, 'success');
    return {};
  }, [data.profile.id, sessionMode, showToast]);

  const disablePushOnDevice = useCallback(async () => {
    const endpoint = await unsubscribeFromWebPush();
    setData((prev) => ({
      ...prev,
      profile: { ...prev.profile, pushNotificationsEnabled: false },
      pushSubscriptions: endpoint
        ? prev.pushSubscriptions.filter((s) => s.endpoint !== endpoint)
        : prev.pushSubscriptions,
    }));
    if (sessionMode === 'supabase' && supabase) {
      const onErr = (msg: string) => showToast(`Sync error: ${msg}`, 'error');
      if (endpoint) {
        void runSupabaseSync(
          supabase
            .from('push_subscriptions')
            .delete()
            .eq('user_id', data.profile.id)
            .eq('endpoint', endpoint),
          onErr,
        );
      }
      syncProfilePatch(data.profile.id, { pushNotificationsEnabled: false }, onErr);
    }
    showToast('Push notifications disabled for this device', 'info');
  }, [data.profile.id, sessionMode, showToast]);

  const removePushSubscription = useCallback(
    (id: string) => {
      setData((prev) => ({
        ...prev,
        pushSubscriptions: prev.pushSubscriptions.filter((s) => s.id !== id),
      }));
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase
            .from('push_subscriptions')
            .delete()
            .eq('id', id)
            .eq('user_id', data.profile.id),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
      showToast('Device subscription removed', 'info');
    },
    [data.profile.id, sessionMode, showToast],
  );

  // Telegram Assistant & Receipt Scanner
  const createTelegramLinkToken = useCallback(async () => {
    if (sessionMode !== 'supabase' || !supabase) {
      return { error: 'Sign in with a cloud account (Google or email) to link Telegram.' };
    }
    const { data: res, error } = await supabase.functions.invoke('telegram-link', {
      body: { action: 'create_token' },
    });
    if (error) return { error: error.message || 'Failed to generate linking token.' };
    if (res?.error) return { error: String(res.error) };
    return {
      token: res.token as string,
      deepLink: res.deepLink as string | undefined,
      command: res.command as string,
      expiresAt: res.expiresAt as string,
    };
  }, [sessionMode]);

  const testTelegramConnection = useCallback(async () => {
    if (sessionMode !== 'supabase' || !supabase) {
      return { error: 'Telegram requires an active cloud session.' };
    }
    const { data: res, error } = await supabase.functions.invoke('telegram-link', {
      body: { action: 'test' },
    });
    if (error) return { error: error.message || 'Test failed.' };
    if (res?.error) return { error: String(res.error) };
    showToast('Test message sent to Telegram!', 'success');
    return {};
  }, [sessionMode, showToast]);

  const disconnectTelegram = useCallback(async () => {
    if (sessionMode !== 'supabase' || !supabase) {
      setData((prev) => ({ ...prev, telegramConnection: null }));
      return {};
    }
    const { data: res, error } = await supabase.functions.invoke('telegram-disconnect', {
      body: {},
    });
    if (error) return { error: error.message || 'Disconnect failed.' };
    if (res?.error) return { error: String(res.error) };
    setData((prev) => ({ ...prev, telegramConnection: null }));
    showToast('Telegram disconnected', 'info');
    return {};
  }, [sessionMode, showToast]);

  const updateTelegramPreferences = useCallback(
    (patch: Partial<TelegramNotificationPreferences>) => {
      const next: TelegramNotificationPreferences = {
        receiptEnabled: data.telegramPreferences?.receiptEnabled ?? true,
        dailyReportEnabled: data.telegramPreferences?.dailyReportEnabled ?? true,
        monthlyReportEnabled: data.telegramPreferences?.monthlyReportEnabled ?? true,
        budgetAlertsEnabled: data.telegramPreferences?.budgetAlertsEnabled ?? true,
        transactionEditingEnabled: data.telegramPreferences?.transactionEditingEnabled ?? true,
        transactionConfirmationEnabled:
          data.telegramPreferences?.transactionConfirmationEnabled ?? true,
        ...patch,
      };
      setData((prev) => ({ ...prev, telegramPreferences: next }));
      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase.from('telegram_notification_preferences').upsert(
            {
              user_id: data.profile.id,
              receipt_enabled: next.receiptEnabled,
              daily_report_enabled: next.dailyReportEnabled,
              monthly_report_enabled: next.monthlyReportEnabled,
              budget_alerts_enabled: next.budgetAlertsEnabled,
              transaction_editing_enabled: next.transactionEditingEnabled,
              transaction_confirmation_enabled: next.transactionConfirmationEnabled ?? true,
            },
            { onConflict: 'user_id' },
          ),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, data.telegramPreferences, sessionMode, showToast],
  );

  const addReceiptScan = useCallback((scan: ReceiptScanRecord) => {
    setData((prev) => ({
      ...prev,
      receiptScans: [scan, ...(prev.receiptScans ?? []).filter((s) => s.id !== scan.id)],
    }));
  }, []);

  const updateReceiptScanStatus = useCallback(
    (id: string, status: ReceiptScanRecord['status'], transactionId?: string) => {
      setData((prev) => ({
        ...prev,
        receiptScans: (prev.receiptScans ?? []).map((s) =>
          s.id === id ? { ...s, status, transactionId: transactionId ?? s.transactionId } : s,
        ),
      }));
    },
    [],
  );

  // Profile & Backup
  const updateProfile = useCallback(
    (patch: Partial<Profile>, options?: { persist?: boolean }) => {
      setData((prev) => ({
        ...prev,
        profile: { ...prev.profile, ...patch },
      }));
      if (sessionMode === 'supabase' && options?.persist !== false) {
        void syncProfilePatch(data.profile.id, patch, (msg) =>
          showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, sessionMode, showToast],
  );

  const updateInvestmentTrackingSettings = useCallback(
    (patch: Partial<InvestmentTrackingSettings>) => {
      const current: InvestmentTrackingSettings = {
        mutualFundsEnabled: data.investmentTracking?.mutualFundsEnabled ?? true,
        nseEnabled: data.investmentTracking?.nseEnabled ?? false,
        bseEnabled: data.investmentTracking?.bseEnabled ?? false,
        tradingViewEnabled: data.investmentTracking?.tradingViewEnabled ?? true,
        marketApiEnabled: data.investmentTracking?.marketApiEnabled ?? false,
      };
      const next = { ...current, ...patch };

      // Keep persistence outside the state updater: React may invoke updater
      // functions more than once in StrictMode, which must not duplicate writes.
      setData((prev) => ({ ...prev, investmentTracking: next }));

      if (sessionMode === 'supabase' && supabase) {
        void runSupabaseSync(
          supabase.from('investment_tracking_settings').upsert(
            {
              user_id: data.profile.id,
              mutual_funds_enabled: next.mutualFundsEnabled,
              nse_enabled: next.nseEnabled,
              bse_enabled: next.bseEnabled,
              tradingview_enabled: next.tradingViewEnabled ?? true,
              market_api_enabled: next.marketApiEnabled ?? false,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id' },
          ),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.investmentTracking, data.profile.id, sessionMode, showToast],
  );

  const addInvestmentTransaction = useCallback(
    (tx: Omit<InvestmentTxRecord, 'id'>) => {
      const id = makeId('invtx');
      const record: InvestmentTxRecord = { ...tx, id };
      setData((prev) => ({
        ...prev,
        investmentTransactions: [record, ...(prev.investmentTransactions ?? [])],
      }));
      if (sessionMode === 'supabase' && supabase) {
        if (tx.assetClass === 'mutual_fund') {
          runSupabaseSync(
            supabase.from('user_mutual_fund_transactions').insert({
              id,
              user_id: data.profile.id,
              scheme_code: tx.symbolOrCode,
              scheme_name: tx.name,
              tx_kind: tx.kind,
              units: tx.units,
              nav: tx.pricePerUnit,
              fees: tx.fees,
              total_amount: tx.totalAmount,
              tx_date: tx.txDate,
              notes: tx.notes ?? null,
            }),
            (msg) => showToast(`Sync error: ${msg}`, 'error'),
          );
        } else if (tx.exchange) {
          runSupabaseSync(
            supabase.from('user_stock_transactions').insert({
              id,
              user_id: data.profile.id,
              symbol: tx.symbolOrCode,
              company_name: tx.name,
              exchange: tx.exchange,
              tx_kind: tx.kind,
              quantity: tx.units,
              price: tx.pricePerUnit,
              fees: tx.fees,
              total_amount: tx.totalAmount,
              tx_date: tx.txDate,
              notes: tx.notes ?? null,
            }),
            (msg) => showToast(`Sync error: ${msg}`, 'error'),
          );
        }
      }
      showToast('Investment transaction recorded', 'success');
    },
    [data.profile.id, isOnline, sessionMode, showToast],
  );

  const addToWatchlist = useCallback(
    (item: Omit<WatchlistItem, 'id' | 'addedAt'>) => {
      const id = makeId('watch');
      const addedAt = new Date().toISOString();
      const symbol = item.symbol.trim().toUpperCase();
      setData((prev) => {
        const list = prev.stockWatchlist ?? [];
        if (list.some((w) => w.symbol === symbol && w.exchange === item.exchange)) {
          return prev;
        }
        return {
          ...prev,
          stockWatchlist: [{ ...item, symbol, id, addedAt }, ...list],
        };
      });
      if (sessionMode === 'supabase' && supabase) {
        runSupabaseSync(
          supabase.from('user_stock_watchlists').upsert(
            {
              id,
              user_id: data.profile.id,
              symbol,
              company_name: item.name,
              exchange: item.exchange,
              created_at: addedAt,
            },
            { onConflict: 'user_id,symbol,exchange' },
          ),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
      showToast(`Added ${symbol} (${item.exchange}) to watchlist`, 'success');
    },
    [data.profile.id, isOnline, sessionMode, showToast],
  );

  const removeFromWatchlist = useCallback(
    (id: string) => {
      setData((prev) => ({
        ...prev,
        stockWatchlist: (prev.stockWatchlist ?? []).filter((w) => w.id !== id),
      }));
      if (sessionMode === 'supabase' && supabase) {
        runSupabaseSync(
          supabase.from('user_stock_watchlists').delete().eq('id', id).eq('user_id', data.profile.id),
          (msg) => showToast(`Sync error: ${msg}`, 'error'),
        );
      }
    },
    [data.profile.id, isOnline, sessionMode, showToast],
  );

  const importBackupJSON = useCallback(
    async (raw: string) => {
      try {
        const imported = parseLedgerBackupJSON(raw);

        // Demo/local restores retain the existing local-only behaviour.
        if (sessionMode !== 'supabase' || !supabase) {
          setData(imported);
          showToast('Backup restored successfully', 'success');
          return;
        }

        const { data: authData, error: authError } = await supabase.auth.getUser();
        const userId = authData.user?.id;
        if (authError || !userId || userId !== data.profile.id) {
          throw new Error('Your signed-in session could not be verified. Sign in again before restoring this backup.');
        }

        // Never trust profile or record IDs from an uploaded backup. Map imported
        // entities onto this authenticated user's existing records or fresh UUIDs.
        const walletByName = new Map(data.wallets.map(wallet => [
          `${wallet.name.trim().toLowerCase()}|${wallet.type}`, wallet,
        ]));
        const categoryByKey = new Map(data.categories.map(category => [
          `${category.type}|${category.name.trim().toLowerCase()}`, category,
        ]));
        const walletIdMap = new Map<string, string>();
        const categoryIdMap = new Map<string, string>();
        const newWallets: Wallet[] = [];
        const newCategories: Category[] = [];
        const walletRows: Record<string, unknown>[] = [];
        const categoryRows: Record<string, unknown>[] = [];

        for (const source of imported.wallets) {
          const key = `${source.name.trim().toLowerCase()}|${source.type}`;
          let target = walletByName.get(key);
          if (!target) {
            const id = newUuid();
            target = { ...source, id, sortOrder: data.wallets.length + newWallets.length + 1 };
            walletByName.set(key, target);
            newWallets.push(target);
            walletRows.push({
              id, user_id: userId, name: target.name, type: target.type,
              currency: target.currency, balance: target.balance,
              ...(target.creditLimit !== undefined ? { credit_limit: target.creditLimit } : {}),
              ...(target.statementDay !== undefined ? { statement_day: target.statementDay } : {}),
              ...(target.dueDay !== undefined ? { due_day: target.dueDay } : {}),
              color: target.color, icon: target.icon, sort_order: target.sortOrder,
            });
          }
          walletIdMap.set(source.id, target.id);
        }

        for (const source of imported.categories) {
          const key = `${source.type}|${source.name.trim().toLowerCase()}`;
          let target = categoryByKey.get(key);
          if (!target) {
            const id = newUuid();
            target = { ...source, id, sortOrder: data.categories.length + newCategories.length + 1 };
            categoryByKey.set(key, target);
            newCategories.push(target);
            categoryRows.push({
              id, user_id: userId, name: target.name, type: target.type,
              icon: target.icon, color: target.color, sort_order: target.sortOrder,
            });
          }
          categoryIdMap.set(source.id, target.id);
        }

        const mappedTransactions: Transaction[] = imported.transactions.map(source => {
          const walletId = walletIdMap.get(source.walletId);
          const toWalletId = source.toWalletId ? walletIdMap.get(source.toWalletId) : undefined;
          const categoryId = source.categoryId ? categoryIdMap.get(source.categoryId) : undefined;
          if (!walletId || (source.toWalletId && !toWalletId)
            || (source.categoryId && !categoryId)) {
            throw new Error('A transaction refers to a wallet or category missing from the backup.');
          }
          return {
            ...source, id: newUuid(), walletId, toWalletId, categoryId,
          };
        });

        const transactionKey = (tx: Transaction) => [
          tx.type, tx.amount.toFixed(2), tx.occurredAt, tx.description.trim().toLowerCase(),
          tx.walletId, tx.toWalletId ?? '', tx.categoryId ?? '',
        ].join('|');
        const existingKeys = new Set(data.transactions.map(transactionKey));
        const transactionsToImport = mappedTransactions.filter(tx => {
          const key = transactionKey(tx);
          if (existingKeys.has(key)) return false;
          existingKeys.add(key);
          return true;
        });

        const resultingWallets = [...data.wallets, ...newWallets];
        for (const tx of transactionsToImport) {
          if (!validTransaction(tx, resultingWallets)) {
            throw new Error('The backup contains a transaction with an invalid amount or wallet.');
          }
          if (tx.categoryId) {
            const category = [...data.categories, ...newCategories].find(item => item.id === tx.categoryId);
            if (!category || category.type !== tx.type) {
              throw new Error('The backup contains a category that does not match its transaction type.');
            }
          }
          if (!Number.isFinite(new Date(tx.occurredAt).getTime())) {
            throw new Error('The backup contains an invalid transaction date.');
          }
        }

        // New wallets start at their imported ending balance minus the imported
        // transaction movement; the transaction RPC then brings them to the
        // backup's ending balance. Existing wallets receive only the new deltas.
        const deltas = transactionsToImport.flatMap(tx => computeTransactionWalletDeltas(tx));
        const deltaByWallet = new Map<string, number>();
        for (const delta of deltas) {
          deltaByWallet.set(delta.walletId, addMoney(deltaByWallet.get(delta.walletId) ?? 0, delta.delta));
        }
        const newWalletIds = new Set(newWallets.map(wallet => wallet.id));
        for (const row of walletRows) {
          const id = String(row.id);
          row.balance = addMoney(Number(row.balance), -(deltaByWallet.get(id) ?? 0));
        }

        const mutations: Parameters<typeof enqueueOfflineMutations>[1] = [
          ...walletRows.map(payload => ({
            id: makeId('mutation'), table: 'wallets' as const, operation: 'insert' as const,
            payload, queuedAt: new Date().toISOString(),
          })),
          ...categoryRows.map(payload => ({
            id: makeId('mutation'), table: 'categories' as const, operation: 'insert' as const,
            payload, queuedAt: new Date().toISOString(),
          })),
          ...transactionsToImport.map(tx => ({
            id: makeId('mutation'), table: 'ledger_transaction' as const, operation: 'upsert' as const,
            payload: transactionRow(tx, userId, true), queuedAt: new Date().toISOString(),
          })),
        ];

        if (mutations.length) enqueueOfflineMutations(userId, mutations);

        if (!isOnline) {
          const localWallets = resultingWallets.map(wallet => ({
            ...wallet,
            balance: addMoney(wallet.balance, deltaByWallet.get(wallet.id) ?? 0),
          }));
          setData(prev => ({
            ...prev, wallets: localWallets,
            categories: [...prev.categories, ...newCategories],
            transactions: [...transactionsToImport, ...prev.transactions],
          }));
          showToast(`Restore queued offline: ${transactionsToImport.length} transaction(s) pending cloud sync`, 'info');
          return;
        }

        await flushOfflineQueue(userId);
        const remote = await fetchOrSeedUserDataset(userId, data.profile.email, data.profile.fullName);
        setData({
          ...remote,
          profile: { ...remote.profile, authProvider: data.profile.authProvider },
        });
        showToast(
          transactionsToImport.length
            ? `Backup restored: ${transactionsToImport.length} transaction(s) saved to your account`
            : 'Backup records are already present in your account',
          'success',
        );
      } catch (err) {
        showToast(err instanceof Error ? `Backup restore failed: ${err.message}` : 'Failed to restore backup', 'error');
      }
    },
    [data.categories, data.profile.authProvider, data.profile.email, data.profile.fullName,
      data.profile.id, data.transactions, data.wallets, isOnline, sessionMode, showToast],
  );

  const resetDemoData = useCallback(() => {
    const fresh = createDemoDataset();
    setData(fresh);
    localStorage.setItem(STORAGE_KEY_DEMO, JSON.stringify(fresh));
    showToast('Demo data reset to defaults', 'info');
  }, [showToast]);

  const value = useMemo<LedgerContextValue>(
    () => ({
      data,
      runSavingChallenge,
      sessionMode,
      authScreen,
      setAuthScreen,
      route,
      setRoute,
      selectedMonth,
      setSelectedMonth,
      isLocked,
      unlockWithPin,
      unlockWithBiometrics,
      loading,
      authRestoring,
      isOnline,
      oauthError,
      toast,
      showToast,
      clearToast,
      enterDemoMode,
      signIn,
      signInWithGoogle,
      signUp,
      sendPasswordReset,
      signOut,
      addTransaction,
      addTransactionsBatch,
      updateTransaction,
      deleteTransaction,
      transferBetweenWallets,
      createRecurringWalletTransfer,
      updateRecurringWalletTransfer,
      setRecurringWalletTransferStatus,
      processDueRecurringWalletTransfers,
      addWallet,
      updateWallet,
      deleteWallet,
      upsertBudget,
      upsertOverallBudget,
      updateBudget,
      deleteBudget,
      addGoal,
      updateGoal,
      addMoneyToGoal,
      deleteGoal,
      addAssetLiability,
      deleteAssetLiability,
      addInvestment,
      updateInvestmentValue,
      deleteInvestment,
      addSubscription,
      updateSubscription,
      toggleSubscriptionStatus,
      recordSubscriptionPayment,
      reverseSubscriptionPayment,
      deleteSubscription,
      addBill,
      updateBill,
      markBillPaid,
      deleteBill,
      addLoan,
      updateLoan,
      recordLoanRepayment,
      recordLoanAdjustment,
      deleteLoan,
      addCategory,
      updateCategory,
      reorderCategory,
      deleteCategory,
      refreshFromCloud,
      pushNotification,
      markNotificationRead,
      markAllNotificationsRead,
      deleteNotification,
      clearAllNotifications,
      retryPushNotification,
      addReminder,
      updateReminder,
      deleteReminder,
      completeReminder,
      snoozeReminder,
      dismissReminder,
      toggleReminderActive,
      enablePushOnDevice,
      disablePushOnDevice,
      removePushSubscription,
      createTelegramLinkToken,
      testTelegramConnection,
      disconnectTelegram,
      updateTelegramPreferences,
      addReceiptScan,
      updateReceiptScanStatus,
      updateProfile,
      updateInvestmentTrackingSettings,
      addInvestmentTransaction,
      addToWatchlist,
      removeFromWatchlist,
      importBackupJSON,
      resetDemoData,
    }),
    [
      data,
      runSavingChallenge,
      sessionMode,
      authScreen,
      route,
      selectedMonth,
      isLocked,
      unlockWithPin,
      unlockWithBiometrics,
      loading,
      authRestoring,
      isOnline,
      oauthError,
      toast,
      showToast,
      clearToast,
      enterDemoMode,
      signIn,
      signInWithGoogle,
      signUp,
      sendPasswordReset,
      signOut,
      addTransaction,
      addTransactionsBatch,
      updateTransaction,
      deleteTransaction,
      transferBetweenWallets,
      createRecurringWalletTransfer,
      updateRecurringWalletTransfer,
      setRecurringWalletTransferStatus,
      processDueRecurringWalletTransfers,
      addWallet,
      updateWallet,
      deleteWallet,
      upsertBudget,
      upsertOverallBudget,
      updateBudget,
      deleteBudget,
      addGoal,
      updateGoal,
      addMoneyToGoal,
      deleteGoal,
      addAssetLiability,
      deleteAssetLiability,
      addInvestment,
      updateInvestmentValue,
      deleteInvestment,
      addSubscription,
      updateSubscription,
      toggleSubscriptionStatus,
      recordSubscriptionPayment,
      reverseSubscriptionPayment,
      deleteSubscription,
      addBill,
      updateBill,
      markBillPaid,
      deleteBill,
      addLoan,
      updateLoan,
      recordLoanRepayment,
      recordLoanAdjustment,
      deleteLoan,
      addCategory,
      updateCategory,
      reorderCategory,
      deleteCategory,
      refreshFromCloud,
      pushNotification,
      markNotificationRead,
      markAllNotificationsRead,
      deleteNotification,
      clearAllNotifications,
      retryPushNotification,
      addReminder,
      updateReminder,
      deleteReminder,
      completeReminder,
      snoozeReminder,
      dismissReminder,
      toggleReminderActive,
      enablePushOnDevice,
      disablePushOnDevice,
      removePushSubscription,
      createTelegramLinkToken,
      testTelegramConnection,
      disconnectTelegram,
      updateTelegramPreferences,
      addReceiptScan,
      updateReceiptScanStatus,
      updateProfile,
      updateInvestmentTrackingSettings,
      addInvestmentTransaction,
      addToWatchlist,
      removeFromWatchlist,
      importBackupJSON,
      resetDemoData,
    ],
  );

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
}

export function useLedger(): LedgerContextValue {
  const ctx = useContext(LedgerContext);
  if (!ctx) throw new Error('useLedger must be used inside LedgerProvider');
  return ctx;
}
