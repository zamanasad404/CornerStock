// Cloudflare Worker (POS bridge) — queue sales from tills and let the app pull them
// Bind a KV namespace named SALES (in Cloudflare dashboard) and set it in wrangler.toml as kv_namespaces.
// Endpoint A) POST /sale  body: { teamId, barcode, qty, ts? }
// Endpoint B) GET  /pull?teamId=...&since=ms

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/sale' && request.method === 'POST') {
      const body = await request.json().catch(()=>null);
      if (!body || !body.teamId || !body.barcode) return new Response('Missing fields', { status: 400 });
      const ts = body.ts || Date.now();
      const key = `${body.teamId}:${ts}:${crypto.randomUUID()}`;
      const val = JSON.stringify({ teamId: body.teamId, barcode: String(body.barcode), qty: Number(body.qty||1), ts });
      await env.SALES.put(key, val, { expirationTtl: 60*60*24 }); // keep 1 day
      return new Response('OK', { status: 200 });
    }
    if (url.pathname === '/pull' && request.method === 'GET') {
      const teamId = url.searchParams.get('teamId');
      const since = Number(url.searchParams.get('since') || 0);
      if (!teamId) return new Response('teamId required', { status: 400 });
      const list = await env.SALES.list({ prefix: `${teamId}:` });
      const sales = [];
      for (const k of list.keys) {
        const [, tsStr] = k.name.split(':'); const ts = Number(tsStr);
        if (ts > since) {
          const v = await env.SALES.get(k.name);
          if (v) sales.push(JSON.parse(v));
          // Optionally delete after pull:
          await env.SALES.delete(k.name);
        }
      }
      return new Response(JSON.stringify({ sales, now: Date.now() }), { headers: { 'content-type': 'application/json' } });
    }
    return new Response('Not found', { status: 404 });
  }
};
