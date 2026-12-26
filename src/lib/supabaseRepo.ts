import type {
  AppNotification,
  AppRoute,
  AssetLiability,
  Bill,
  Budget,
  Category,
  CurrencyCode,
  Goal,
  Investment,
  LedgerDataset,
  Loan,
  Profile,
  PushSubscriptionRecord,
  ReceiptScanRecord,
  ReminderDeliveryLog,
  Subscription,
  TelegramConnection,
  TelegramNotificationPreferences,
  ThemeMode,
  Transaction,
  UserReminder,
  Wallet,
} from '../types/ledger';
import type {
  InvestmentTrackingSettings,
  InvestmentTxRecord,
  WatchlistItem,
} from '../features/investments/types/market';
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES } from '../data/defaultData';
import { detectUserTimezone } from './reminders';
import { loadOfflineQueue, saveOfflineQueue, type OfflineMutation } from './syncEngine';
import { supabase } from './supabase';

export function newUuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const inFlightDatasetFetches = new Map<string, Promise<LedgerDataset>>();

export async function fetchOrSeedUserDataset(
  userId: string,
  email: string,
  fullNameFallback: string,
): Promise<LedgerDataset> {
  if (!supabase) {
    throw new Error('Supabase client is not configured');
  }

  const existing = inFlightDatasetFetches.get(userId);
  if (existing) return existing;

  const task = fetchOrSeedUserDatasetImpl(userId, email, fullNameFallback).finally(() => {
    inFlightDatasetFetches.delete(userId);
  });
  inFlightDatasetFetches.set(userId, task);
  return task;
}

