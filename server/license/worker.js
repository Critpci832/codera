// CODERA licence server: a Cloudflare Worker that checks purchases with Stripe.
//
// The Stripe key never ships in the app. It lives here as the secret STRIPE_KEY
// (a *restricted*, read-only key). Device bindings live in the KV namespace LICENSES.
//
// POST /v1/activate  { query, device }    query = order/receipt/checkout ID or the email used to pay
// POST /v1/check     { purchase, device } re-check on launch (catches refunds)
// POST /v1/release   { purchase, device } frees the computer so the purchase can move
//
// Responses: { ok: true, purchase, email } or { ok: false, code, message }
// codes: not_found | refunded | in_use | bad_request | rate_limited | stripe_error

const STRIPE_VERSION = '2024-06-20';
const RATE_LIMIT_PER_MINUTE = 10;

export default {
  async fetch(request, env) {
    if (request.method === 'GET' && new URL(request.url).pathname === '/') {
      return json({ ok: true, service: 'codera-license' });
    }
    if (request.method !== 'POST') return json({ ok: false, code: 'bad_request', message: 'POST only' }, 405);

    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    if (await rateLimited(env, ip)) {
      return json(fail('rate_limited', 'Too many attempts. Please wait a minute and try again.'), 429);
    }

    let body;
    try { body = await request.json(); } catch { return json(fail('bad_request', 'Invalid request.'), 400); }
    const device = typeof body.device === 'string' && /^[a-f0-9]{64}$/.test(body.device) ? body.device : null;
    if (!device) return json(fail('bad_request', 'Invalid device.'), 400);

    const path = new URL(request.url).pathname;
    try {
      if (path === '/v1/activate') return json(await activate(env, String(body.query || '').trim(), device));
      if (path === '/v1/check') return json(await check(env, String(body.purchase || ''), device));
      if (path === '/v1/release') return json(await release(env, String(body.purchase || ''), device));
      return json(fail('bad_request', 'Unknown endpoint.'), 404);
    } catch (e) {
      console.error(e);
      return json(fail('stripe_error', 'The payment provider could not be reached. Please try again shortly.'), 502);
    }
  },
};

// ---------------------------------------------------------------- endpoints

async function activate(env, query, device) {
  if (!query || query.length > 200) return fail('not_found', 'Enter your order ID or the email you paid with.');
  const sessions = await findSessions(env, query);
  let sawRefund = false, sawInUse = false;
  for (const id of sessions) {
    const p = await purchaseState(env, id);
    if (!p.valid) { if (p.refunded) sawRefund = true; continue; }
    const bound = await env.LICENSES.get(`bind:${id}`);
    if (bound && bound !== device) { sawInUse = true; continue; }
    if (!bound) await env.LICENSES.put(`bind:${id}`, device, { metadata: { at: new Date().toISOString(), email: p.email } });
    return { ok: true, purchase: id, email: p.email };
  }
  if (sawInUse) return fail('in_use', 'This purchase is already activated on another computer.');
  if (sawRefund) return fail('refunded', 'This order was refunded, so it can no longer be used.');
  return fail('not_found', 'No paid order matches that order ID or email.');
}

async function check(env, purchase, device) {
  if (!purchase.startsWith('cs_')) return fail('bad_request', 'Invalid purchase.');
  const p = await purchaseState(env, purchase);
  if (!p.valid) return p.refunded ? fail('refunded', 'This order was refunded.') : fail('not_found', 'This purchase is no longer valid.');
  const bound = await env.LICENSES.get(`bind:${purchase}`);
  if (bound && bound !== device) return fail('in_use', 'This purchase is now activated on another computer.');
  if (!bound) await env.LICENSES.put(`bind:${purchase}`, device, { metadata: { at: new Date().toISOString(), email: p.email } });
  return { ok: true, purchase, email: p.email };
}

async function release(env, purchase, device) {
  const bound = await env.LICENSES.get(`bind:${purchase}`);
  if (bound === device) await env.LICENSES.delete(`bind:${purchase}`);
  return { ok: true, purchase };
}

// ---------------------------------------------------------------- Stripe lookups

/** Checkout Session IDs that might belong to what the customer typed. */
async function findSessions(env, raw) {
  const q = raw.replace(/^#/, '').trim();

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

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
