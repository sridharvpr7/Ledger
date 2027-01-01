import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { isAuthorizedCronRequest } from '../_shared/cronAuthorization.ts';
import { latestNavDateFromRows } from '../_shared/amfiNav.ts';

const SOURCE = 'https://portal.amfiindia.com/spages/NAVAll.txt';

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function toIsoDate(amfiDate: string): string | null {
  const m = amfiDate.trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (!m) return null;
  const day = m[1].padStart(2, '0');
  const month = MONTHS[m[2].toLowerCase()];
  const year = m[3];
  if (!month) return null;
  return `${year}-${month}-${day}`;
}

interface ParsedScheme {
  scheme_code: string;
  scheme_name: string;
  amc: string;
  category: string;
  isin_growth: string | null;
  isin_reinvestment: string | null;
  latest_nav: number;
  latest_nav_date: string;
}

function parseNavAll(text: string): ParsedScheme[] {
  const map = new Map<string, ParsedScheme>();
  let currentCategory = 'Other';
  let currentAmc = 'Unknown AMC';

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (!line.includes(';')) {
      if (line.startsWith('Open Ended Schemes') || line.startsWith('Close Ended Schemes')) {
        const match = line.match(/\(([^)]+)\)/);
        currentCategory = match ? match[1].trim() : line;
      } else if (!line.startsWith('Scheme Code')) {
        currentAmc = line;
      }
      continue;
    }

    const fields = line.split(';');
    if (fields.length < 6 || !/^\d+$/.test(fields[0].trim())) continue;

    const schemeCode = fields[0].trim();
    const isinGrowth = fields[1].trim();
    const isinReinv = fields[2].trim();
    const schemeName = fields[3].trim();
    // AMFI added Plan and Option columns in the current 8-column export.
    // Keep compatibility with the historical 6-column layout.
    const navIndex = fields.length >= 8 ? 6 : 4;
    const dateIndex = fields.length >= 8 ? 7 : 5;
    const nav = Number(fields[navIndex].trim());
    const isoDate = toIsoDate(fields[dateIndex].trim());

    if (!Number.isFinite(nav) || nav <= 0 || !isoDate) continue;

    const existing = map.get(schemeCode);
    if (existing && existing.latest_nav_date > isoDate) {
      continue; // Never overwrite newer NAV with older date
    }

    map.set(schemeCode, {
      scheme_code: schemeCode,
      scheme_name: schemeName,
      amc: currentAmc,
      category: currentCategory,
      isin_growth: isinGrowth && isinGrowth !== '-' ? isinGrowth : null,
      isin_reinvestment: isinReinv && isinReinv !== '-' ? isinReinv : null,
      latest_nav: nav,
      latest_nav_date: isoDate,
    });
  }

  return Array.from(map.values());
}

Deno.serve(async (request: Request) => {
  const headers = { 'Content-Type': 'application/json' };
  if (request.method !== 'POST' && request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return new Response(JSON.stringify({ error: 'Supabase service configuration missing' }), {
      status: 500,
      headers,
    });
  }

  const cronSecret = Deno.env.get('CRON_SECRET');
  if (!cronSecret) {
    return new Response(JSON.stringify({ error: 'Cron authentication is not configured' }), {
      status: 503,
      headers,
    });
  }
  if (!isAuthorizedCronRequest(request.headers.get('Authorization'), cronSecret)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers });
  }

  const admin = createClient(supabaseUrl, serviceKey);

  try {
    const response = await fetch(SOURCE, { signal: AbortSignal.timeout(25000) });
    if (!response.ok) throw new Error(`AMFI fetch failed with HTTP ${response.status}`);
    const rawText = await response.text();
    const parsed = parseNavAll(rawText);
    if (parsed.length === 0) throw new Error('No valid AMFI NAV rows parsed');

    // Read every existing scheme date. Supabase/PostgREST responses are capped,
    // so a single select can silently omit schemes beyond the configured row limit.
    const existingRows: Array<{ scheme_code: string; latest_nav_date: string | null }> = [];
    const READ_PAGE_SIZE = 1000;
    for (let offset = 0; ; offset += READ_PAGE_SIZE) {
      const { data: page, error: existingRowsError } = await admin
        .from('mutual_fund_schemes')
        .select('scheme_code, latest_nav_date')
        .order('scheme_code', { ascending: true })
        .range(offset, offset + READ_PAGE_SIZE - 1);
      if (existingRowsError) {
        throw new Error(`Could not verify existing NAV dates; sync aborted: ${existingRowsError.message}`);
      }
      existingRows.push(...(page ?? []));
      if (!page || page.length < READ_PAGE_SIZE) break;
    }
    const existingDates = new Map<string, string>(
      existingRows
        .filter((r) => r.latest_nav_date)
        .map((r) => [r.scheme_code, r.latest_nav_date as string]),
    );

    const toUpsert = parsed.filter((s) => {
      const prevDate = existingDates.get(s.scheme_code);
      return !prevDate || s.latest_nav_date >= prevDate;
    });

    const BATCH = 500;
    const nowIso = new Date().toISOString();
    for (let i = 0; i < toUpsert.length; i += BATCH) {
      const slice = toUpsert.slice(i, i + BATCH).map((s) => ({ ...s, updated_at: nowIso }));
      const { error } = await admin
        .from('mutual_fund_schemes')
        .upsert(slice, { onConflict: 'scheme_code' });
      if (error) throw error;
    }

    for (let i = 0; i < toUpsert.length; i += BATCH) {
      const histSlice = toUpsert.slice(i, i + BATCH).map((s) => ({
        scheme_code: s.scheme_code,
        nav: s.latest_nav,
        nav_date: s.latest_nav_date,
      }));
      const { error } = await admin
        .from('mutual_fund_nav_history')
        .upsert(histSlice, { onConflict: 'scheme_code,nav_date', ignoreDuplicates: true });
      if (error) throw error;
    }

    const latestNavDate = latestNavDateFromRows(parsed);

    const { error: successStatusError } = await admin.from('amfi_sync_status').upsert(
      {
        id: 'default',
        last_success_at: nowIso,
        latest_nav_date: latestNavDate || null,
        schemes_processed: toUpsert.length,
        last_error: null,
        updated_at: nowIso,
      },
      { onConflict: 'id' },
    );
    if (successStatusError) {
      throw new Error(`NAV data was written but sync status could not be recorded: ${successStatusError.message}`);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        schemesProcessed: toUpsert.length,
        latestNavDate,
        syncedAt: nowIso,
      }),
      { headers },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AMFI sync failed';
    const { error: failureStatusError } = await admin.from('amfi_sync_status').upsert(
      {
        id: 'default',
        last_error: message,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' },
    );
    const reportedError = failureStatusError
      ? `${message}; additionally failed to record sync status: ${failureStatusError.message}`
      : message;
    if (failureStatusError) console.error(reportedError);
    return new Response(JSON.stringify({ ok: false, error: reportedError }), { status: 502, headers });
  }
});
