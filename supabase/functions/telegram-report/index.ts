// Supabase Edge Function: telegram-report
// Generates and optionally sends Daily or Monthly financial reports to the user's Telegram chat.

import { corsHeaders, createAdminClient, sendTelegramMessage } from '../_shared/telegram.ts';
import { buildDailyReport, buildMonthlyReport } from '../_shared/financeReports.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabase = createAdminClient();
    const authHeader = req.headers.get('Authorization') ?? '';
    const jwt = authHeader.replace('Bearer ', '');
    const { data: userData, error: authErr } = await supabase.auth.getUser(jwt);
    if (authErr || !userData.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const userId = userData.user.id;
    const body = (await req.json().catch(() => ({}))) as {
      type?: 'daily' | 'monthly';
      sendToTelegram?: boolean;
    };

    const { data: profile } = await supabase
      .from('profiles')
      .select('currency')
      .eq('id', userId)
      .maybeSingle();

    const currency = (profile?.currency as string) ?? 'INR';
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10);
    const monthKey = now.toISOString().slice(0, 7);

    const reportText =
      body.type === 'monthly'
        ? await buildMonthlyReport(supabase, userId, currency, monthKey)
        : await buildDailyReport(supabase, userId, currency, dateStr);

    if (body.sendToTelegram) {
      const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN');
      const { data: conn } = await supabase
        .from('telegram_connections')
        .select('telegram_user_id')
        .eq('user_id', userId)
        .eq('is_active', true)
        .maybeSingle();
      if (botToken && conn?.telegram_user_id) {
        await sendTelegramMessage(botToken, conn.telegram_user_id, reportText);
      }
    }

    return new Response(JSON.stringify({ report: reportText }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Report generation failed' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});
