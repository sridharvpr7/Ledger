// Supabase Edge Function: telegram-link
// Generates a short-lived, single-use, cryptographically random linking token (stored hashed)
// or sends a test message to an already-linked Telegram account.

import { corsHeaders, createAdminClient, sendTelegramMessage, sha256Hex } from '../_shared/telegram.ts';
import { replaceUnusedTelegramLinkToken, unwrapTelegramDatabaseResult } from '../_shared/telegramDatabaseOperations.ts';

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
    const body = (await req.json().catch(() => ({}))) as { action?: 'create_token' | 'test' };

    if (body.action === 'test') {
      const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN');
      if (!botToken) {
        return new Response(JSON.stringify({ error: 'TELEGRAM_BOT_TOKEN not configured' }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { data: conn, error: connectionErr } = await supabase
        .from('telegram_connections')
        .select('telegram_user_id, is_active')
        .eq('user_id', userId)
        .eq('is_active', true)
        .maybeSingle();

      unwrapTelegramDatabaseResult('connection lookup', { data: conn, error: connectionErr });

      if (!conn) {
        return new Response(JSON.stringify({ error: 'Telegram account is not connected.' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      await sendTelegramMessage(
        botToken,
        conn.telegram_user_id,
        '✅ <b>EXPENSA Connection Test</b>\nYour Telegram assistant is linked and ready to receive receipts and reports.',
      );
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Generate cryptographically random 24-byte URL-safe token
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const rawToken = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const tokenHash = await sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    // Do not issue a replacement token unless prior unused tokens were invalidated.
    await replaceUnusedTelegramLinkToken({
      invalidateUnusedTokens: async () => {
        const { error } = await supabase
          .from('telegram_link_tokens')
          .delete()
          .eq('user_id', userId)
          .is('used_at', null);
        return { data: null, error };
      },
      createReplacementToken: async () => {
        const { error } = await supabase.from('telegram_link_tokens').insert({
          user_id: userId,
          token_hash: tokenHash,
          expires_at: expiresAt,
        });
        return { data: null, error };
      },
    });

    const botUsername = Deno.env.get('TELEGRAM_BOT_USERNAME') || '';
    const deepLink = botUsername
      ? `https://t.me/${botUsername}?start=${rawToken}`
      : undefined;

    return new Response(
      JSON.stringify({
        token: rawToken,
        expiresAt,
        deepLink,
        command: `/start ${rawToken}`,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Failed to create link token' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});
