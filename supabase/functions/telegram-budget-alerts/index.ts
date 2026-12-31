// Supabase Edge Function: telegram-budget-alerts
// Evaluates budget thresholds (50%, 75%, 90%, 100%, exceeded) for linked users
// with deduplication via telegram_alert_logs.

import { corsHeaders, createAdminClient, sendTelegramMessage } from '../_shared/telegram.ts';
import { evaluateBudgetAlertsForUser, finalizeBudgetAlert } from '../_shared/financeReports.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  // The gateway validates the JWT (verify_jwt=true). This endpoint processes
  // every linked user's budget alerts, so only trusted service-role callers
  // may trigger it; an ordinary signed-in user must not be able to fan out alerts.
  const bearer = req.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearer) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let tokenRole = '';
  try {
    const payload = bearer.split('.')[1];
    if (!payload) throw new Error('Missing JWT payload');
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    tokenRole = String(JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))).role ?? '');
  } catch {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (tokenRole !== 'service_role') {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabase = createAdminClient();
    const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN');
    if (!botToken) throw new Error('TELEGRAM_BOT_TOKEN is not configured');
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
        for (const alert of alerts) {
          try {
            await sendTelegramMessage(botToken, conn.telegram_user_id, alert.message);
          } catch (sendError) {
            const message = sendError instanceof Error ? sendError.message : 'Telegram delivery failed';
            await finalizeBudgetAlert(supabase, alert, 'failed', message, 60);
            console.error('Telegram budget alert delivery failed; retry scheduled:', message);
            continue;
          }
          await finalizeBudgetAlert(supabase, alert, 'sent');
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
