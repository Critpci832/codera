import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-ignore plain JS worker
import worker from '../server/license/worker.js';

const DEV_A = 'a'.repeat(64), DEV_B = 'b'.repeat(64);
function kv() {
  const m = new Map<string, { v: string; meta?: any }>();
  return {
    m,
    get: async (k: string) => m.get(k)?.v ?? null,
    getWithMetadata: async (k: string) => ({ value: m.get(k)?.v ?? null, metadata: m.get(k)?.meta ?? null }),
    put: async (k: string, v: string, o?: any) => { m.set(k, { v, meta: o?.metadata }); },
    delete: async (k: string) => { m.delete(k); },
    list: async ({ prefix }: any) => ({ keys: [...m].filter(([k]) => k.startsWith(prefix)).map(([name, x]) => ({ name, metadata: x.meta })), list_complete: true }),
  };
}
const env = (extra: any = {}) => ({ STRIPE_KEY: 'x', PRICE_ID: 'p', LICENSES: kv(), ADMIN_USER: 'Felon', ADMIN_PASSWORD: 'correct horse', ...extra });
const post = async (e: any, path: string, body: unknown, token?: string, ip = '1.2.3.4') =>
  (await worker.fetch(new Request('https://w.example' + path, { method: 'POST', body: JSON.stringify(body), headers: { 'cf-connecting-ip': ip, ...(token ? { authorization: `Bearer ${token}` } : {}) } }), e)).json();
afterEach(() => vi.unstubAllGlobals());

describe('admin', () => {
  it('signs in with the right username and password only, and rate-limits guessing', async () => {
    const e = env();
    expect(await post(e, '/admin/login', { user: 'felon', password: 'wrong' })).toMatchObject({ ok: false, code: 'denied' });
    const ok = await post(e, '/admin/login', { user: 'Felon', password: 'correct horse' });
    expect(ok).toMatchObject({ ok: true });
    expect(ok.token).toMatch(/^[0-9a-f]{64}$/);
    expect(await post(e, '/admin/me', {}, ok.token)).toMatchObject({ ok: true });
    expect(await post(e, '/admin/users', {})).toMatchObject({ ok: false, code: 'unauthorized' });
    expect(await post(e, '/admin/users', {}, 'f'.repeat(64))).toMatchObject({ ok: false, code: 'unauthorized' });
    for (let i = 0; i < 4; i++) await post(e, '/admin/login', { user: 'x', password: 'y' }, undefined, '9.9.9.9');
    expect(await post(e, '/admin/login', { user: 'x', password: 'y' }, undefined, '9.9.9.9')).toMatchObject({ ok: false });
    expect(await post(e, '/admin/login', { user: 'Felon', password: 'correct horse' }, undefined, '9.9.9.9')).toMatchObject({ code: 'rate_limited' });
    await post(e, '/admin/logout', {}, ok.token);
    expect(await post(e, '/admin/me', {}, ok.token)).toMatchObject({ code: 'unauthorized' });
  });

  it('is off when no admin secrets are set', async () => {
    expect(await post(env({ ADMIN_USER: '', ADMIN_PASSWORD: '' }), '/admin/login', { user: '', password: '' })).toMatchObject({ code: 'not_configured' });
  });

  it('only the activated computer can sync progress; admins can list, view and revoke', async () => {
    const e: any = env();
    await e.LICENSES.put('gift:CODERA-AB12-CD34', JSON.stringify({ name: 'GOAT', active: true }));
    await e.LICENSES.put('bind:gift_CODERA-AB12-CD34', DEV_A, { metadata: { at: '2026-12-05T10:00:00Z', email: 'GOAT (gift)' } });
    const snap = { name: 'GOAT', version: '1.6.0', courses: { python: { done: [['hello', '2026-12-05', 1, 0, 0]] } } };
    expect(await post(e, '/v1/sync', { purchase: 'gift_CODERA-AB12-CD34', device: DEV_B, snapshot: snap })).toMatchObject({ ok: false, code: 'in_use' });
    expect(await post(e, '/v1/sync', { purchase: 'gift_CODERA-AB12-CD34', device: DEV_A, snapshot: snap })).toMatchObject({ ok: true });
    expect(await post(e, '/v1/sync', { purchase: 'gift_CODERA-AB12-CD34', device: DEV_A, snapshot: snap })).toMatchObject({ ok: true, skipped: true });
    const { token } = await post(e, '/admin/login', { user: 'Felon', password: 'correct horse' });
    const users = await post(e, '/admin/users', {}, token);
    expect(users.users).toHaveLength(1);
    expect(users.users[0]).toMatchObject({ purchase: 'gift_CODERA-AB12-CD34', type: 'gift', name: 'GOAT', done: 1, giftActive: true, activated: true });
    const u = await post(e, '/admin/user', { purchase: 'gift_CODERA-AB12-CD34' }, token);
    expect(u.progress.courses.python.done[0][0]).toBe('hello');
    expect(await post(e, '/admin/action', { purchase: 'gift_CODERA-AB12-CD34', action: 'gift_off' }, token)).toMatchObject({ ok: true });
    expect(JSON.parse(await e.LICENSES.get('gift:CODERA-AB12-CD34')).active).toBe(false);
    expect(await post(e, '/admin/action', { purchase: 'gift_CODERA-AB12-CD34', action: 'reset_computer' }, token)).toMatchObject({ ok: true });
    expect(await e.LICENSES.get('bind:gift_CODERA-AB12-CD34')).toBeNull();
  });

  it('Discord sign-in lets only the listed Discord IDs in', async () => {
    const e: any = env({ DISCORD_CLIENT_ID: 'cid', DISCORD_CLIENT_SECRET: 'csec', ADMIN_DISCORD_IDS: '551364970344873985' });
    for (const [id, expectOk] of [['551364970344873985', true], ['123', false]] as const) {
      const state = (expectOk ? 'a' : 'b').repeat(64);
      const start = await worker.fetch(new Request(`https://w.example/admin/discord/start?state=${state}`), e);
      expect(start.status).toBe(302);
      expect(start.headers.get('location')).toContain('discord.com/oauth2/authorize');
      expect(await post(e, '/admin/discord/poll', { state })).toMatchObject({ code: 'pending' });
      vi.stubGlobal('fetch', vi.fn(async (u: any) => new Response(JSON.stringify(String(u).includes('/token') ? { access_token: 't' } : { id, username: 'tyler' }))));
      const cb = await worker.fetch(new Request(`https://w.example/admin/discord/callback?state=${state}&code=c`), e);
      expect(await cb.text()).toContain(expectOk ? 'Signed in' : 'isn’t a CODERA admin');
      const r = await post(e, '/admin/discord/poll', { state });
      if (expectOk) { expect(r.ok).toBe(true); expect(await post(e, '/admin/me', {}, r.token)).toMatchObject({ ok: true, who: 'discord:tyler' }); }
      else expect(r).toMatchObject({ ok: false, code: 'denied' });
    }
  });
});