async function fetchOrSeedUserDatasetImpl(
  userId: string,
  email: string,
  fullNameFallback: string,
): Promise<LedgerDataset> {
  if (!supabase) {
    throw new Error('Supabase client is not configured');
  }

  const [
    profileRes,
    walletsRes,
    categoriesRes,
    txRes,
    budgetsRes,
    goalsRes,
    alRes,
    invRes,
    subsRes,
    billsRes,
    loansRes,
    notifRes,
    remindersRes,
    pushSubsRes,
    deliveryLogsRes,
    tgConnRes,
    tgPrefsRes,
    receiptScansRes,
    invSettingsRes,
    mfTxRes,
    stockTxRes,
    watchlistRes,
  ] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase.from('wallets').select('*').eq('user_id', userId).order('sort_order'),
    supabase.from('categories').select('*').eq('user_id', userId).order('sort_order'),
    supabase.from('transactions').select('*').eq('user_id', userId).order('occurred_at', { ascending: false }),
    supabase.from('budgets').select('*').eq('user_id', userId),
    supabase.from('goals').select('*').eq('user_id', userId),
    supabase.from('assets_liabilities').select('*').eq('user_id', userId),
    supabase.from('investments').select('*').eq('user_id', userId),
    supabase.from('subscriptions').select('*').eq('user_id', userId),
    supabase.from('bills').select('*').eq('user_id', userId).order('due_date'),
    supabase.from('loans').select('*').eq('user_id', userId),
    supabase.from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    supabase.from('user_reminders').select('*').eq('user_id', userId).order('due_date'),
    supabase.from('push_subscriptions').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    supabase.from('reminder_delivery_logs').select('*').eq('user_id', userId).order('delivered_at', { ascending: false }).limit(50),
    supabase.from('telegram_connections').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('telegram_notification_preferences').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('telegram_pending_receipts').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(30),
    supabase.from('investment_tracking_settings').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('user_mutual_fund_transactions').select('*').eq('user_id', userId).order('tx_date', { ascending: false }),
    supabase.from('user_stock_transactions').select('*').eq('user_id', userId).order('tx_date', { ascending: false }),
    supabase.from('user_stock_watchlists').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
  ]);

  let profileRow = profileRes.data;
  const isNewProfile = !profileRow;
  if (!profileRow) {
    const insertProfile = {
      id: userId,
      full_name: fullNameFallback || 'User',
      account_label: 'Personal account',
      appearance: 'dark',
      currency: 'INR',
      first_day_of_week: 'sunday',
      startup_screen: 'overview',
      language: 'English',
      budget_warnings: true,
      bill_reminders: true,
      mask_amounts: false,
      pin_enabled: false,
      biometric_enabled: false,
    };
    const { data: created } = await supabase.from('profiles').upsert(insertProfile).select().single();
    profileRow = created ?? insertProfile;
  }

  let walletRows = walletsRes.data ?? [];
  if (isNewProfile && walletRows.length === 0) {
    const defaultWallet = {
      id: newUuid(),
      user_id: userId,
      name: 'Cash',
      type: 'cash',
      currency: profileRow.currency ?? 'INR',
      balance: 0,
      color: '#44D9AA',
      icon: 'banknote',
      sort_order: 1,
    };
    const { data: createdWal } = await supabase.from('wallets').insert(defaultWallet).select();
    walletRows = createdWal ?? [defaultWallet];
  }

  // Only seed default categories once when a brand-new profile is created.
  // Never re-seed categories for existing users (even if they deleted all categories).
  let categoryRows = categoriesRes.data ?? [];
  if (isNewProfile && categoryRows.length === 0) {
    const seeds = [
      ...DEFAULT_EXPENSE_CATEGORIES.map((c) => ({
        id: newUuid(),
        user_id: userId,
        name: c.name,
        type: c.type,
        icon: c.icon,
        color: c.color,
        sort_order: c.sortOrder,
      })),
      ...DEFAULT_INCOME_CATEGORIES.map((c) => ({
        id: newUuid(),
        user_id: userId,
        name: c.name,
        type: c.type,
        icon: c.icon,
        color: c.color,
        sort_order: c.sortOrder,
      })),
    ];
    const { data: createdCats } = await supabase.from('categories').insert(seeds).select();
    categoryRows = createdCats ?? seeds;
  }

  const profile: Profile = {
    id: userId,
    fullName: profileRow.full_name ?? fullNameFallback,
    accountLabel: profileRow.account_label ?? 'Personal account',
    email,
    avatarUrl: profileRow.avatar_url ?? undefined,
    appearance: (profileRow.appearance as ThemeMode) ?? 'dark',
    currency: (profileRow.currency as CurrencyCode) ?? 'INR',
    firstDayOfWeek: (profileRow.first_day_of_week as 'sunday' | 'monday') ?? 'sunday',
    startupScreen: (profileRow.startup_screen as AppRoute) ?? 'overview',
    language: profileRow.language ?? 'English',
    timezone: profileRow.timezone ?? detectUserTimezone(),
    budgetWarnings: Boolean(profileRow.budget_warnings),
    billReminders: Boolean(profileRow.bill_reminders),
    remindersEnabled: profileRow.reminders_enabled !== undefined ? Boolean(profileRow.reminders_enabled) : true,
    reminderSound: (profileRow.reminder_sound as Profile['reminderSound']) ?? 'default',
    pushNotificationsEnabled: Boolean(profileRow.push_notifications_enabled),
    maskAmounts: Boolean(profileRow.mask_amounts),
    pinEnabled: Boolean(profileRow.pin_enabled),
    pinHash: profileRow.pin_hash ?? undefined,
    biometricEnabled: Boolean(profileRow.biometric_enabled),
  };

  const wallets: Wallet[] = walletRows.map((w) => ({
    id: w.id,
    name: w.name,
    type: w.type,
    currency: w.currency,
    balance: Number(w.balance),
    color: w.color,
    icon: w.icon,
    sortOrder: Number(w.sort_order),
  }));

  const categories: Category[] = categoryRows.map((c) => ({
    id: c.id,
    name: c.name,
    type: c.type,
    icon: c.icon,
    color: c.color,
    sortOrder: Number(c.sort_order),
    isAiCreated: Boolean(c.is_ai_created),
  }));

  const transactions: Transaction[] = (txRes.data ?? [])
    .filter((t) => !t.is_reversed)
    .map((t) => ({
    id: t.id,
    type: t.type,
    amount: Number(t.amount),
    description: t.description,
    categoryId: t.category_id ?? undefined,
    walletId: t.wallet_id,
    toWalletId: t.to_wallet_id ?? undefined,
    occurredAt: t.occurred_at,
    memo: t.memo ?? undefined,
    isRecurring: Boolean(t.is_recurring),
    recurringInterval: t.recurring_interval ?? undefined,
    receiptName: t.receipt_url ?? undefined,
  }));

  const budgets: Budget[] = (budgetsRes.data ?? []).map((b) => ({
    id: b.id,
    categoryId: b.category_id,
    amount: Number(b.amount),
    monthKey: b.month_key,
  }));

  const goals: Goal[] = (goalsRes.data ?? []).map((g) => ({
    id: g.id,
    name: g.name,
    icon: g.icon,
    color: g.color,
    targetAmount: Number(g.target_amount),
    currentAmount: Number(g.current_amount),
    targetDate: g.target_date ?? undefined,
  }));

  const assetsLiabilities: AssetLiability[] = (alRes.data ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    kind: a.kind,
    category: a.category,
    value: Number(a.value),
    icon: a.icon,
  }));

  const investments: Investment[] = (invRes.data ?? []).map((i) => ({
    id: i.id,
    name: i.name,
    assetType: i.asset_type,
    investedAmount: Number(i.invested_amount),
    currentValue: Number(i.current_value),
    purchasedAt: i.purchased_at,
    notes: i.notes ?? undefined,
  }));

  const subscriptions: Subscription[] = (subsRes.data ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    amount: Number(s.amount),
    billingCycle: s.billing_cycle,
    nextRenewalDate: s.next_renewal_date,
    status: s.status,
    categoryId: s.category_id ?? undefined,
    walletId: s.wallet_id ?? undefined,
    icon: s.icon,
  }));

  const bills: Bill[] = (billsRes.data ?? []).map((b) => ({
    id: b.id,
    name: b.name,
    amount: Number(b.amount),
    dueDate: b.due_date,
    status: b.status,
    reminderDaysBefore: Number(b.reminder_days_before),
    categoryId: b.category_id ?? undefined,
    walletId: b.wallet_id ?? undefined,
    paidAt: b.paid_at ?? undefined,
  }));

  const loans: Loan[] = (loansRes.data ?? []).map((l) => ({
    id: l.id,
    name: l.name,
    counterparty: l.counterparty,
    direction: l.direction,
    totalAmount: Number(l.total_amount),
    remainingAmount: Number(l.remaining_amount),
    dueDate: l.due_date ?? undefined,
    walletId: l.wallet_id ?? undefined,
  }));

  const notifications: AppNotification[] = (notifRes.data ?? []).map((n) => ({
    id: n.id,
    title: n.title,
    body: n.body,
    kind: n.kind,
    isRead: Boolean(n.is_read),
    actionRoute: (n.action_route as AppRoute) ?? undefined,
    createdAt: n.created_at,
  }));

  const reminders: UserReminder[] = (remindersRes.data ?? []).map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description ?? undefined,
    category: r.category,
    amount: r.amount !== null && r.amount !== undefined ? Number(r.amount) : undefined,
    dueDate: r.due_date,
    reminderTime: r.reminder_time,
    timezone: r.timezone,
    repeatFrequency: r.repeat_frequency,
    notifyPush: Boolean(r.notify_push),
    notifyInApp: Boolean(r.notify_in_app),
    isActive: Boolean(r.is_active),
    status: r.status,
    snoozedUntil: r.snoozed_until ?? undefined,
    lastNotifiedAt: r.last_notified_at ?? undefined,
    nextTriggerAt: r.next_trigger_at ?? undefined,
    completedAt: r.completed_at ?? undefined,
    updatedAt: r.updated_at ?? undefined,
  }));

  const pushSubscriptions: PushSubscriptionRecord[] = (pushSubsRes.data ?? []).map((s) => ({
    id: s.id,
    endpoint: s.endpoint,
    p256dh: s.p256dh,
    auth: s.auth,
    deviceLabel: s.device_label,
    userAgent: s.user_agent ?? undefined,
    isActive: Boolean(s.is_active),
    lastSeenAt: s.last_seen_at,
  }));

  const reminderDeliveryLogs: ReminderDeliveryLog[] = (deliveryLogsRes.data ?? []).map((l) => ({
    id: l.id,
    reminderId: l.reminder_id,
    scheduledFor: l.scheduled_for,
    channel: l.channel,
    status: l.status,
    errorMessage: l.error_message ?? undefined,
    deliveredAt: l.delivered_at,
  }));

  const telegramConnection: TelegramConnection | null = tgConnRes.data
    ? {
        id: tgConnRes.data.id,
        telegramUserId: Number(tgConnRes.data.telegram_user_id),
        telegramUsername: tgConnRes.data.telegram_username ?? undefined,
        telegramFirstName: tgConnRes.data.telegram_first_name ?? undefined,
        isActive: Boolean(tgConnRes.data.is_active),
        connectedAt: tgConnRes.data.connected_at,
        lastInteractionAt: tgConnRes.data.last_interaction_at ?? undefined,
      }
    : null;

  const telegramPreferences: TelegramNotificationPreferences = tgPrefsRes.data
    ? {
        receiptEnabled: Boolean(tgPrefsRes.data.receipt_enabled),
        dailyReportEnabled: Boolean(tgPrefsRes.data.daily_report_enabled),
        monthlyReportEnabled: Boolean(tgPrefsRes.data.monthly_report_enabled),
        budgetAlertsEnabled: Boolean(tgPrefsRes.data.budget_alerts_enabled),
        transactionEditingEnabled: Boolean(tgPrefsRes.data.transaction_editing_enabled),
        transactionConfirmationEnabled:
          tgPrefsRes.data.transaction_confirmation_enabled !== undefined
            ? Boolean(tgPrefsRes.data.transaction_confirmation_enabled)
            : true,
      }
    : {
        receiptEnabled: true,
        dailyReportEnabled: true,
        monthlyReportEnabled: true,
        budgetAlertsEnabled: true,
        transactionEditingEnabled: true,
        transactionConfirmationEnabled: true,
      };

  const receiptScans: ReceiptScanRecord[] = (receiptScansRes.data ?? []).map((r) => ({
    id: r.id,
    source: r.source,
    status: r.status,
    extracted: r.extracted_data,
    idempotencyKey: r.idempotency_key,
    transactionId: r.transaction_id ?? undefined,
    createdAt: r.created_at,
    expiresAt: r.expires_at ?? undefined,
  }));

  const investmentTracking: InvestmentTrackingSettings = invSettingsRes.data
    ? {
        mutualFundsEnabled: Boolean(invSettingsRes.data.mutual_funds_enabled),
        nseEnabled: Boolean(invSettingsRes.data.nse_enabled),
        bseEnabled: Boolean(invSettingsRes.data.bse_enabled),
      }
    : {
        mutualFundsEnabled: true,
        nseEnabled: false,
        bseEnabled: false,
      };

  const investmentTransactions: InvestmentTxRecord[] = [
    ...(mfTxRes.data ?? []).map((t) => ({
      id: t.id,
      assetClass: 'mutual_fund' as const,
      kind: t.tx_kind,
      name: t.scheme_name,
      symbolOrCode: t.scheme_code,
      units: Number(t.units),
      pricePerUnit: Number(t.nav),
      fees: Number(t.fees ?? 0),
      totalAmount: Number(t.total_amount),
      txDate: t.tx_date,
      notes: t.notes ?? undefined,
    })),
    ...(stockTxRes.data ?? []).map((t) => ({
      id: t.id,
      assetClass: 'stock' as const,
      kind: t.tx_kind,
      name: t.company_name,
      symbolOrCode: t.symbol,
      exchange: t.exchange,
      units: Number(t.quantity),
      pricePerUnit: Number(t.price),
      fees: Number(t.fees ?? 0),
      totalAmount: Number(t.total_amount),
      txDate: t.tx_date,
      notes: t.notes ?? undefined,
    })),
  ].sort((a, b) => b.txDate.localeCompare(a.txDate));

  const stockWatchlist: WatchlistItem[] = (watchlistRes.data ?? []).map((w) => ({
    id: w.id,
    symbol: w.symbol,
    name: w.company_name,
    exchange: w.exchange,
    addedAt: w.created_at,
  }));

  return {
    profile,
    wallets,
    categories,
    transactions,
    budgets,
    goals,
    assetsLiabilities,
    investments,
    subscriptions,
    bills,
    loans,
    notifications,
    reminders,
    pushSubscriptions,
    reminderDeliveryLogs,
    telegramConnection,
    telegramPreferences,
    receiptScans,
    investmentTracking,
    investmentTransactions,
    stockWatchlist,
  };
}

