import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

export function formatCurrency(amount: number, currency = 'INR'): string {
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
}

export async function buildDailyReport(
  supabase: SupabaseClient,
  userId: string,
  currency: string,
  dateStr: string,
): Promise<string> {
  const start = `${dateStr}T00:00:00.000Z`;
  const end = `${dateStr}T23:59:59.999Z`;

  const [{ data: txs }, { data: cats }] = await Promise.all([
    supabase
      .from('transactions')
      .select('type, amount, category_id')
      .eq('user_id', userId)
      .eq('is_reversed', false)
      .gte('occurred_at', start)
      .lte('occurred_at', end),
    supabase.from('categories').select('id, name').eq('user_id', userId),
  ]);

  const catMap = new Map((cats ?? []).map((c) => [c.id as string, c.name as string]));
  let income = 0;
  let expenses = 0;
  const byCat = new Map<string, number>();

  for (const t of txs ?? []) {
    const amt = Number(t.amount);
    if (t.type === 'income') income += amt;
    else if (t.type === 'expense') {
      expenses += amt;
      const name = t.category_id ? catMap.get(t.category_id as string) ?? 'Other' : 'Other';
      byCat.set(name, (byCat.get(name) ?? 0) + amt);
    }
  }

  const net = income - expenses;
  const breakdown = Array.from(byCat.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([k, v]) => `• ${k}: ${formatCurrency(v, currency)}`)
    .join('\n');

  return [
    `📊 <b>EXPENSA — Daily Report (${dateStr})</b>`,
    `Income: ${formatCurrency(income, currency)}`,
    `Expenses: ${formatCurrency(expenses, currency)}`,
    `Net movement: ${net >= 0 ? '+' : ''}${formatCurrency(net, currency)}`,
    `Transactions: ${(txs ?? []).length}`,
    breakdown ? `\n<b>Categories:</b>\n${breakdown}` : '\nNo expenses recorded today.',
  ].join('\n');
}

export async function buildMonthlyReport(
  supabase: SupabaseClient,
  userId: string,
  currency: string,
  monthKey: string,
): Promise<string> {
  const [y, m] = monthKey.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1)).toISOString();
  const end = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999)).toISOString();

  const prevDate = new Date(Date.UTC(y, m - 2, 1));
  const prevStart = prevDate.toISOString();
  const prevEnd = new Date(Date.UTC(prevDate.getUTCFullYear(), prevDate.getUTCMonth() + 1, 0, 23, 59, 59, 999)).toISOString();

  const [{ data: txs }, { data: prevTxs }, { data: cats }, { data: budgets }] = await Promise.all([
    supabase
      .from('transactions')
      .select('type, amount, category_id')
      .eq('user_id', userId)
      .eq('is_reversed', false)
      .gte('occurred_at', start)
      .lte('occurred_at', end),
    supabase
      .from('transactions')
      .select('type, amount')
      .eq('user_id', userId)
      .eq('is_reversed', false)
      .gte('occurred_at', prevStart)
      .lte('occurred_at', prevEnd),
    supabase.from('categories').select('id, name').eq('user_id', userId),
    supabase.from('budgets').select('category_id, amount').eq('user_id', userId).eq('month_key', monthKey),
  ]);

  const catMap = new Map((cats ?? []).map((c) => [c.id as string, c.name as string]));
  let income = 0;
  let expenses = 0;
  const byCat = new Map<string, number>();

  for (const t of txs ?? []) {
    const amt = Number(t.amount);
    if (t.type === 'income') income += amt;
    else if (t.type === 'expense') {
      expenses += amt;
      const name = t.category_id ? catMap.get(t.category_id as string) ?? 'Other' : 'Other';
      byCat.set(name, (byCat.get(name) ?? 0) + amt);
    }
  }

  const sortedCats = Array.from(byCat.entries()).sort((a, b) => b[1] - a[1]);
  const topCat = sortedCats[0];
  const totalBudget = (budgets ?? []).reduce((s, b) => s + Number(b.amount), 0);
  const budgetPct = totalBudget > 0 ? Math.round((expenses / totalBudget) * 100) : null;

  const prevExpenses = (prevTxs ?? [])
    .filter((t) => t.type === 'expense')
    .reduce((s, t) => s + Number(t.amount), 0);
  const comparisonLine =
    prevExpenses > 0
      ? `vs Previous Month: ${expenses >= prevExpenses ? '+' : ''}${Math.round(((expenses - prevExpenses) / prevExpenses) * 100)}%`
      : null;

  const lines = [
    `📈 <b>EXPENSA — Monthly Report (${monthKey})</b>`,
    `Income: ${formatCurrency(income, currency)}`,
    `Expenses: ${formatCurrency(expenses, currency)}`,
    `Net Savings: ${formatCurrency(income - expenses, currency)}`,
    topCat ? `Highest Category: ${topCat[0]} (${formatCurrency(topCat[1], currency)})` : null,
    budgetPct !== null
      ? `Budget Utilization: ${budgetPct}% of ${formatCurrency(totalBudget, currency)}`
      : null,
    comparisonLine,
    sortedCats.length > 0
      ? `\n<b>Top Categories:</b>\n${sortedCats
          .slice(0, 5)
          .map(([k, v]) => `• ${k}: ${formatCurrency(v, currency)}`)
          .join('\n')}`
      : null,
  ].filter(Boolean);

  return lines.join('\n');
}

