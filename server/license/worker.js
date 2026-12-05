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
// codes: not_found | refunded | revoked | banned | in_use | move_limit | bad_request | rate_limited | stripe_error

const STRIPE_VERSION = '2024-06-20';
const RATE_LIMIT_PER_MINUTE = 10;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === 'GET' && path === '/') {
      return json({ ok: true, service: 'codera-license', keyId: (await keys(env))?.keyId ?? null });
    }
    if (request.method === 'GET' && path === '/admin/discord/start') return discordStart(env, url);
    if (request.method === 'GET' && path === '/admin/discord/callback') return discordCallback(env, url);
    if (request.method !== 'POST') return json({ ok: false, code: 'bad_request', message: 'POST only' }, 405);

    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    let body;
    try { body = await request.json(); } catch { return json(fail('bad_request', 'Invalid request.'), 400); }

    if (path.startsWith('/admin/')) {
      try { return await admin(env, request, path, body, ip); }
      catch (e) { console.error(e); return json(fail('server_error', 'Something went wrong on the server.'), 500); }
    }

    if (path !== '/v1/sync' && path !== '/v1/rate' && await rateLimited(env, ip)) {
      return json(fail('rate_limited', 'Too many attempts. Please wait a minute and try again.'), 429);
    }
    const hex64 = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v) ? v : null;
    const device = hex64(body.device);
    if (!device) return json(fail('bad_request', 'Invalid device.'), 400);
    const legacy = hex64(body.legacy);

    try {
      if (path === '/v1/sync') return json(await sync(env, String(body.purchase || ''), device, legacy, body.snapshot, request));
      if (path === '/v1/rate') return json(await rate(env, String(body.purchase || ''), device, legacy, body));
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
    if (!p.valid) { if (p.expired) return expiredFail(env, p.expired); if (p.refunded) sawRefund = true; if (p.revoked && !p.missing) sawRevoked = true; continue; }
    const ban = await banOf(env, id);
    if (ban) return bannedFail(env, ban);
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
  if (!p.valid && p.expired) return expiredFail(env, p.expired);
  if (!p.valid && p.revoked) return fail('revoked', 'This licence has been switched off.' + support(env));
  const ban = await banOf(env, purchase);
  if (ban) return bannedFail(env, ban);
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

const expiredFail = (env, when) => fail('revoked', `This gift code expired on ${new Date(when).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.` + support(env));

// ---------------------------------------------------------------- lesson ratings

/** Thumbs up/down (and an optional comment) on a lesson, one per user per lesson. */
async function rate(env, purchase, device, legacy, body) {
  if (!validPurchase(purchase)) return fail('bad_request', 'Invalid purchase.');
  const bound = await env.LICENSES.get(`bind:${purchase}`);
  if (!bound || (bound !== device && bound !== legacy)) return inUse(env);
  const course = String(body.course || ''), lesson = String(body.lesson || '');
  if (!/^[a-z0-9_-]{1,40}$/i.test(course) || !/^[a-z0-9_.-]{1,80}$/i.test(lesson)) return fail('bad_request', 'Invalid lesson.');
  const key = `rating:${course}:${lesson}:${purchase}`;
  if (body.rating === 0) { await env.LICENSES.delete(key); return { ok: true }; }
  const value = body.rating === 1 ? 1 : body.rating === -1 ? -1 : null;
  if (value === null) return fail('bad_request', 'Invalid rating.');
  const comment = String(body.comment || '').trim().slice(0, 500);
  const name = String(body.name || '').trim().slice(0, 40);
  const at = new Date().toISOString();
  // Everything the dashboard needs fits in the key's metadata (KV allows 1 KB), so listing is one call.
  await env.LICENSES.put(key, '1', { metadata: { r: value, c: comment.slice(0, 400), n: name, at } });
  return { ok: true };
}

// ---------------------------------------------------------------- bans

/** A ban (set from the admin dashboard) locks a purchase or gift code and tells the person why. */
async function banOf(env, purchase) {
  try { return JSON.parse((await env.LICENSES.get(`ban:${purchase}`)) || 'null'); } catch { return null; }
}
const bannedFail = (env, ban) => fail('banned', `Your CODERA access has been suspended. Reason: ${ban.reason}${/[.!?]$/.test(ban.reason) ? '' : '.'}` + support(env));

// ---------------------------------------------------------------- progress sync

/**
 * Stores a summary of a user's progress (no code they wrote) so the admin dashboard can show it.
 * Only the computer the purchase is activated on can send it. Writes are throttled to one every
 * few minutes per purchase to stay well inside Cloudflare KV's free limits.
 */
async function sync(env, purchase, device, legacy, snapshot, request) {
  if (!validPurchase(purchase)) return fail('bad_request', 'Invalid purchase.');
  if (!snapshot || typeof snapshot !== 'object') return fail('bad_request', 'Invalid progress.');
  const bound = await env.LICENSES.get(`bind:${purchase}`);
  if (!bound || (bound !== device && bound !== legacy)) return inUse(env);
  const text = JSON.stringify(snapshot);
  if (text.length > 300000) return fail('bad_request', 'Progress too large.');
  const prev = await env.LICENSES.getWithMetadata(`user:${purchase}`);
  const last = Date.parse(prev?.metadata?.lastSeen || 0);
  if (Date.now() - last < 4 * 60000) return { ok: true, skipped: true };
  const lastSeen = new Date().toISOString();
  const country = request.cf?.country || '';
  const value = { ...snapshot, server: { lastSeen, country, device: device.slice(0, 12) } };
  const done = Object.values(snapshot.courses || {}).reduce((a, c) => a + (Array.isArray(c?.done) ? c.done.length : 0), 0);
  await env.LICENSES.put(`user:${purchase}`, JSON.stringify(value), {
    metadata: { lastSeen, name: String(snapshot.name || '').slice(0, 60), version: String(snapshot.version || '').slice(0, 20), done, courses: Object.keys(snapshot.courses || {}).length, country },
  });
  return { ok: true };
}

// ---------------------------------------------------------------- admin

// Admin sign-in uses Worker secrets, never anything in the app:
//   ADMIN_USER, ADMIN_PASSWORD                    username + password sign-in
//   DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET      "Sign in with Discord" (an app at discord.com/developers)
//   ADMIN_DISCORD_IDS                             Discord user IDs allowed in, comma-separated
// Sessions last 12 hours and are stored only as a hash.

const ADMIN_TTL = 12 * 3600;
const sha256hex = async t => hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));
const randomHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));