export async function flushOfflineQueue(userId: string): Promise<number> {
  if (!supabase || !userId) return 0;
  const queue = loadOfflineQueue(userId);
  if (queue.length === 0) return 0;

  const remaining: OfflineMutation[] = [];
  let flushed = 0;

  for (const item of queue) {
    try {
      let err: { message: string } | null = null;
      if (item.operation === 'insert') {
        const res = await supabase.from(item.table).insert(item.payload);
        err = res.error;
      } else if (item.operation === 'upsert') {
        const res = await supabase
          .from(item.table)
          .upsert(item.payload, item.onConflict ? { onConflict: item.onConflict } : undefined);
        err = res.error;
      } else if (item.operation === 'update' && item.match) {
        let q = supabase.from(item.table).update(item.payload);
        for (const [k, v] of Object.entries(item.match)) q = q.eq(k, v);
        const res = await q;
        err = res.error;
      } else if (item.operation === 'delete' && item.match) {
        let q = supabase.from(item.table).delete();
        for (const [k, v] of Object.entries(item.match)) q = q.eq(k, v);
        const res = await q;
        err = res.error;
      }
      if (err) {
        remaining.push(item);
      } else {
        flushed += 1;
      }
    } catch {
      remaining.push(item);
    }
  }

  saveOfflineQueue(userId, remaining);
  return flushed;
}

