// Supabase Edge Function: telegram-disconnect
// Securely revokes the Telegram connection and cleans up pending link tokens / actions.

import { corsHeaders, createAdminClient, sendTelegramMessage } from '../_shared/telegram.ts';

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
    const { data: existing } = await supabase
      .from('telegram_connections')
      .select('telegram_user_id')
      .eq('user_id', userId)
      .maybeSingle();

    await supabase.from('telegram_connections').delete().eq('user_id', userId);
    await supabase.from('telegram_link_tokens').delete().eq('user_id', userId);
    await supabase.from('telegram_pending_actions').delete().eq('user_id', userId);

    const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN');
    if (botToken && existing?.telegram_user_id) {
      await sendTelegramMessage(
        botToken,
        existing.telegram_user_id,
        '🔌 Your EXPENSA account has been disconnected from Telegram.',
      );
    }

    return new Response(JSON.stringify({ disconnected: true }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Disconnect failed' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});
