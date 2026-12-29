// Supabase Edge Function: send-push
// Sends Web Push notifications using VAPID keys to a user's active push_subscriptions.
// Required secrets (set via `supabase secrets set`):
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
//   VAPID_PUBLIC_KEY
//   VAPID_PRIVATE_KEY
//   VAPID_SUBJECT (e.g. mailto:support@expensa.app)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import webpush from 'npm:web-push@3.6.7';
import { resolvePushTargetUserId } from '../_shared/pushAuthorization.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface PushRequest {
  userId?: string;
  title: string;
  body: string;
  actionRoute?: string;
  reminderId?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY')!;
    const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY')!;
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:notifications@expensa.app';

    if (!vapidPublic || !vapidPrivate) {
      return new Response(JSON.stringify({ error: 'VAPID keys not configured' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

    const supabase = createClient(supabaseUrl, serviceKey);

    // A signed-in caller may only send to their own subscriptions. Only the
    // service-role path may select another user's target (for trusted jobs).
    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const payload = (await req.json()) as PushRequest;
    const isServiceRoleRequest = Boolean(token && token === serviceKey);

    let authenticatedUserId: string | null = null;
    if (!isServiceRoleRequest && token) {
      const { data: userRes, error: userError } = await supabase.auth.getUser(token);
      if (!userError) authenticatedUserId = userRes.user?.id ?? null;
    }

    const targetUserId = resolvePushTargetUserId({
      isServiceRoleRequest,
      authenticatedUserId,
      requestedUserId: payload.userId,
    });

    if (!targetUserId) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: subs, error: subErr } = await supabase
      .from('push_subscriptions')
      .select('*')
      .eq('user_id', targetUserId)
      .eq('is_active', true);

    if (subErr) throw subErr;

    const pushPayload = JSON.stringify({
      title: payload.title,
      body: payload.body,
      actionRoute: payload.actionRoute ?? 'reminders',
      reminderId: payload.reminderId,
      icon: '/brand/expensa-logo.webp',
      badge: '/brand/expensa-logo.webp',
    });

    let sent = 0;
    let deactivated = 0;

    for (const sub of subs ?? []) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          pushPayload,
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await supabase
            .from('push_subscriptions')
            .update({ is_active: false })
            .eq('id', sub.id);
          deactivated += 1;
        }
      }
    }

    return new Response(JSON.stringify({ sent, deactivated, total: subs?.length ?? 0 }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Push delivery failed' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});
