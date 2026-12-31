import { describe, expect, it, vi } from 'vitest';
import {
  evaluateBudgetAlertsForUser,
  finalizeBudgetAlert,
  type BudgetAlertClaim,
} from '../../supabase/functions/_shared/financeReports';

function queryResult(data: unknown, error: unknown = null) {
  const result = { data, error };
  const query: Record<string, any> = {};
  Object.assign(query, {
    select: () => query,
    eq: () => query,
    gte: () => query,
    lte: () => query,
    maybeSingle: () => Promise.resolve(result),
    then: (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  });
  return query;
}

function makeSupabase(options: { preferenceError?: boolean } = {}) {
  const rpc = vi.fn(async (name: string) => {
    if (name === 'claim_telegram_budget_alert') {
      return {
        data: [{
          alert_id: 'alert-1',
          alert_claim_token: 'claim-token-1',
          alert_attempt_count: 1,
        }],
        error: null,
      };
    }
    return { data: true, error: null };
  });

  const from = (table: string) => {
    if (table === 'telegram_notification_preferences') {
      return queryResult(
        { budget_alerts_enabled: true },
        options.preferenceError ? { message: 'preference read failed' } : null,
      );
    }
    if (table === 'budgets') {
      return queryResult([{ id: 'budget-1', category_id: 'category-1', amount: 100 }]);
    }
    if (table === 'transactions') {
      return queryResult([{ category_id: 'category-1', amount: 80 }]);
    }
    if (table === 'categories') {
      return queryResult([{ id: 'category-1', name: 'Food' }]);
    }
    throw new Error(`Unexpected table: ${table}`);
  };

  return { from, rpc };
}

describe('Telegram budget alert retry lifecycle', () => {
  it('claims a crossed threshold before returning a deliverable alert', async () => {
    const supabase = makeSupabase();

    const alerts = await evaluateBudgetAlertsForUser(supabase as never, 'user-1', '2027-01', 'INR');

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      alertId: 'alert-1',
      claimToken: 'claim-token-1',
    });
    expect(alerts[0].message).toContain('75% Budget Used');
    expect(alerts[0].message).toContain('Food');
    expect(supabase.rpc).toHaveBeenCalledWith('claim_telegram_budget_alert', {
      p_user_id: 'user-1',
      p_budget_id: 'budget-1',
      p_threshold: 75,
      p_budget_period: '2027-01',
      p_lease_seconds: 300,
    });
  });

  it('finalizes a successful send with the exact claim token', async () => {
    const supabase = makeSupabase();
    const claim: BudgetAlertClaim = {
      message: 'Budget alert',
      alertId: 'alert-1',
      claimToken: 'claim-token-1',
    };

    await finalizeBudgetAlert(supabase as never, claim, 'sent');

    expect(supabase.rpc).toHaveBeenCalledWith('finalize_telegram_budget_alert', {
      p_alert_id: 'alert-1',
      p_claim_token: 'claim-token-1',
      p_status: 'sent',
      p_error_message: null,
      p_retry_after_seconds: 60,
    });
  });

  it('fails closed when Telegram preferences cannot be read', async () => {
    const supabase = makeSupabase({ preferenceError: true });

    const alerts = await evaluateBudgetAlertsForUser(supabase as never, 'user-1', '2027-01', 'INR');

    expect(alerts).toEqual([]);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});
