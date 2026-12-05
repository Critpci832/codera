import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
// @ts-ignore plain JS worker
import worker from '../server/license/worker.js';
import { contentKeyHex, keyIdHex, signingPublicKeyB64, verifySignature } from '../electron/keys';
import { encryptPack, decryptPack } from '../electron/contentpack';
import { dirReader, loadCourse } from '../electron/content';
const require = createRequire(import.meta.url);
const buildKeys = require('../scripts/keys.cjs');

const MASTER = 'ab'.repeat(32), OTHER = 'cd'.repeat(32), DEV = 'a'.repeat(64);
const kv = () => { const m = new Map<string, string>(); return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => { m.set(k, v); }, delete: async (k: string) => { m.delete(k); } }; };
const session = { id: 'cs_paid', status: 'complete', payment_status: 'paid', payment_intent: 'pi_paid', customer_details: { email: 'ada@x.org' }, line_items: { data: [{ price: { id: 'price_codera' } }] } };
const stripe = () => vi.fn(async (input: any) => {
  const p = new URL(String(input)).pathname;
  const ok = (d: unknown) => new Response(JSON.stringify(d));
  if (p === '/v1/checkout/sessions/cs_paid') return ok(session);
  if (p.startsWith('/v1/payment_intents/')) return ok({ status: 'succeeded', latest_charge: { refunded: false, amount_refunded: 0 } });
  return new Response('{}', { status: 404 });
});
const call = async (e: any, path: string, body?: unknown) => (await worker.fetch(new Request('https://w.example' + path, body ? { method: 'POST', body: JSON.stringify(body), headers: { 'cf-connecting-ip': String(Math.random()) } } : {}), e)).json();
afterEach(() => vi.unstubAllGlobals());

describe('protection keys', () => {
  it('build scripts and the app derive identical keys', () => {
    expect(buildKeys.contentKeyHex(MASTER)).toBe(contentKeyHex(MASTER));
    expect(buildKeys.keyIdHex(MASTER)).toBe(keyIdHex(MASTER));
    expect(buildKeys.signingPublicKeyB64(MASTER)).toBe(signingPublicKeyB64(MASTER));
  });

  it('the licence server signs answers the app accepts, and reports the matching key ID', async () => {
    vi.stubGlobal('fetch', stripe());
    const e = { STRIPE_KEY: 'x', PRICE_ID: 'price_codera', LICENSES: kv(), CODERA_MASTER_KEY: MASTER };
    expect(await call(e, '/')).toMatchObject({ keyId: keyIdHex(MASTER) });
    const r = await call(e, '/v1/activate', { query: 'cs_paid', device: DEV });
    expect(r).toMatchObject({ ok: true, device: DEV, contentKey: contentKeyHex(MASTER) });
    expect(verifySignature(signingPublicKeyB64(MASTER), r)).toBe(true);
    // a server with any other key (or a tampered answer) is rejected
    expect(verifySignature(signingPublicKeyB64(OTHER), r)).toBe(false);
    expect(verifySignature(signingPublicKeyB64(MASTER), { ...r, device: 'b'.repeat(64) })).toBe(false);
    expect(verifySignature(signingPublicKeyB64(MASTER), { ...r, contentKey: '00'.repeat(32) })).toBe(false);
    expect(verifySignature(signingPublicKeyB64(MASTER), { ...r, sig: undefined })).toBe(false);
  });

  it('without a master key the server still works, unsigned and without a content key', async () => {
    vi.stubGlobal('fetch', stripe());
    const r = await call({ STRIPE_KEY: 'x', PRICE_ID: 'price_codera', LICENSES: kv() }, '/v1/activate', { query: 'cs_paid', device: DEV });
    expect(r.ok).toBe(true);
    expect(r.sig).toBeUndefined();
    expect(r.contentKey).toBeUndefined();
  });
});

describe('encrypted content', () => {
  it('round-trips the real course content and refuses the wrong key', () => {
    const read = dirReader('content');
    const files = { 'languages.yaml': read('languages.yaml'), 'courses/python/course.yaml': read('courses/python/course.yaml') };
    const pack = encryptPack(files, contentKeyHex(MASTER), keyIdHex(MASTER));
    expect(pack.includes(Buffer.from('Python'))).toBe(false);
    expect(decryptPack(pack, contentKeyHex(MASTER))).toEqual(files);
    expect(() => decryptPack(pack, contentKeyHex(OTHER))).toThrow();
  });
  it('loads a course through a reader, and blocks paths outside the content folder', () => {
    expect(loadCourse(dirReader('content'), 'python').modules.length).toBeGreaterThan(3);
    expect(() => dirReader('content')('../package.json')).toThrow();
  });
});
