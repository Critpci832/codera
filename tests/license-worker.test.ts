import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-ignore plain JS worker
import worker from '../server/license/worker.js';

const PRICE = 'price_codera';
const DEV_A = 'a'.repeat(64);
const DEV_B = 'b'.repeat(64);

function kv() {
  const m = new Map<string, string>();
  return {
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => { m.set(k, v); },
    delete: async (k: string) => { m.delete(k); },
  };
}

const sessions: Record<string, any> = {
  cs_paid: { id: 'cs_paid', status: 'complete', payment_status: 'paid', payment_intent: 'pi_paid', customer_details: { email: 'ada@x.org' }, line_items: { data: [{ price: { id: PRICE } }] } },
  cs_refunded: { id: 'cs_refunded', status: 'complete', payment_status: 'paid', payment_intent: 'pi_refunded', customer_details: { email: 'bo@x.org' }, line_items: { data: [{ price: { id: PRICE } }] } },
  cs_newlink: { id: 'cs_newlink', status: 'complete', payment_status: 'paid', payment_intent: 'pi_paid', customer_details: { email: 'di@x.org' }, line_items: { data: [{ price: { id: 'price_unlisted', product: 'prod_new' } }] } },
  cs_other: { id: 'cs_other', status: 'complete', payment_status: 'paid', payment_intent: 'pi_other', customer_details: { email: 'cy@x.org' }, line_items: { data: [{ price: { id: 'price_something_else' } }] } },
};
const intents: Record<string, any> = {
  pi_paid: { status: 'succeeded', latest_charge: { refunded: false, amount_refunded: 0 } },
  pi_refunded: { status: 'succeeded', latest_charge: { refunded: true, amount_refunded: 1000 } },
  pi_other: { status: 'succeeded', latest_charge: { refunded: false, amount_refunded: 0 } },
};

function fakeStripe() {
  return vi.fn(async (input: any) => {
    const url = new URL(String(input));
    const ok = (d: unknown) => new Response(JSON.stringify(d), { status: 200 });
    const p = url.pathname;
    if (p.startsWith('/v1/checkout/sessions/')) {
      const s = sessions[decodeURIComponent(p.split('/').pop()!)];
      return s ? ok(s) : new Response('{}', { status: 404 });
    }
    if (p === '/v1/checkout/sessions') {
      const email = url.searchParams.get('customer_details[email]');
      const pi = url.searchParams.get('payment_intent');
      return ok({ data: Object.values(sessions).filter(s => (email && s.customer_details.email === email) || (pi && s.payment_intent === pi)) });
    }
    if (p.startsWith('/v1/payment_intents/')) return ok(intents[p.split('/').pop()!]);
    if (p === '/v1/charges') return ok({ has_more: false, data: [{ id: 'ch_1', receipt_number: '1234-5678', payment_intent: 'pi_paid' }] });
    return new Response('{}', { status: 404 });
  });
}

const env = () => ({ STRIPE_KEY: 'rk_test', PRICE_ID: `price_old, ${PRICE}`, PRODUCT_ID: 'prod_old,prod_new', LICENSES: kv() });
const call = async (e: any, path: string, body: unknown, ip = '1.1.1.1') =>
  (await worker.fetch(new Request('https://w.example' + path, { method: 'POST', body: JSON.stringify(body), headers: { 'cf-connecting-ip': ip } }), e)).json();

afterEach(() => vi.unstubAllGlobals());