export async function runSupabaseSync(
  op: PromiseLike<{ error: { message: string } | null }>,
  onError: (msg: string) => void,
): Promise<void> {
  try {
    const { error } = await op;
    if (error) onError(error.message);
  } catch (err) {
    onError(err instanceof Error ? err.message : 'Network error');
  }
}

export function syncWalletBalance(userId: string, walletId: string, balance: number, onError: (msg: string) => void) {
  if (!supabase) return;
  void runSupabaseSync(
    supabase.from('wallets').update({ balance }).eq('id', walletId).eq('user_id', userId),
    onError,
  );
}

export function syncProfilePatch(userId: string, patch: Partial<Profile>, onError: (msg: string) => void) {
  if (!supabase) return;
  const row: Record<string, unknown> = {};
  if (patch.fullName !== undefined) row.full_name = patch.fullName;
  if (patch.accountLabel !== undefined) row.account_label = patch.accountLabel;
  if (patch.avatarUrl !== undefined) row.avatar_url = patch.avatarUrl ?? null;
  if (patch.appearance !== undefined) row.appearance = patch.appearance;
  if (patch.currency !== undefined) row.currency = patch.currency;
  if (patch.firstDayOfWeek !== undefined) row.first_day_of_week = patch.firstDayOfWeek;
  if (patch.startupScreen !== undefined) row.startup_screen = patch.startupScreen;
  if (patch.language !== undefined) row.language = patch.language;
  if (patch.timezone !== undefined) row.timezone = patch.timezone;
  if (patch.budgetWarnings !== undefined) row.budget_warnings = patch.budgetWarnings;
  if (patch.billReminders !== undefined) row.bill_reminders = patch.billReminders;
  if (patch.remindersEnabled !== undefined) row.reminders_enabled = patch.remindersEnabled;
  if (patch.reminderSound !== undefined) row.reminder_sound = patch.reminderSound;
  if (patch.pushNotificationsEnabled !== undefined) {
    row.push_notifications_enabled = patch.pushNotificationsEnabled;
  }
  if (patch.maskAmounts !== undefined) row.mask_amounts = patch.maskAmounts;
  if (patch.pinEnabled !== undefined) row.pin_enabled = patch.pinEnabled;
  if (patch.pinHash !== undefined) row.pin_hash = patch.pinHash ?? null;
  if (patch.biometricEnabled !== undefined) row.biometric_enabled = patch.biometricEnabled;
  if (Object.keys(row).length === 0) return;

  void runSupabaseSync(supabase.from('profiles').update(row).eq('id', userId), onError);
}
