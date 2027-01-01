// Supabase Edge Function: process-recurring-transfers
// Executes due recurring wallet transfers through the atomic, idempotent database RPC.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const bearer = req.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearer) return new Response(JSON.stringify({ error: 'Unauthorized' }), {
    status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

  let role = '';
  try {
    const payload = bearer.split('.')[1];
    if (!payload) throw new Error('Missing JWT payload');
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    role = String(JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))).role ?? '');
  } catch {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (role !== 'service_role') return new Response(JSON.stringify({ error: 'Forbidden' }), {
    status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

  try {
    const url = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !serviceKey) throw new Error('Recurring transfer processor is not configured');
    const supabase = createClient(url, serviceKey);
    const now = new Date().toISOString();
    const { data: schedules, error: readError } = await supabase
      .from('recurring_wallet_transfers')
      .select('id,next_run_at')
      .eq('status', 'active')
      .not('next_run_at', 'is', null)
      .lte('next_run_at', now)
      .order('next_run_at', { ascending: true })
      .limit(100);
    if (readError) throw new Error(`Could not load due recurring transfers: ${readError.message}`);

    const results: Array<{ scheduleId: string; status: string; error?: string }> = [];
    for (const schedule of schedules ?? []) {
      const { data, error } = await supabase.rpc('execute_recurring_wallet_transfer', {
        p_schedule_id: schedule.id,
        p_scheduled_for: schedule.next_run_at,
      });
      if (error) {
        results.push({ scheduleId: schedule.id, status: 'processor_error', error: error.message });
        continue;
      }
      results.push({
        scheduleId: schedule.id,
        status: typeof data?.status === 'string' ? data.status : 'unknown',
        ...(typeof data?.error === 'string' ? { error: data.error } : {}),
      });
    }

    return new Response(JSON.stringify({
      processed: results.length,
      executed: results.filter(result => result.status === 'executed').length,
      failed: results.filter(result => result.status === 'failed' || result.status === 'processor_error').length,
      results,
      timestamp: now,
    }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (error) {
    return new Response(JSON.stringify({
      error: error instanceof Error ? error.message : 'Recurring transfer processing failed',
    }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
});