export interface BudgetAlertClaim {
  message: string;
  alertId: string;
  claimToken: string;
}

export async function evaluateBudgetAlertsForUser(
  supabase: SupabaseClient,
  userId: string,
  monthKey: string,
  currency: string,
): Promise<BudgetAlertClaim[]> {
  const { data: prefs, error: prefsError } = await supabase
    .from('telegram_notification_preferences')
    .select('budget_alerts_enabled')
    .eq('user_id', userId)
    .maybeSingle();

  // Fail closed: a preference read failure must never send a notification.
  if (prefsError) {
    console.error('Unable to verify Telegram budget-alert preference:', prefsError.message);
    return [];
  }
  if (prefs?.budget_alerts_enabled === false) return [];

  const [y, m] = monthKey.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1)).toISOString();
  const end = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999)).toISOString();

  const [budgetResult, transactionResult, categoryResult] = await Promise.all([
    supabase.from('budgets').select('id, category_id, amount').eq('user_id', userId).eq('month_key', monthKey),
    supabase
      .from('transactions')
      .select('category_id, amount')
      .eq('user_id', userId)
      .eq('is_reversed', false)
      .eq('type', 'expense')
      .gte('occurred_at', start)
      .lte('occurred_at', end),
    supabase.from('categories').select('id, name').eq('user_id', userId),
  ]);

  const dataError = budgetResult.error ?? transactionResult.error ?? categoryResult.error;
  if (dataError) {
    console.error('Unable to evaluate Telegram budget alerts from complete data:', dataError.message);
    return [];
  }

  const budgets = budgetResult.data ?? [];
  const txs = transactionResult.data ?? [];
  const cats = categoryResult.data ?? [];
  const catMap = new Map(cats.map((c) => [c.id as string, c.name as string]));
  const spentByCat = new Map<string, number>();
  for (const t of txs) {
    if (!t.category_id) continue;
    const cid = t.category_id as string;
    spentByCat.set(cid, (spentByCat.get(cid) ?? 0) + Number(t.amount));
  }

  const thresholds = [50, 75, 90, 100, 101] as const;
  const alerts: BudgetAlertClaim[] = [];

  for (const budget of budgets) {
    const limit = Number(budget.amount);
    if (limit <= 0) continue;
    const spent = spentByCat.get(budget.category_id as string) ?? 0;
    const pct = Math.round((spent / limit) * 100);
    const catName = catMap.get(budget.category_id as string) ?? 'Budget';
    const crossed = [...thresholds]
      .reverse()
      .find((threshold) => (threshold === 101 ? pct > 100 : pct >= threshold));
    if (!crossed) continue;

    const { data: claims, error: claimError } = await supabase.rpc('claim_telegram_budget_alert', {
      p_user_id: userId,
      p_budget_id: budget.id,
      p_threshold: crossed,
      p_budget_period: monthKey,
      p_lease_seconds: 300,
    });
    if (claimError) {
      console.error('Unable to claim Telegram budget alert:', claimError.message);
      continue;
    }

    const claim = claims?.[0];
    if (!claim?.alert_id || !claim?.alert_claim_token) continue;

    const label = crossed === 101 ? 'Budget Exceeded' : `${crossed}% Budget Used`;
    alerts.push({
      alertId: claim.alert_id as string,
      claimToken: claim.alert_claim_token as string,
      message: `⚠️ <b>${label} — ${catName}</b>\\nSpent ${formatCurrency(spent, currency)} of ${formatCurrency(limit, currency)} (${pct}%).`,
    });
  }

  return alerts;
}

export async function finalizeBudgetAlert(
  supabase: SupabaseClient,
  alert: BudgetAlertClaim,
  status: 'sent' | 'failed',
  errorMessage: string | null = null,
  retryAfterSeconds = 60,
): Promise<void> {
  const { data, error } = await supabase.rpc('finalize_telegram_budget_alert', {
    p_alert_id: alert.alertId,
    p_claim_token: alert.claimToken,
    p_status: status,
    p_error_message: errorMessage?.slice(0, 1000) ?? null,
    p_retry_after_seconds: retryAfterSeconds,
  });
  if (error) throw new Error(`Could not finalize Telegram budget alert: ${error.message}`);
  if (data !== true) throw new Error('Telegram budget alert claim expired or was replaced before finalization');
}