async function safeEqual(a, b) {
  // Compare hashes so timing doesn't leak the length or contents of the secret.
  const [x, y] = await Promise.all([sha256hex(String(a)), sha256hex(String(b))]);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0 && String(a).length === String(b).length;
}

async function newSession(env, who) {
  const token = randomHex(32);
  await env.LICENSES.put(`adminsess:${await sha256hex(token)}`, JSON.stringify({ who, at: new Date().toISOString() }), { expirationTtl: ADMIN_TTL });
  return token;
}

async function adminSession(env, request) {
  const t = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!/^[0-9a-f]{64}$/.test(t)) return null;
  return JSON.parse((await env.LICENSES.get(`adminsess:${await sha256hex(t)}`)) || 'null');
}

async function limit(env, key, max, windowSec) {
  const k = `rla:${key}:${Math.floor(Date.now() / (windowSec * 1000))}`;
  const n = Number((await env.LICENSES.get(k)) || 0) + 1;
  await env.LICENSES.put(k, String(n), { expirationTtl: Math.max(60, windowSec * 2) });
  return n > max;
}

async function listAll(env, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await env.LICENSES.list({ prefix, cursor, limit: 1000 });
    out.push(...page.keys);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}

async function admin(env, request, path, body, ip) {
  if (path === '/admin/login') {
    if (!env.ADMIN_USER || !env.ADMIN_PASSWORD) return json(fail('not_configured', 'Admin sign-in isn’t set up on the server yet.'));
    if (await limit(env, `login:${ip}`, 5, 900)) return json(fail('rate_limited', 'Too many sign-in attempts. Try again in 15 minutes.'), 429);
    const okUser = await safeEqual(String(body.user || '').trim().toLowerCase(), String(env.ADMIN_USER).trim().toLowerCase());
    const okPass = await safeEqual(String(body.password || ''), String(env.ADMIN_PASSWORD));
    if (!okUser || !okPass) return json(fail('denied', 'Wrong username or password.'));
    return json({ ok: true, token: await newSession(env, `password:${env.ADMIN_USER}`), who: env.ADMIN_USER });
  }
  if (path === '/admin/discord/poll') {
    if (await limit(env, `poll:${ip}`, 40, 60)) return json(fail('rate_limited', 'Slow down.'), 429);
    const state = String(body.state || '');
    if (!/^[0-9a-f]{64}$/.test(state)) return json(fail('bad_request', 'Invalid request.'));
    const v = JSON.parse((await env.LICENSES.get(`discstate:${state}`)) || 'null');
    if (!v) return json(fail('expired', 'The Discord sign-in expired. Try again.'));
    if (v.status === 'pending') return json(fail('pending', 'Waiting for Discord…'));
    await env.LICENSES.delete(`discstate:${state}`);
    if (v.status === 'denied') return json(fail('denied', v.message || 'That Discord account isn’t an admin.'));
    return json({ ok: true, token: v.token, who: v.who });
  }

  const session = await adminSession(env, request);
  if (!session) return json(fail('unauthorized', 'Please sign in again.'), 401);
  if (path === '/admin/me') return json({ ok: true, who: session.who });
  if (path === '/admin/logout') {
    const t = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    await env.LICENSES.delete(`adminsess:${await sha256hex(t)}`);
    return json({ ok: true });
  }

  if (path === '/admin/users') {
    const [binds, users, gifts, moves, bans] = await Promise.all(['bind:', 'user:', 'gift:', 'moves:', 'ban:'].map(p => listAll(env, p)));
    const map = new Map();
    const get = id => { if (!map.has(id)) map.set(id, { purchase: id, type: id.startsWith('gift_') ? 'gift' : 'purchase' }); return map.get(id); };
    for (const k of binds) Object.assign(get(k.name.slice(5)), { activated: true, activatedAt: k.metadata?.at, email: k.metadata?.email });
    for (const k of users) Object.assign(get(k.name.slice(5)), { ...k.metadata, synced: true });
    for (const k of moves) get(k.name.slice(6)).moved = true;
    for (const k of bans) get(k.name.slice(4)).banned = true;
    const giftVals = await Promise.all(gifts.map(async k => [k.name.slice(5), JSON.parse((await env.LICENSES.get(k.name)) || '{}')]));
    for (const [code, g] of giftVals) Object.assign(get(`gift_${code}`), { giftName: g.name, giftActive: g.active !== false, giftExpires: g.expires || null, giftCreatedAt: g.created || null });
    const list = [...map.values()].sort((a, b) => String(b.lastSeen || b.activatedAt || '').localeCompare(String(a.lastSeen || a.activatedAt || '')));
    return json({ ok: true, users: list });
  }

  if (path === '/admin/gift/create') {
    const name = String(body.name || '').trim().slice(0, 60) || 'Gift';
    const days = Number(body.days || 0);
    if (!(days === 0 || (Number.isInteger(days) && days >= 1 && days <= 3650))) return json(fail('bad_request', 'Choose how long the code lasts.'));
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code;
    for (let i = 0; i < 5 && !code; i++) {
      const b = crypto.getRandomValues(new Uint8Array(8));
      const c = `CODERA-${[...b.slice(0, 4)].map(x => A[x % 32]).join('')}-${[...b.slice(4)].map(x => A[x % 32]).join('')}`;
      if (!(await env.LICENSES.get(`gift:${c}`))) code = c;
    }
    if (!code) return json(fail('server_error', 'Couldn’t make a unique code. Try again.'));
    const g = { name, active: true, created: new Date().toISOString(), by: session.who, ...(days ? { expires: new Date(Date.now() + days * 86400000).toISOString() } : {}) };
    await env.LICENSES.put(`gift:${code}`, JSON.stringify(g));
    return json({ ok: true, code, gift: g });
  }

  if (path === '/admin/ratings') {
    const keys = await listAll(env, 'rating:');
    const lessons = new Map();
    for (const k of keys) {
      const [, course, lesson, purchase] = k.name.split(':');
      const id = `${course}:${lesson}`;
      if (!lessons.has(id)) lessons.set(id, { course, lesson, up: 0, down: 0, comments: [] });
      const L = lessons.get(id), m = k.metadata || {};
      if (m.r === 1) L.up++; else if (m.r === -1) L.down++;
      if (m.c) L.comments.push({ r: m.r, c: m.c, n: m.n || '', at: m.at, purchase });
      L.last = !L.last || (m.at && m.at > L.last) ? m.at : L.last;
    }
    for (const L of lessons.values()) L.comments.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return json({ ok: true, lessons: [...lessons.values()] });
  }

  const purchase = String(body.purchase || '');
  if (!validPurchase(purchase)) return json(fail('bad_request', 'Invalid user.'));

  if (path === '/admin/user') {
    const [bind, user, mv, ban] = await Promise.all([
      env.LICENSES.getWithMetadata(`bind:${purchase}`), env.LICENSES.get(`user:${purchase}`), env.LICENSES.get(`moves:${purchase}`), banOf(env, purchase),
    ]);
    const gift = purchase.startsWith('gift_') ? JSON.parse((await env.LICENSES.get(`gift:${purchase.slice(5)}`)) || 'null') : null;
    return json({ ok: true, purchase, ban, activated: !!bind?.value, activatedAt: bind?.metadata?.at, email: bind?.metadata?.email, moves: JSON.parse(mv || 'null'), gift, progress: JSON.parse(user || 'null') });
  }

  if (path === '/admin/action') {
    const action = String(body.action || '');
    if (action === 'gift_rename') {
      if (!purchase.startsWith('gift_')) return json(fail('bad_request', 'Not a gift code.'));
      const name = String(body.reason || '').trim().slice(0, 60);
      if (!name) return json(fail('bad_request', 'Type a name.'));
      const k = `gift:${purchase.slice(5)}`;
      const g = JSON.parse((await env.LICENSES.get(k)) || 'null');
      if (!g) return json(fail('bad_request', 'That gift code no longer exists.'));
      await env.LICENSES.put(k, JSON.stringify({ ...g, name }));
      return json({ ok: true });
    }
    if (action === 'gift_delete') {
      // Removes the code and everything tied to it. If someone had activated it, they're locked out.
      if (!purchase.startsWith('gift_')) return json(fail('bad_request', 'Not a gift code.'));
      await Promise.all([`gift:${purchase.slice(5)}`, `bind:${purchase}`, `user:${purchase}`, `moves:${purchase}`, `ban:${purchase}`].map(k => env.LICENSES.delete(k)));
      return json({ ok: true });
    }
    if (action === 'gift_extend') {
      if (!purchase.startsWith('gift_')) return json(fail('bad_request', 'Not a gift code.'));
      const days = Number(body.days || 30);
      const k = `gift:${purchase.slice(5)}`;
      const g = JSON.parse((await env.LICENSES.get(k)) || '{}');
      if (days === 0) delete g.expires;
      else g.expires = new Date(Math.max(Date.now(), Date.parse(g.expires || 0) || 0) + days * 86400000).toISOString();
      await env.LICENSES.put(k, JSON.stringify(g));
      return json({ ok: true, expires: g.expires || null });
    }
    if (action === 'gift_off' || action === 'gift_on') {
      if (!purchase.startsWith('gift_')) return json(fail('bad_request', 'Not a gift code.'));
      const k = `gift:${purchase.slice(5)}`;
      const g = JSON.parse((await env.LICENSES.get(k)) || '{}');
      await env.LICENSES.put(k, JSON.stringify({ ...g, active: action === 'gift_on' }));
      return json({ ok: true });
    }
    if (action === 'ban') {
      const reason = String(body.reason || '').trim().slice(0, 300);
      if (!reason) return json(fail('bad_request', 'Give a reason for the ban. The person will see it.'));
      await env.LICENSES.put(`ban:${purchase}`, JSON.stringify({ reason, at: new Date().toISOString(), by: session.who }));
      return json({ ok: true });
    }
    if (action === 'unban') { await env.LICENSES.delete(`ban:${purchase}`); return json({ ok: true }); }
    if (action === 'reset_computer') { await env.LICENSES.delete(`bind:${purchase}`); return json({ ok: true }); }
    if (action === 'reset_moves') { await env.LICENSES.delete(`moves:${purchase}`); return json({ ok: true }); }
    return json(fail('bad_request', 'Unknown action.'));
  }
  return json(fail('bad_request', 'Unknown endpoint.'), 404);
}

