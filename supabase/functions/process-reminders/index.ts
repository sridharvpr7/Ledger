// Supabase Edge Function: process-reminders
// Scheduled processor for due reminders. Every database operation is checked and
// delivery logs distinguish sent, failed, and intentionally skipped occurrences.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import webpush from 'npm:web-push@3.6.7';
import {
  computeNextReminderDate,
  getReminderPreferenceSkipReason,
  getRequestedReminderChannels,
  isDuplicateDeliveryError,
} from '../_shared/reminderPolicy.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  // Gateway JWT verification authenticates the token, but does not restrict
  // this globally scoped processor to trusted scheduler callers. Require the
  // signed JWT's service_role claim before constructing the admin client.
  const bearer = req.headers.get('Authorization')?.match(/^Bearer\\s+(.+)$/i)?.[1];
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
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceKey) throw new Error('Reminder processor is not configured');

    const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
    const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:notifications@expensa.app';
    const webPushConfigured = Boolean(vapidPublic && vapidPrivate);
    if (webPushConfigured) webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

    const supabase = createClient(supabaseUrl, serviceKey);
    const nowIso = new Date().toISOString();
    const { data: dueReminders, error: dueError } = await supabase
      .from('user_reminders')
      .select('*')
      .eq('is_active', true)
      .in('status', ['pending', 'snoozed', 'overdue'])
      .lte('next_trigger_at', nowIso)
      .limit(200);
    if (dueError) throw new Error(`Could not load due reminders: ${dueError.message}`);

    const dueUserIds = [...new Set((dueReminders ?? []).map((item) => item.user_id as string))];
    const { data: profiles, error: profileError } = dueUserIds.length
      ? await supabase.from('profiles')
          .select('id, reminders_enabled, bill_reminders, push_notifications_enabled')
          .in('id', dueUserIds)
      : { data: [], error: null };
    if (profileError) throw new Error(`Could not load reminder preferences: ${profileError.message}`);

    const preferencesByUser = new Map((profiles ?? []).map((profile) => [
      profile.id as string,
      {
        remindersEnabled: profile.reminders_enabled !== false,
        billReminders: profile.bill_reminders !== false,
        pushNotificationsEnabled: profile.push_notifications_enabled === true,
      },
    ]));

    let processed = 0;
    let pushSent = 0;
    let failed = 0;

    for (const reminder of dueReminders ?? []) {
      const userId = reminder.user_id as string;
      const scheduledFor = (reminder.next_trigger_at as string | null) ?? nowIso;
      const preferences = preferencesByUser.get(userId);
      const skipReason = getReminderPreferenceSkipReason(reminder.category, preferences);

      if (skipReason) {
        const channels = getRequestedReminderChannels(reminder);
        if (channels.length) {
          const { error: logError } = await supabase.from('reminder_delivery_logs').upsert(
            channels.map((channel) => ({
              user_id: userId,
              reminder_id: reminder.id,
              scheduled_for: scheduledFor,
              channel,
              status: 'skipped',
              error_message: skipReason,
            })),
            { onConflict: 'reminder_id,scheduled_for,channel', ignoreDuplicates: true },
          );
          if (logError) throw new Error(`Could not record skipped reminder: ${logError.message}`);
        }

        const nextTrigger = computeNextReminderDate(nowIso, reminder.repeat_frequency);
        const { error: advanceError } = await supabase.from('user_reminders').update({
          last_notified_at: nowIso,
          next_trigger_at: nextTrigger,
          status: reminder.repeat_frequency === 'none' ? 'overdue' : 'pending',
          snoozed_until: null,
        }).eq('id', reminder.id);
        if (advanceError) throw new Error(`Could not advance skipped reminder: ${advanceError.message}`);
        processed += 1;
        continue;
      }

      if (reminder.notify_in_app) {
        const { error: claimError } = await supabase.from('reminder_delivery_logs').insert({
          user_id: userId,
          reminder_id: reminder.id,
          scheduled_for: scheduledFor,
          channel: 'in_app',
          status: 'failed',
          error_message: 'Delivery started',
        });

        if (!claimError) {
          const { error: notificationError } = await supabase.from('notifications').insert({
            user_id: userId,
            title: reminder.title,
            body: reminder.description || `Reminder due (${reminder.due_date})`,
            kind: 'bill',
            action_route: 'reminders',
          });
          const { error: logUpdateError } = await supabase.from('reminder_delivery_logs').update({
            status: notificationError ? 'failed' : 'sent',
            error_message: notificationError ? notificationError.message : null,
          }).eq('reminder_id', reminder.id).eq('scheduled_for', scheduledFor).eq('channel', 'in_app');
          if (logUpdateError) throw new Error(`Could not update in-app delivery log: ${logUpdateError.message}`);
          if (notificationError) failed += 1;
        } else if (!isDuplicateDeliveryError(claimError)) {
          throw new Error(`Could not claim in-app delivery: ${claimError.message}`);
        }
      }

      if (reminder.notify_push) {
        const pushAllowed = preferences?.pushNotificationsEnabled === true;
        if (!pushAllowed || !webPushConfigured) {
          const reason = !pushAllowed ? 'Web Push is disabled in user preferences' : 'Web Push server keys are not configured';
          const { error: skippedError } = await supabase.from('reminder_delivery_logs').upsert({
            user_id: userId,
            reminder_id: reminder.id,
            scheduled_for: scheduledFor,
            channel: 'push',
            status: 'skipped',
            error_message: reason,
          }, { onConflict: 'reminder_id,scheduled_for,channel', ignoreDuplicates: true });
          if (skippedError) throw new Error(`Could not record skipped push: ${skippedError.message}`);
        } else {
          const { error: claimError } = await supabase.from('reminder_delivery_logs').insert({
            user_id: userId,
            reminder_id: reminder.id,
            scheduled_for: scheduledFor,
            channel: 'push',
            status: 'failed',
            error_message: 'Delivery started',
          });

          if (!claimError) {
            const { data: subscriptions, error: subscriptionsError } = await supabase
              .from('push_subscriptions').select('*').eq('user_id', userId).eq('is_active', true);
            if (subscriptionsError) throw new Error(`Could not load push subscriptions: ${subscriptionsError.message}`);

            let deliveredForUser = 0;
            const deliveryErrors: string[] = [];
            for (const subscription of subscriptions ?? []) {
              try {
                await webpush.sendNotification(
                  { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
                  JSON.stringify({
                    title: reminder.title,
                    body: reminder.description || `Due on ${reminder.due_date}`,
                    actionRoute: 'reminders',
                    reminderId: reminder.id,
                    icon: '/brand/expensa-logo.webp',
                  }),
                );
                deliveredForUser += 1;
                pushSent += 1;
              } catch (sendError) {
                const code = (sendError as { statusCode?: number })?.statusCode;
                if (code === 404 || code === 410) {
                  const { error: deactivateError } = await supabase.from('push_subscriptions')
                    .update({ is_active: false }).eq('id', subscription.id);
                  if (deactivateError) throw new Error(`Could not deactivate expired push subscription: ${deactivateError.message}`);
                } else {
                  deliveryErrors.push(sendError instanceof Error ? sendError.message : 'Push delivery failed');
                }
              }
            }

            const finalStatus = deliveredForUser > 0 ? 'sent' : (deliveryErrors.length ? 'failed' : 'skipped');
            const { error: logUpdateError } = await supabase.from('reminder_delivery_logs').update({
              status: finalStatus,
              error_message: deliveryErrors.length ? deliveryErrors.join('; ').slice(0, 1000) :
                (finalStatus === 'skipped' ? 'No active push subscriptions' : null),
            }).eq('reminder_id', reminder.id).eq('scheduled_for', scheduledFor).eq('channel', 'push');
            if (logUpdateError) throw new Error(`Could not update push delivery log: ${logUpdateError.message}`);
            if (finalStatus === 'failed') failed += 1;
          } else if (!isDuplicateDeliveryError(claimError)) {
            throw new Error(`Could not claim push delivery: ${claimError.message}`);
          }
        }
      }

      const nextTrigger = computeNextReminderDate(scheduledFor, reminder.repeat_frequency);
      const { error: advanceError } = await supabase.from('user_reminders').update({
        last_notified_at: nowIso,
        next_trigger_at: nextTrigger,
        status: reminder.repeat_frequency === 'none' ? 'overdue' : 'pending',
        snoozed_until: null,
      }).eq('id', reminder.id);
      if (advanceError) throw new Error(`Could not advance reminder schedule: ${advanceError.message}`);
      processed += 1;
    }

    return new Response(JSON.stringify({ processed, pushSent, failed, timestamp: nowIso }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Reminder processor failed:', error);
    return new Response(JSON.stringify({
      error: error instanceof Error ? error.message : 'Reminder processing failed',
    }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
});
