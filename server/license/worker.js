// CODERA licence server: a Cloudflare Worker that checks purchases with Stripe.
//
// The Stripe key never ships in the app. It lives here as the secret STRIPE_KEY
// (a *restricted*, read-only key). Device bindings live in the KV namespace LICENSES.
//
// POST /v1/activate  { query, device, legacy? }    query = order/receipt/checkout ID or the email used to pay
// POST /v1/check     { purchase, device, legacy? } re-check on launch (catches refunds and moves)
// POST /v1/release   { purchase, device, legacy? } frees the computer so the purchase can move
//
// One purchase = one computer. "device" is a hash of the computer's hardware IDs; "legacy" is the
// older Windows-only ID from CODERA 1.3–1.4, so existing customers are moved over automatically.
// Moving to another computer is limited: once every MOVE_COOLDOWN_DAYS (default 30), at most
// MAX_MOVES times (default 3). Past that, the customer contacts SUPPORT_CONTACT and you reset
// them by deleting the keys bind:<cs_id> and moves:<cs_id> in the LICENSES KV namespace.
//
// Protection keys: set the secret CODERA_MASTER_KEY (64 hex characters, the same value as the
// GitHub Actions secret). From it the server derives the key that unlocks the encrypted lessons
// (sent only to verified purchases) and an Ed25519 key it signs every successful answer with.
// GET / reports a short key ID so release builds can check they match before publishing.
//
// Gift codes (free licences you can switch off): add a KV entry in LICENSES
//   key   gift:CODERA-ABCD-2345
//   value {"name":"Sam","active":true}
// The person enters CODERA-ABCD-2345 instead of an order ID. To revoke it, change "active" to
// false (or delete the entry): the app locks the next time it checks in, which it does at every
// launch and every few hours while open. Gift licences work offline for 3 days at most.
//
// Responses: { ok: true, purchase, email, device, issued, contentKey?, sig? } or { ok: false, code, message }
// codes: not_found | refunded | revoked | in_use | move_limit | bad_request | rate_limited | stripe_error

const STRIPE_VERSION = '2024-06-20';
const RATE_LIMIT_PER_MINUTE = 10;

export default {
  async fetch(request, env) {
    if (request.method === 'GET' && new URL(request.url).pathname === '/') {
      return json({ ok: true, service: 'codera-license', keyId: (await keys(env))?.keyId ?? null });
    }
    if (request.method !== 'POST') return json({ ok: false, code: 'bad_request', message: 'POST only' }, 405);

    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    if (await rateLimited(env, ip)) {
      return json(fail('rate_limited', 'Too many attempts. Please wait a minute and try again.'), 429);
    }

    let body;
    try { body = await request.json(); } catch { return json(fail('bad_request', 'Invalid request.'), 400); }
    const hex64 = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v) ? v : null;
    const device = hex64(body.device);
    if (!device) return json(fail('bad_request', 'Invalid device.'), 400);
    const legacy = hex64(body.legacy);

    const path = new URL(request.url).pathname;
    try {
      if (path === '/v1/activate') return json(await signed(env, await activate(env, String(body.query || '').trim(), device, legacy), device));
      if (path === '/v1/check') return json(await signed(env, await check(env, String(body.purchase || ''), device, legacy), device));
      if (path === '/v1/release') return json(await release(env, String(body.purchase || ''), device, legacy));
      return json(fail('bad_request', 'Unknown endpoint.'), 404);
    } catch (e) {
      console.error(e);
      return json(fail('stripe_error', 'The payment provider could not be reached. Please try again shortly.'), 502);
    }
  },
};

// ---------------------------------------------------------------- endpoints

const DAY = 86400000;
const support = env => env.SUPPORT_CONTACT ? ` Contact ${env.SUPPORT_CONTACT} if you need help.` : ' Contact CODERA support if you need help.';
const inUse = env => fail('in_use', 'This purchase is already activated on another computer. Each purchase works on one computer. To move it, open CODERA on the old computer and choose Settings → Licence → Deactivate.' + support(env));

/**
 * Binds the purchase to this computer if it is free, or confirms it already is.
 * A binding made with the older device ID ("legacy") is upgraded to the new one.
 */
async function claim(env, id, device, legacy, email) {
  const bound = await env.LICENSES.get(`bind:${id}`);
  if (bound === device) return true;
  if (bound && !(legacy && bound === legacy)) return false;
  await env.LICENSES.put(`bind:${id}`, device, { metadata: { at: new Date().toISOString(), email } });
  return true;
}