describe('bans', () => {
  it('bans a paid or gift user with a reason they see, and can be lifted', async () => {
    const e: any = env();
    await e.LICENSES.put('gift:CODERA-AB12-CD34', JSON.stringify({ name: 'GOAT', active: true }));
    const a = await post(e, '/v1/activate', { query: 'CODERA-AB12-CD34', device: DEV_A });
    expect(a.ok).toBe(true);
    const { token } = await post(e, '/admin/login', { user: 'Felon', password: 'correct horse' });
    expect(await post(e, '/admin/action', { purchase: a.purchase, action: 'ban', reason: '  ' }, token)).toMatchObject({ ok: false });
    expect(await post(e, '/admin/action', { purchase: a.purchase, action: 'ban', reason: 'Sharing your licence' }, token)).toMatchObject({ ok: true });
    const c = await post(e, '/v1/check', { purchase: a.purchase, device: DEV_A });
    expect(c).toMatchObject({ ok: false, code: 'banned' });
    expect(c.message).toContain('Reason: Sharing your licence');
    expect(await post(e, '/v1/activate', { query: 'CODERA-AB12-CD34', device: DEV_A })).toMatchObject({ ok: false, code: 'banned' });
    const list = await post(e, '/admin/users', {}, token);
    expect(list.users[0].banned).toBe(true);
    expect((await post(e, '/admin/user', { purchase: a.purchase }, token)).ban).toMatchObject({ reason: 'Sharing your licence', by: 'password:Felon' });
    expect(await post(e, '/admin/action', { purchase: a.purchase, action: 'unban' }, token)).toMatchObject({ ok: true });
    expect(await post(e, '/v1/check', { purchase: a.purchase, device: DEV_A })).toMatchObject({ ok: true });
  });
});