describe('licence worker', () => {
  it('activates by checkout ID, email and receipt number, and binds one computer', async () => {
    vi.stubGlobal('fetch', fakeStripe());
    const e = env();
    expect(await call(e, '/v1/activate', { query: 'cs_paid', device: DEV_A })).toMatchObject({ ok: true, purchase: 'cs_paid', email: 'ada@x.org' });
    expect(await call(e, '/v1/activate', { query: 'ADA@x.org', device: DEV_A })).toMatchObject({ ok: true, purchase: 'cs_paid' });
    expect(await call(e, '/v1/activate', { query: '#1234-5678', device: DEV_A })).toMatchObject({ ok: true, purchase: 'cs_paid' });
    expect(await call(e, '/v1/activate', { query: 'cs_paid', device: DEV_B })).toMatchObject({ ok: false, code: 'in_use' });
    expect(await call(e, '/v1/check', { purchase: 'cs_paid', device: DEV_A })).toMatchObject({ ok: true });
    expect(await call(e, '/v1/check', { purchase: 'cs_paid', device: DEV_B })).toMatchObject({ ok: false, code: 'in_use' });
    await call(e, '/v1/release', { purchase: 'cs_paid', device: DEV_A });
    expect(await call(e, '/v1/activate', { query: 'cs_paid', device: DEV_B })).toMatchObject({ ok: true });
  });

  it('rejects refunds, other products, unknown orders and bad input', async () => {
    vi.stubGlobal('fetch', fakeStripe());
    const e = env();
    expect(await call(e, '/v1/activate', { query: 'cs_refunded', device: DEV_A })).toMatchObject({ ok: false, code: 'refunded' });
    expect(await call(e, '/v1/activate', { query: 'bo@x.org', device: DEV_A })).toMatchObject({ ok: false, code: 'refunded' });
    expect(await call(e, '/v1/activate', { query: 'cs_other', device: DEV_A })).toMatchObject({ ok: false, code: 'not_found' });
    expect(await call(e, '/v1/activate', { query: 'cs_newlink', device: DEV_B })).toMatchObject({ ok: true });
    expect(await call(e, '/v1/activate', { query: 'cs_nope', device: DEV_A })).toMatchObject({ ok: false, code: 'not_found' });
    expect(await call(e, '/v1/activate', { query: 'hello', device: DEV_A })).toMatchObject({ ok: false, code: 'not_found' });
    expect(await call(e, '/v1/activate', { query: 'cs_paid', device: 'short' })).toMatchObject({ ok: false, code: 'bad_request' });
  });

  it('rate-limits repeated attempts from one address', async () => {
    vi.stubGlobal('fetch', fakeStripe());
    const e = env();
    let last: any;
    for (let i = 0; i < 12; i++) last = await call(e, '/v1/activate', { query: 'x@y.z', device: DEV_A }, '9.9.9.9');
    expect(last).toMatchObject({ ok: false, code: 'rate_limited' });
  });
});