// "Sign in with Discord": the app opens /admin/discord/start in the browser with a random state,
// then polls /admin/discord/poll with the same state until this callback has finished.
async function discordStart(env, url) {
  const state = url.searchParams.get('state') || '';
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) return page('Discord sign-in isn’t set up on the server yet.');
  if (!/^[0-9a-f]{64}$/.test(state)) return page('Invalid sign-in link.');
  await env.LICENSES.put(`discstate:${state}`, JSON.stringify({ status: 'pending' }), { expirationTtl: 600 });
  const q = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, response_type: 'code', scope: 'identify', state, prompt: 'consent', redirect_uri: `${url.origin}/admin/discord/callback` });
  return Response.redirect(`https://discord.com/oauth2/authorize?${q}`, 302);
}

async function discordCallback(env, url) {
  const state = url.searchParams.get('state') || '', code = url.searchParams.get('code') || '';
  if (!/^[0-9a-f]{64}$/.test(state)) return page('Invalid sign-in link.');
  const cur = JSON.parse((await env.LICENSES.get(`discstate:${state}`)) || 'null');
  if (!cur || cur.status !== 'pending') return page('This sign-in link has expired. Start again from CODERA.');
  const deny = async message => { await env.LICENSES.put(`discstate:${state}`, JSON.stringify({ status: 'denied', message }), { expirationTtl: 300 }); return page(message); };
  if (!code) return deny('Discord sign-in was cancelled.');
  const tok = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: `${url.origin}/admin/discord/callback` }),
  }).then(r => r.json()).catch(() => null);
  if (!tok?.access_token) return deny('Discord didn’t accept the sign-in. Try again.');
  const me = await fetch('https://discord.com/api/users/@me', { headers: { authorization: `Bearer ${tok.access_token}` } }).then(r => r.json()).catch(() => null);
  const allowed = String(env.ADMIN_DISCORD_IDS || '').split(',').map(x => x.trim()).filter(Boolean);
  if (!me?.id || !allowed.includes(String(me.id))) return deny('That Discord account isn’t a CODERA admin.');
  const who = `discord:${me.username || me.id}`;
  await env.LICENSES.put(`discstate:${state}`, JSON.stringify({ status: 'ok', token: await newSession(env, who), who }), { expirationTtl: 300 });
  return page('Signed in as a CODERA admin. You can close this tab and go back to CODERA.', true);
}

function page(message, ok = false) {
  const esc = t => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return new Response(`<!doctype html><meta charset="utf-8"><title>CODERA admin</title><body style="margin:0;height:100vh;display:grid;place-items:center;background:#070B16;color:#E8EDF8;font:16px system-ui"><div style="text-align:center;max-width:420px;padding:32px;border:1px solid #23314F;border-radius:18px;background:#0F172A"><div style="font-size:40px">${ok ? '✅' : '⚠️'}</div><p>${esc(message)}</p></div></body>`,
    { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' } });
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
    if (g.expires && Date.now() > Date.parse(g.expires)) return { valid: false, revoked: true, expired: g.expires, email: g.name || '' };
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