describe('ratings and gift codes made by admins', () => {
  it('stores one rating per user per lesson and aggregates them for admins', async () => {
    const e: any = env();
    await e.LICENSES.put('gift:CODERA-AB12-CD34', JSON.stringify({ name: 'GOAT', active: true }));
    const a = await post(e, '/v1/activate', { query: 'CODERA-AB12-CD34', device: DEV_A });
    expect(await post(e, '/v1/rate', { purchase: a.purchase, device: DEV_B, course: 'python', lesson: 'l1', rating: 1 })).toMatchObject({ code: 'in_use' });
    expect(await post(e, '/v1/rate', { purchase: a.purchase, device: DEV_A, course: 'python', lesson: 'l1', rating: 1 })).toMatchObject({ ok: true });
    expect(await post(e, '/v1/rate', { purchase: a.purchase, device: DEV_A, course: 'python', lesson: 'l1', rating: -1, comment: 'Confusing example', name: 'GOAT' })).toMatchObject({ ok: true });
    expect(await post(e, '/v1/rate', { purchase: a.purchase, device: DEV_A, course: '../x', lesson: 'l1', rating: 1 })).toMatchObject({ code: 'bad_request' });
    const { token } = await post(e, '/admin/login', { user: 'Felon', password: 'correct horse' });
    const r = await post(e, '/admin/ratings', {}, token);
    expect(r.lessons).toEqual([expect.objectContaining({ course: 'python', lesson: 'l1', up: 0, down: 1, comments: [expect.objectContaining({ c: 'Confusing example', n: 'GOAT' })] })]);
    expect(await post(e, '/v1/rate', { purchase: a.purchase, device: DEV_A, course: 'python', lesson: 'l1', rating: 0 })).toMatchObject({ ok: true });
    expect((await post(e, '/admin/ratings', {}, token)).lessons).toEqual([]);
  });

  it('creates gift codes that expire, and can extend them', async () => {
    const e: any = env();
    const { token } = await post(e, '/admin/login', { user: 'Felon', password: 'correct horse' });
    expect(await post(e, '/admin/gift/create', { name: 'x', days: 5000 }, token)).toMatchObject({ ok: false });
    const g = await post(e, '/admin/gift/create', { name: 'Sam', days: 7 }, token);
    expect(g.code).toMatch(/^CODERA-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    const a = await post(e, '/v1/activate', { query: g.code, device: DEV_A });
    expect(a).toMatchObject({ ok: true, email: 'Sam (gift)' });
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 8 * 86400000);
    const c = await post(e, '/v1/check', { purchase: a.purchase, device: DEV_A });
    expect(c).toMatchObject({ ok: false, code: 'revoked' });
    expect(c.message).toMatch(/expired on/);
    expect(await post(e, '/admin/action', { purchase: a.purchase, action: 'gift_extend', days: 30 }, token)).toMatchObject({ ok: true });
    expect(await post(e, '/v1/check', { purchase: a.purchase, device: DEV_A })).toMatchObject({ ok: true });
    vi.restoreAllMocks();
    expect(await post(e, '/admin/gift/create', { name: 'x' })).toMatchObject({ code: 'unauthorized' });
  });
});

describe('gift rename and delete', () => {
  it('renames a code and deletes it with everything tied to it', async () => {
    const e: any = env();
    const { token } = await post(e, '/admin/login', { user: 'Felon', password: 'correct horse' });
    const g = await post(e, '/admin/gift/create', { name: 'Wrong person', days: 0 }, token);
    const a = await post(e, '/v1/activate', { query: g.code, device: DEV_A });
    expect(await post(e, '/admin/action', { purchase: a.purchase, action: 'gift_rename', reason: 'Sam' }, token)).toMatchObject({ ok: true });
    expect(JSON.parse(await e.LICENSES.get(`gift:${g.code}`)).name).toBe('Sam');
    expect(await post(e, '/admin/action', { purchase: a.purchase, action: 'gift_rename', reason: ' ' }, token)).toMatchObject({ ok: false });
    expect(await post(e, '/admin/action', { purchase: a.purchase, action: 'gift_delete' }, token)).toMatchObject({ ok: true });
    expect(await e.LICENSES.get(`gift:${g.code}`)).toBeNull();
    expect(await e.LICENSES.get(`bind:${a.purchase}`)).toBeNull();
    expect((await post(e, '/admin/users', {}, token)).users).toHaveLength(0);
    expect(await post(e, '/v1/check', { purchase: a.purchase, device: DEV_A })).toMatchObject({ ok: false, code: 'revoked' });
    expect(await post(e, '/admin/action', { purchase: 'cs_x', action: 'gift_delete' }, token)).toMatchObject({ ok: false });
  });
});