describe('licence worker: sharing protection', () => {
  const DEV_C = 'c'.repeat(64), OLD = 'd'.repeat(64);
  it('limits moves to one per cooldown and a maximum in total', async () => {
    vi.stubGlobal('fetch', fakeStripe());
    const e: any = { ...env(), MAX_MOVES: '2', MOVE_COOLDOWN_DAYS: '30', SUPPORT_CONTACT: 'help@codera.test' };
    expect(await call(e, '/v1/activate', { query: 'cs_paid', device: DEV_A })).toMatchObject({ ok: true });
    // someone else can't release it
    await call(e, '/v1/release', { purchase: 'cs_paid', device: DEV_B });
    expect(await call(e, '/v1/activate', { query: 'cs_paid', device: DEV_B })).toMatchObject({ ok: false, code: 'in_use' });
    // first move is allowed straight away
    expect(await call(e, '/v1/release', { purchase: 'cs_paid', device: DEV_A })).toMatchObject({ ok: true, movesLeft: 1 });
    expect(await call(e, '/v1/activate', { query: 'cs_paid', device: DEV_B })).toMatchObject({ ok: true });
    // moving straight back is blocked by the cooldown, and the purchase stays on B
    const r = await call(e, '/v1/release', { purchase: 'cs_paid', device: DEV_B });
    expect(r).toMatchObject({ ok: false, code: 'move_limit' });
    expect(r.message).toMatch(/once every 30 days/);
    expect(r.message).toMatch(/help@codera\.test/);
    expect(await call(e, '/v1/check', { purchase: 'cs_paid', device: DEV_B })).toMatchObject({ ok: true });
    expect(await call(e, '/v1/check', { purchase: 'cs_paid', device: DEV_A })).toMatchObject({ ok: false, code: 'in_use' });
    // after the cooldown: second move ok, third hits the total limit
    const later = Date.now() + 31 * 86400000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    expect(await call(e, '/v1/release', { purchase: 'cs_paid', device: DEV_B })).toMatchObject({ ok: true, movesLeft: 0 });
    expect(await call(e, '/v1/activate', { query: 'cs_paid', device: DEV_C })).toMatchObject({ ok: true });
    vi.spyOn(Date, 'now').mockReturnValue(later + 62 * 86400000);
    expect(await call(e, '/v1/release', { purchase: 'cs_paid', device: DEV_C })).toMatchObject({ ok: false, code: 'move_limit' });
    vi.restoreAllMocks();
  });

  it('upgrades an activation made with the old device ID without counting it as a move', async () => {
    vi.stubGlobal('fetch', fakeStripe());
    const e: any = env();
    expect(await call(e, '/v1/activate', { query: 'cs_paid', device: OLD })).toMatchObject({ ok: true });   // as 1.3 did
    expect(await call(e, '/v1/check', { purchase: 'cs_paid', device: DEV_A, legacy: OLD })).toMatchObject({ ok: true });
    expect(await call(e, '/v1/check', { purchase: 'cs_paid', device: DEV_A })).toMatchObject({ ok: true });
    // a friend who copies the old ID can't take it over now
    expect(await call(e, '/v1/check', { purchase: 'cs_paid', device: DEV_B, legacy: OLD })).toMatchObject({ ok: false, code: 'in_use' });
    expect(await e.LICENSES.get('moves:cs_paid')).toBeNull();
  });
});

describe('licence worker: gift codes', () => {
  it('activates a gift code, binds one computer, and locks out once switched off or deleted', async () => {
    vi.stubGlobal('fetch', fakeStripe());
    const e: any = env();
    await e.LICENSES.put('gift:CODERA-AB12-CD34', JSON.stringify({ name: 'Sam', active: true }));
    const a = await call(e, '/v1/activate', { query: 'codera-ab12-cd34', device: DEV_A });
    expect(a).toMatchObject({ ok: true, purchase: 'gift_CODERA-AB12-CD34', email: 'Sam (gift)' });
    expect(await call(e, '/v1/activate', { query: 'CODERA-AB12-CD34', device: DEV_B })).toMatchObject({ ok: false, code: 'in_use' });
    expect(await call(e, '/v1/check', { purchase: a.purchase, device: DEV_A })).toMatchObject({ ok: true });
    await e.LICENSES.put('gift:CODERA-AB12-CD34', JSON.stringify({ name: 'Sam', active: false }));
    expect(await call(e, '/v1/check', { purchase: a.purchase, device: DEV_A })).toMatchObject({ ok: false, code: 'revoked' });
    expect(await call(e, '/v1/activate', { query: 'CODERA-AB12-CD34', device: DEV_A })).toMatchObject({ ok: false, code: 'revoked' });
    await e.LICENSES.put('gift:CODERA-AB12-CD34', JSON.stringify({ name: 'Sam', active: true }));
    expect(await call(e, '/v1/check', { purchase: a.purchase, device: DEV_A })).toMatchObject({ ok: true });
    await e.LICENSES.delete('gift:CODERA-AB12-CD34');
    expect(await call(e, '/v1/check', { purchase: a.purchase, device: DEV_A })).toMatchObject({ ok: false, code: 'revoked' });
    expect(await call(e, '/v1/activate', { query: 'CODERA-ZZZZ-9999', device: DEV_A })).toMatchObject({ ok: false, code: 'not_found' });
    expect(await call(e, '/v1/check', { purchase: 'gift_../../x', device: DEV_A })).toMatchObject({ ok: false, code: 'bad_request' });
  });
});