async function activate(env, query, device, legacy) {
  if (!query || query.length > 200) return fail('not_found', 'Enter your order ID or the email you paid with.');
  const sessions = await findSessions(env, query);
  let sawRefund = false, sawInUse = false, sawRevoked = false;
  for (const id of sessions) {
    const p = await purchaseState(env, id);
    if (!p.valid) { if (p.refunded) sawRefund = true; if (p.revoked && !p.missing) sawRevoked = true; continue; }
    if (!(await claim(env, id, device, legacy, p.email))) { sawInUse = true; continue; }
    return { ok: true, purchase: id, email: p.email };
  }
  if (sawInUse) return inUse(env);
  if (sawRevoked) return fail('revoked', 'This licence has been switched off.' + support(env));
  if (sawRefund) return fail('refunded', 'This order was refunded, so it can no longer be used.');
  return fail('not_found', 'No paid order matches that order ID or email.');
}

const validPurchase = id => id.startsWith('cs_') || /^gift_CODERA-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(id);

async function check(env, purchase, device, legacy) {
  if (!validPurchase(purchase)) return fail('bad_request', 'Invalid purchase.');
  const p = await purchaseState(env, purchase);
  if (!p.valid && p.revoked) return fail('revoked', 'This licence has been switched off.' + support(env));
  if (!p.valid) return p.refunded ? fail('refunded', 'This order was refunded.') : fail('not_found', 'This purchase is no longer valid.');
  if (!(await claim(env, purchase, device, legacy, p.email))) return inUse(env);
  return { ok: true, purchase, email: p.email };
}

