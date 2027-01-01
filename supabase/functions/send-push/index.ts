// Supabase Edge Function: send-push
// Sends Web Push to the authenticated user's active subscriptions and records per-device outcomes.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import webpush from 'npm:web-push@3.6.7';
import { resolvePushTargetUserId } from '../_shared/pushAuthorization.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface PushRequest {
  userId?: string;
  notificationId?: string;
  title: string;
  body: string;
  actionRoute?: string;
  reminderId?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
    const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:notifications@expensa.app';
    if (!supabaseUrl || !serviceKey) throw new Error('Push delivery service is not configured');
    if (!vapidPublic || !vapidPrivate) {
      return new Response(JSON.stringify({ error: 'VAPID keys not configured' }), {
        status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
    const supabase = createClient(supabaseUrl, serviceKey);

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
      isServiceRoleRequest, authenticatedUserId, requestedUserId: payload.userId,
    });
    if (!targetUserId) return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
    if (!payload.title?.trim() || !payload.body?.trim()) {
      return new Response(JSON.stringify({ error: 'Notification title and body are required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles').select('push_notifications_enabled').eq('id', targetUserId).maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.push_notifications_enabled) {
      return new Response(JSON.stringify({ sent: 0, failed: 0, skipped: 1, total: 0, reason: 'push_disabled' }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (payload.notificationId) {
      const { data: notification, error: notificationError } = await supabase
        .from('notifications').select('id').eq('id', payload.notificationId).eq('user_id', targetUserId).maybeSingle();
      if (notificationError) throw notificationError;
      if (!notification) return new Response(JSON.stringify({ error: 'Notification not found for this user' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: subscriptions, error: subscriptionError } = await supabase
      .from('push_subscriptions').select('*').eq('user_id', targetUserId).eq('is_active', true);
    if (subscriptionError) throw subscriptionError;
    if (!subscriptions?.length) {
      return new Response(JSON.stringify({ sent: 0, failed: 0, skipped: 1, deactivated: 0, total: 0, reason: 'no_active_subscriptions' }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const pushPayload = JSON.stringify({
      title: payload.title,
      body: payload.body,
      actionRoute: payload.actionRoute ?? 'reminders',
      reminderId: payload.reminderId,
      notificationId: payload.notificationId,
      icon: '/brand/expensa-logo.webp',
      badge: '/brand/expensa-logo.webp',
    });

    let sent = 0;
    let failed = 0;
    let skipped = 0;
    let deactivated = 0;
    for (const subscription of subscriptions) {
      let attemptCount = 1;
      if (payload.notificationId) {
        const { data: existing, error: existingError } = await supabase
          .from('notification_delivery_logs').select('status,attempt_count')
          .eq('notification_id', payload.notificationId)
          .eq('subscription_id', subscription.id).maybeSingle();
        if (existingError) throw existingError;
        if (existing?.status === 'sent') { skipped += 1; continue; }
        attemptCount = (existing?.attempt_count ?? 0) + 1;
      }

      let status: 'sent' | 'failed' | 'skipped' = 'sent';
      let errorMessage: string | null = null;
      let deliveredAt: string | null = new Date().toISOString();
      try {
        await webpush.sendNotification(
          { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
          pushPayload,
        );
        sent += 1;
      } catch (sendError) {
        const statusCode = (sendError as { statusCode?: number })?.statusCode;
        errorMessage = sendError instanceof Error ? sendError.message.slice(0, 1000) : 'Push delivery failed';
        deliveredAt = null;
        if (statusCode === 404 || statusCode === 410) {
          const { error: deactivateError } = await supabase.from('push_subscriptions')
            .update({ is_active: false }).eq('id', subscription.id).eq('user_id', targetUserId);
          if (deactivateError) throw deactivateError;
          status = 'skipped';
          deactivated += 1;
          skipped += 1;
        } else {
          status = 'failed';
          failed += 1;
        }
      }

      if (payload.notificationId) {
        const { error: logError } = await supabase.from('notification_delivery_logs').upsert({
          user_id: targetUserId,
          notification_id: payload.notificationId,
          subscription_id: subscription.id,
          status,
          error_message: errorMessage,
          attempt_count: attemptCount,
          delivered_at: deliveredAt,
        }, { onConflict: 'notification_id,subscription_id' });
        if (logError) throw logError;
      }
    }

    return new Response(JSON.stringify({
      sent, failed, skipped, deactivated, total: subscriptions.length,
    }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Push delivery failed' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});
