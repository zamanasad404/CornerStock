// Square Connector (Cloudflare Worker)
// Verifies Square webhook signature and forwards sold items to your POS bridge (/sale).
// Setup:
// 1) In Square Developer Dashboard: create app → Webhooks → Orders (or Payments) subscriptions.
// 2) Use this Worker's URL as the webhook endpoint.
// 3) Store your Square "Signature Key" as secret SQUARE_WEBHOOK_SECRET.
// 4) Set POS_BRIDGE_URL (e.g., https://pos-bridge.yourname.workers.dev) and POS_TEAM_ID (e.g., corner-store-01).
// Docs: https://developer.squareup.com/docs/webhooks/validate-signatures
//
// Signature algorithm (as of Square docs): HMAC-SHA1 over (notification_url + body), compare to `x-square-signature` header.

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('Use POST', { status: 405 });
    const rawBody = await request.text();
    const signature = request.headers.get('x-square-signature') || '';
    const url = request.url;

    // Verify signature
    const valid = await verifySquareSignature(env.SQUARE_WEBHOOK_SECRET, url, rawBody, signature);
    if (!valid) return new Response('Invalid signature', { status: 401 });

    let payload = null;
    try { payload = JSON.parse(rawBody); } catch { return new Response('Bad JSON', { status: 400 }); }

    // Square orders can come in various shapes; handle `data.object.order` if present
    const events = [];
    const data = payload?.data?.object;
    const order = data?.order || data; // be tolerant
    if (order?.line_items?.length) {
      for (const li of order.line_items) {
        const qty = Number(li.quantity || 1);
        // Map by SKU = barcode; Square puts item_variation_id; we expect metadata or sku if provided
        const barcode = li?.variation_total_price_money?.sku || li?.sku || li?.item_type || li?.catalog_object_id;
        // If no explicit SKU in payload, try `li.item_variation_id` mapped in your own catalog to barcode via middleware later.
        events.push({ barcode, qty });
      }
    }

    // Fallback: Payments webhook with itemizations (less ideal). If no events extracted, try raw.
    if (!events.length && payload?.data) {
      // users can adapt here to their actual Square event schema
    }

    // Forward each sale to POS bridge
    const teamId = env.POS_TEAM_ID;
    const bridge = env.POS_BRIDGE_URL;
    if (!teamId || !bridge) return new Response('Missing POS bridge env', { status: 500 });

    for (const e of events) {
      if (!e.barcode) continue;
      const body = JSON.stringify({ teamId, barcode: String(e.barcode), qty: e.qty });
      await fetch(bridge + '/sale', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    }

    return new Response('OK', { status: 200 });
  }
}

async function verifySquareSignature(secret, notificationUrl, body, providedSig) {
  if (!secret) return false;
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const data = enc.encode(notificationUrl + body);
    const sigBuf = await crypto.subtle.sign('HMAC', key, data);
    const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sigBuf)));
    // Square compares base64 signatures (not hex). Timing-safe compare:
    return timingSafeEqual(sigB64, providedSig);
  } catch { return false; }
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i=0; i<a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}