async function release(env, purchase, device, legacy) {
  if (!validPurchase(purchase)) return fail('bad_request', 'Invalid purchase.');
  const bound = await env.LICENSES.get(`bind:${purchase}`);
  if (!bound || (bound !== device && bound !== legacy)) return { ok: true, purchase };   // not bound to this computer: nothing to free
  const cooldown = Number(env.MOVE_COOLDOWN_DAYS ?? 30), max = Number(env.MAX_MOVES ?? 3);
  const moves = JSON.parse((await env.LICENSES.get(`moves:${purchase}`)) || '{"count":0}');
  if (moves.count >= max) {
    return fail('move_limit', `This purchase has already been moved to a new computer ${moves.count} times, which is the limit.` + support(env));
  }
  if (moves.last && Date.now() - Date.parse(moves.last) < cooldown * DAY) {
    const next = new Date(Date.parse(moves.last) + cooldown * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    return fail('move_limit', `CODERA can be moved to a new computer once every ${cooldown} days. Your next move is available on ${next}.` + support(env));
  }
  await env.LICENSES.put(`moves:${purchase}`, JSON.stringify({ count: moves.count + 1, last: new Date().toISOString() }));
  await env.LICENSES.delete(`bind:${purchase}`);
  return { ok: true, purchase, movesLeft: max - moves.count - 1 };
}

// ---------------------------------------------------------------- Stripe lookups

/** Checkout Session IDs that might belong to what the customer typed. */
async function findSessions(env, raw) {
  const q = raw.replace(/^#/, '').trim();
  const gift = /^CODERA-?([A-Z0-9]{4})-?([A-Z0-9]{4})$/i.exec(q);
  if (gift) return [`gift_CODERA-${gift[1].toUpperCase()}-${gift[2].toUpperCase()}`];

  if (q.startsWith('cs_')) return [q];
  if (q.startsWith('pi_')) return sessionsForPaymentIntent(env, q);
  if (q.startsWith('ch_') || q.startsWith('py_')) {
    const charge = await stripe(env, `/v1/charges/${encodeURIComponent(q)}`, null, true);
    return charge?.payment_intent ? sessionsForPaymentIntent(env, charge.payment_intent) : [];
  }
  if (q.includes('@')) {
    const ids = new Set();
    for (const email of new Set([q, q.toLowerCase()])) {
      const list = await stripe(env, '/v1/checkout/sessions', { 'customer_details[email]': email, status: 'complete', limit: '50' });
      for (const s of list?.data || []) ids.add(s.id);
    }
    return [...ids];
  }
  if (/^\d{4}-\d{4}$/.test(q)) {                       // receipt number, e.g. 1234-5678
    const pi = await paymentIntentForReceipt(env, q);
    return pi ? sessionsForPaymentIntent(env, pi) : [];
  }
  if (/^[A-Z0-9]{4,12}-\d{4,}$/i.test(q)) {            // invoice number, e.g. A1B2C3D4-0001
    const found = await stripe(env, '/v1/invoices/search', { query: `number:'${q.toUpperCase()}'` });
    const pi = found?.data?.[0]?.payment_intent;
    return pi ? sessionsForPaymentIntent(env, pi) : [];
  }
  return [];
}

async function sessionsForPaymentIntent(env, pi) {
  const list = await stripe(env, '/v1/checkout/sessions', { payment_intent: pi, limit: '10' });
  return (list?.data || []).map(s => s.id);
}

/** Stripe can't search by receipt number, so scan recent charges (newest first). */
async function paymentIntentForReceipt(env, receipt) {
  let after;
  for (let page = 0; page < 20; page++) {
    const params = { limit: '100' };
    if (after) params.starting_after = after;
    const list = await stripe(env, '/v1/charges', params);
    for (const c of list?.data || []) if (c.receipt_number === receipt) return c.payment_intent;
    if (!list?.has_more || !list.data.length) return null;
    after = list.data[list.data.length - 1].id;
  }
  return null;
}

/** Is this Checkout Session a paid, unrefunded purchase of CODERA? */
async function purchaseState(env, sessionId) {
  if (sessionId.startsWith('gift_')) {
    let g = null;
    try { g = JSON.parse((await env.LICENSES.get(`gift:${sessionId.slice(5)}`)) || 'null'); } catch { /* bad entry = no licence */ }
    if (!g) return { valid: false, revoked: true, missing: true };   // deleted: switched off (a typo when activating)
    if (g.active === false) return { valid: false, revoked: true, email: g.name || '' };
    return { valid: true, email: g.name ? `${g.name} (gift)` : 'Gift licence' };
  }
  const s = await stripe(env, `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, { 'expand[]': 'line_items' }, true);
  if (!s) return { valid: false };
  const email = s.customer_details?.email || '';
  // PRICE_ID and PRODUCT_ID may each list several IDs, comma-separated (e.g. old and new Payment Links).
  const list = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
  const prices = list(env.PRICE_ID), products = list(env.PRODUCT_ID);
  const boughtCodera = (s.line_items?.data || []).some(li => {
    const product = typeof li.price?.product === 'string' ? li.price.product : li.price?.product?.id;
    return prices.includes(li.price?.id) || products.includes(product);
  });
  if (!boughtCodera || s.status !== 'complete' || s.payment_status !== 'paid') return { valid: false, email };
  if (s.payment_intent) {
    const pi = await stripe(env, `/v1/payment_intents/${encodeURIComponent(s.payment_intent)}`, { 'expand[]': 'latest_charge' });
    const charge = pi?.latest_charge;
    if (pi?.status !== 'succeeded') return { valid: false, email };
    if (charge && (charge.refunded || charge.amount_refunded > 0 || charge.disputed)) return { valid: false, refunded: true, email };
  }
  return { valid: true, email };
}

async function stripe(env, path, params, allowNotFound = false) {
  const url = new URL('https://api.stripe.com' + path);
  for (const [k, v] of Object.entries(params || {})) url.searchParams.append(k, v);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${env.STRIPE_KEY}`, 'Stripe-Version': STRIPE_VERSION } });
  if (allowNotFound && (res.status === 404 || res.status === 400)) return null;
  if (!res.ok) throw new Error(`Stripe ${res.status} on ${path}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

// ---------------------------------------------------------------- helpers

async function rateLimited(env, ip) {
  const key = `rl:${ip}:${Math.floor(Date.now() / 60000)}`;
  const n = Number((await env.LICENSES.get(key)) || 0) + 1;
  await env.LICENSES.put(key, String(n), { expirationTtl: 120 });
  return n > RATE_LIMIT_PER_MINUTE;
}

function fail(code, message) { return { ok: false, code, message }; }

// ---------------------------------------------------------------- keys and signatures

const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const sha = async (label, master) => crypto.subtle.digest('SHA-256', enc.encode(`${label}:${master.trim().toLowerCase()}`));
let cachedKeys;

/** Keys derived from CODERA_MASTER_KEY, or null when it isn't set (then answers are unsigned). */
async function keys(env) {
  const master = String(env.CODERA_MASTER_KEY || '');
  if (!/^[0-9a-f]{64}$/i.test(master.trim())) return null;
  if (cachedKeys?.master === master) return cachedKeys;
  const seed = new Uint8Array(await sha('codera-sign-v1', master));
  const pkcs8 = new Uint8Array([...[0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20], ...seed]);
  let signKey;
  try { signKey = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, false, ['sign']); }
  catch { signKey = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'NODE-ED25519', namedCurve: 'NODE-ED25519' }, false, ['sign']); }
  cachedKeys = {
    master, signKey,
    contentKey: hex(await sha('codera-content-v1', master)),
    keyId: hex(await sha('codera-keyid-v1', master)).slice(0, 16),
  };
  return cachedKeys;
}

/** Adds the content key and a signature to a successful answer. */
async function signed(env, res, device) {
  if (!res.ok) return res;
  const k = await keys(env);
  const out = { ...res, device, issued: new Date().toISOString() };
  if (!k) return out;
  out.contentKey = k.contentKey;
  const text = `codera-licence-v1|${out.purchase}|${out.device}|${out.email || ''}|${out.issued}|${out.contentKey}`;
  let sig;
  try { sig = await crypto.subtle.sign({ name: 'Ed25519' }, k.signKey, enc.encode(text)); }
  catch { sig = await crypto.subtle.sign({ name: 'NODE-ED25519' }, k.signKey, enc.encode(text)); }
  out.sig = b64(sig);
  return out;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
