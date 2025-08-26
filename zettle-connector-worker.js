// Zettle (by PayPal) Connector (Cloudflare Worker)
// Verifies webhook signature and forwards sold items to your POS bridge (/sale).
// Setup:
// 1) In Zettle Developer portal: create webhook subscription for "sales" or "purchases".
// 2) Use this Worker's URL as the webhook endpoint.
// 3) Store shared secret as ZETTLE_WEBHOOK_SECRET.
// 4) Set POS_BRIDGE_URL and POS_TEAM_ID envs.
//
// Signature: Zettle typically uses HMAC-SHA256 with shared secret over raw body. Header example: X-ZETTLE-HMAC-SHA256

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('Use POST', { status: 405 });
    const rawBody = await request.text();
    const signature = request.headers.get('x-zettle-hmac-sha256') || request.headers.get('x-zettle-signature') || '';
    const ok = await verifyHmacSha256(env.ZETTLE_WEBHOOK_SECRET, rawBody, signature);
    if (!ok) return new Response('Invalid signature', { status: 401 });

    let payload = null;
    try { payload = JSON.parse(rawBody); } catch { return new Response('Bad JSON', { status: 400 }); }

    const events = [];
    // Common Zettle sale payloads contain line items with `sku` (which we map to barcode) and `quantity`
    const items = payload?.data?.lineItems || payload?.lineItems || [];
    for (const li of items) {
      const qty = Number(li.quantity || 1);
      const barcode = li.sku || li.ean || li.name; // prefer `sku` = barcode
      events.push({ barcode, qty });
    }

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

async function verifyHmacSha256(secret, body, provided) {
  if (!secret || !provided) return false;
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(body));
    const calc = toHex(new Uint8Array(sigBuf));
    // Signatures may be hex or base64; try both
    if (timingSafeEqual(calc, provided.trim().toLowerCase())) return true;
    const b64 = btoa(String.fromCharCode(...new Uint8Array(sigBuf)));
    return timingSafeEqual(b64, provided.trim());
  } catch { return false; }
}

function toHex(buf) {
  return Array.from(buf).map(b => b.toString(16).padStart(2,'0')).join('');
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i=0; i<a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}
