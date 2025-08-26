// Square Catalog Proxy (Cloudflare Worker)
// Purpose: fetch your Square Catalog with your secret access token server-side,
// and return a minimal list mapping SKU (barcode) -> { barcode, name, packSize }.
// Env: SQUARE_ACCESS_TOKEN
// Optional: CUSTOM_ATTR_PACK = 'pack_size' (name of your custom attribute for pack size).
// Notes:
// - We map each ITEM_VARIATION with a `sku` as the barcode. If `sku` is missing, we skip.
// - Pack size is pulled from custom attribute `pack_size` if present; else inferred from name like "24x" or "(24x)".

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/catalog') return new Response('Not found', { status: 404 });
    const token = env.SQUARE_ACCESS_TOKEN;
    if (!token) return new Response('Missing token', { status: 500 });

    const out = [];
    // List all catalog objects (ITEM and ITEM_VARIATION)
    let cursor = null;
    const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', 'Accept': 'application/json' };
    do {
      const url = new URL('https://connect.squareup.com/v2/catalog/list');
      url.searchParams.set('types', 'ITEM,ITEM_VARIATION');
      if (cursor) url.searchParams.set('cursor', cursor);
      const res = await fetch(url, { headers });
      if (!res.ok) {
        const txt = await res.text();
        return new Response('Square API error: ' + txt, { status: 502 });
      }
      const data = await res.json();
      const objs = data.objects || [];
      // Index items by id for name lookup
      const itemNames = new Map();
      for (const o of objs) if (o.type === 'ITEM') itemNames.set(o.id, o.item_data?.name || '');
      for (const o of objs) if (o.type === 'ITEM_VARIATION') {
        const sku = o.item_variation_data?.sku || '';
        if (!sku) continue;
        const name = itemNames.get(o.item_variation_data?.item_id) || o.item_variation_data?.name || '';
        const pack = readPackSize(o) || inferPackFromName(name);
        out.push({ barcode: sku, name, packSize: pack || 1 });
      }
      cursor = data.cursor || null;
    } while (cursor);

    return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  }
};

function readPackSize(variation) {
  try {
    const attrs = variation?.item_variation_data?.item_variation_data?.custom_attribute_values || variation?.item_variation_data?.custom_attribute_values || [];
    // Square custom attributes may vary by API version; adapt here if your schema differs.
    for (const a of attrs) {
      const key = (a.name || a.key || '').toLowerCase();
      if (key === 'pack_size' || key === 'packsize') {
        const n = Number(a.string_value || a.number_value || a.value || ''); 
        if (!Number.isNaN(n) && n > 0) return n;
      }
    }
  } catch {}
  return null;
}

function inferPackFromName(name) {
  if (!name) return null;
  // Try patterns like "24x", "24 x", "(24x)", "24-pack"
  const m = name.match(/(?:^|[\\s\\(])([0-9]{1,3})\\s*(?:x|pack|pk)(?=[\\s\\)]|$)/i);
  if (m) {
    const n = Number(m[1]); if (!Number.isNaN(n) && n>0) return n;
  }
  return null;
}
