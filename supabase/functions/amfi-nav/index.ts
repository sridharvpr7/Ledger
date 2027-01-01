const SOURCE = 'https://portal.amfiindia.com/spages/NAVAll.txt';

Deno.serve(async (request: Request) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Content-Type': 'application/json',
  };
  if (request.method === 'OPTIONS') return new Response(null, { headers });
  if (request.method !== 'GET') return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers });
  const query = new URL(request.url).searchParams.get('q')?.trim().toLowerCase() ?? '';
  if (query.length < 3) return new Response(JSON.stringify({ error: 'Enter at least 3 characters' }), { status: 400, headers });
  try {
    const response = await fetch(SOURCE, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('NAV source unavailable');
    const results = [];
    for (const line of (await response.text()).split(/\\r?\\n/)) {
      const fields = line.trim().split(';').map(value => value.trim());
      if (fields.length < 6 || !/^\\d+$/.test(fields[0])) continue;

      const [code, isinGrowth, isinOther, name] = fields;
      // Current AMFI export inserts Plan and Option before NAV and Date.
      // Continue supporting the historical six-column format.
      const navIndex = fields.length >= 8 ? 6 : 4;
      const dateIndex = fields.length >= 8 ? 7 : 5;
      const rawNav = fields[navIndex];
      const date = fields[dateIndex];
      const nav = Number(rawNav);
      if (!rawNav || rawNav.toUpperCase() === 'N.A.' || !Number.isFinite(nav) || nav <= 0 || !date) continue;
      if (![code, isinGrowth, isinOther, name].some(value => value.toLowerCase().includes(query))) continue;

      results.push({ code, isinGrowth, isinOther, name, nav, date });
      if (results.length >= 50) break;
    }
    return new Response(JSON.stringify({ source: SOURCE, fetchedAt: new Date().toISOString(), results }), { headers });
  } catch {
    return new Response(JSON.stringify({ error: 'Official NAV data is temporarily unavailable' }), { status: 502, headers });
  }
});
