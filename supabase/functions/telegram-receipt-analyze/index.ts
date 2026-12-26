// Supabase Edge Function: telegram-receipt-analyze
// Shared receipt processing endpoint for Web App, Android APK, and internal callers.
// Validates MIME type & size, runs AI/OCR extraction, checks for duplicate transactions,
// and stores a pending confirmation record in telegram_pending_receipts.

import {
  ALLOWED_IMAGE_MIMES,
  MAX_IMAGE_BYTES,
  corsHeaders,
  createAdminClient,
} from '../_shared/telegram.ts';
import { extractReceiptFromBase64 } from '../_shared/receiptExtractor.ts';
import {
  resolveOrCreateReceiptCategory,
  type CategoryRecord,
} from '../_shared/aiCategoryResolver.ts';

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
      imageBase64: string;
      mimeType: string;
      source?: 'web' | 'android' | 'telegram';
      idempotencyKey?: string;
    };

    const mimeType = (body.mimeType || '').toLowerCase();
    if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
      return new Response(
        JSON.stringify({ error: 'Unsupported file type. Use JPG, JPEG, PNG, or WebP.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const base64 = (body.imageBase64 || '').replace(/^data:[^;]+;base64,/, '');
    const approxBytes = Math.ceil((base64.length * 3) / 4);
    if (!base64 || approxBytes > MAX_IMAGE_BYTES) {
      return new Response(
        JSON.stringify({ error: 'Receipt image is missing or exceeds 10 MB limit.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const [{ data: profile }, { data: categories }] = await Promise.all([
      supabase.from('profiles').select('currency').eq('id', userId).maybeSingle(),
      supabase.from('categories').select('id, name, type').eq('user_id', userId).eq('type', 'expense'),
    ]);

    const defaultCurrency = (profile?.currency as 'INR' | 'USD' | 'EUR' | 'GBP') ?? 'INR';
    const catRecords = (categories ?? []) as CategoryRecord[];
    const catNames = catRecords.map((c) => c.name);

    const extraction = await extractReceiptFromBase64(base64, mimeType, catNames, defaultCurrency);
    if (extraction.error || !extraction.data) {
      return new Response(
        JSON.stringify({ error: extraction.error || 'Receipt extraction failed.' }),
        { status: 422, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const resolvedCat = await resolveOrCreateReceiptCategory(
      supabase,
      userId,
      'expense',
      extraction.data,
      catRecords,
    );
    const enrichedData = {
      ...extraction.data,
      suggestedCategory: resolvedCat.categoryName ?? extraction.data.suggestedCategory,
      categoryId: resolvedCat.categoryId,
      categoryName: resolvedCat.categoryName,
      categoryCreatedByAi: resolvedCat.createdByAi,
    };

    // Check for potential duplicate transaction (same amount + date)
    let possibleDuplicate = false;
    if (extraction.data.amount && extraction.data.date) {
      const startIso = `${extraction.data.date}T00:00:00.000Z`;
      const endIso = `${extraction.data.date}T23:59:59.999Z`;
      const { data: dupes } = await supabase
        .from('transactions')
        .select('id')
        .eq('user_id', userId)
        .eq('type', 'expense')
        .eq('is_reversed', false)
        .eq('amount', extraction.data.amount)
        .gte('occurred_at', startIso)
        .lte('occurred_at', endIso)
        .limit(1);
      possibleDuplicate = Boolean(dupes && dupes.length > 0);
    }

    const idempotencyKey = body.idempotencyKey || `${body.source || 'web'}-${crypto.randomUUID()}`;
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    const { data: pending, error: insertErr } = await supabase
      .from('telegram_pending_receipts')
      .upsert(
        {
          user_id: userId,
          source: body.source || 'web',
          extracted_data: enrichedData,
          uncertain_fields: enrichedData.uncertainFields,
          status: 'pending',
          idempotency_key: idempotencyKey,
          expires_at: expiresAt,
        },
        { onConflict: 'idempotency_key' },
      )
      .select()
      .single();

    if (insertErr) throw insertErr;

    return new Response(
      JSON.stringify({
        pendingReceiptId: pending.id,
        idempotencyKey,
        extracted: enrichedData,
        possibleDuplicate,
        expiresAt,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Analysis failed' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});
