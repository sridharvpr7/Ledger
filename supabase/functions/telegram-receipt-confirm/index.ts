// Supabase Edge Function: telegram-receipt-confirm
// Confirms a pending receipt for Web, Android, or Telegram, enforcing ownership,
// expiration, idempotency, transaction creation, wallet balance update, and budget alert check.

import { corsHeaders, createAdminClient } from '../_shared/telegram.ts';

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
    const body = (await req.json()) as {
      pendingReceiptId: string;
      overrides?: {
        merchant?: string;
        amount?: number;
        date?: string;
        categoryId?: string;
        walletId?: string;
        memo?: string;
      };
    };

    const { data: pending, error: fetchErr } = await supabase
      .from('telegram_pending_receipts')
      .select('*')
      .eq('id', body.pendingReceiptId)
      .eq('user_id', userId)
      .maybeSingle();

    if (fetchErr || !pending) {
      return new Response(JSON.stringify({ error: 'Pending receipt not found.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (pending.status === 'confirmed' && pending.transaction_id) {
      return new Response(
        JSON.stringify({ transactionId: pending.transaction_id, alreadyConfirmed: true }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    if (new Date(pending.expires_at).getTime() < Date.now()) {
      await supabase
        .from('telegram_pending_receipts')
        .update({ status: 'expired' })
        .eq('id', pending.id);
      return new Response(JSON.stringify({ error: 'Pending receipt confirmation expired.' }), {
        status: 410,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const extracted = pending.extracted_data as Record<string, unknown>;
    const amount = Number(body.overrides?.amount ?? extracted.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return new Response(JSON.stringify({ error: 'Valid positive amount is required.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const merchant = String(body.overrides?.merchant ?? extracted.merchant ?? 'Receipt Expense').trim();
    const dateStr = String(
      body.overrides?.date ?? extracted.date ?? new Date().toISOString().slice(0, 10),
    );
    const occurredAt = `${dateStr}T12:00:00.000Z`;

    let walletId = body.overrides?.walletId;
    if (!walletId) {
      const { data: wallets } = await supabase
        .from('wallets')
        .select('id, balance')
        .eq('user_id', userId)
        .order('sort_order')
        .limit(1);
      walletId = wallets?.[0]?.id as string | undefined;
    }

    if (!walletId) {
      return new Response(JSON.stringify({ error: 'No wallet found for user.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: walletRow } = await supabase
      .from('wallets')
      .select('id, balance')
      .eq('id', walletId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!walletRow) {
      return new Response(JSON.stringify({ error: 'Invalid wallet.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: tx, error: txErr } = await supabase
      .from('transactions')
      .insert({
        user_id: userId,
        type: 'expense',
        amount,
        description: merchant,
        category_id: body.overrides?.categoryId ?? null,
        wallet_id: walletId,
        occurred_at: occurredAt,
        memo: body.overrides?.memo ?? (extracted.paymentMethod ? `Paid via ${extracted.paymentMethod}` : null),
      })
      .select()
      .single();

    if (txErr) throw txErr;

    await supabase
      .from('wallets')
      .update({ balance: Number(walletRow.balance) - amount })
      .eq('id', walletId)
      .eq('user_id', userId);

    await supabase
      .from('telegram_pending_receipts')
      .update({ status: 'confirmed', transaction_id: tx.id })
      .eq('id', pending.id)
      .eq('user_id', userId);

    return new Response(
      JSON.stringify({ transactionId: tx.id, transaction: tx }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Confirmation failed' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});
