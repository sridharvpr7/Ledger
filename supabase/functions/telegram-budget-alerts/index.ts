// Supabase Edge Function: telegram-budget-alerts
// Evaluates budget thresholds (50%, 75%, 90%, 100%, exceeded) for linked users
// with deduplication via telegram_alert_logs.

import { corsHeaders, createAdminClient, sendTelegramMessage } from '../_shared/telegram.ts';
import { evaluateBudgetAlertsForUser } from '../_shared/financeReports.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabase = createAdminClient();
    const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN');
    const monthKey = new Date().toISOString().slice(0, 7);

    const { data: connections, error: connectionsError } = await supabase
      .from('telegram_connections')
      .select('user_id, telegram_user_id')
      .eq('is_active', true);
    if (connectionsError) throw connectionsError;

    let alertsSent = 0;
    for (const conn of connections ?? []) {
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('currency')
        .eq('id', conn.user_id)
        .maybeSingle();
      if (profileError) {
        console.error('Unable to read Telegram alert profile; skipping user:', conn.user_id, profileError.message);
        continue;
      }

      const alerts = await evaluateBudgetAlertsForUser(
        supabase,
        conn.user_id as string,
        monthKey,
        (profile?.currency as string) ?? 'INR',
      );

      if (botToken && alerts.length > 0) {
        for (const msg of alerts) {
          await sendTelegramMessage(botToken, conn.telegram_user_id, msg);
          alertsSent += 1;
        }
      }
    }

    return new Response(JSON.stringify({ alertsSent, monthKey }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Alert check failed' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});
