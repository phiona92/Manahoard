import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { join, split } from '../src/domain/frames.ts';
import { Hub, LIMITS } from '../server/hub.ts';
import { serve, sqlite } from '../server/node.ts';

const ADMIN = 'a long enough password';
let now = Date.UTC(2026, 11, 26, 12);
let url = '', stop = async () => undefined as void;
beforeAll(async () => { const s = await serve({ admin: ADMIN, now: () => now, origins: 'https://app.example' }); url = s.url; stop = s.close; });
afterAll(() => stop());

let n = 0;
const box = () => (++n).toString(16).padStart(32, '0');
const token = 'x'.repeat(40), bytes = (s: string) => new TextEncoder().encode(s);
interface Ask { have?: string; base?: string; parts?: string[]; token?: string; device?: string; at?: string; raw?: Uint8Array }
const call = (method: string, id: string, o: Ask = {}) => fetch(`${o.at ?? url}/v1/box/${id}`, { method, headers: { Authorization: `Bearer ${o.token ?? token}`, ...(o.have ? { 'X-Have': o.have } : {}), ...(o.base ? { 'X-Base': o.base } : {}), ...(o.device ? { 'X-Device': o.device } : {}) }, ...(o.raw || o.parts ? { body: (o.raw ?? join(o.parts!.map(bytes))) as BodyInit } : {}) });
const read = async (r: Response) => split(new Uint8Array(await r.arrayBuffer()))!.map((p) => new TextDecoder().decode(p));
const why = async (r: Response) => [r.status, (await r.json() as { why: string }).why];
const admin = (body?: object, password = ADMIN, at = url) => fetch(`${at}/v1/admin`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${password}` }, ...(body ? { body: JSON.stringify(body) } : {}) });

describe('letterbox', () => {
  it('hands out everything first and then only what is new', async () => {
    const id = box(), a = await call('PUT', id, { base: 'new', parts: ['one', 'two'] }), rev = a.headers.get('X-Rev')!;
    expect(a.status).toBe(200);
    const b = await call('GET', id);
    expect([b.headers.get('X-Full'), b.headers.get('X-Rev'), await read(b)]).toEqual(['1', rev, ['one', 'two']]);
    expect((await call('GET', id, { have: rev })).status).toBe(204);
    const c = await call('POST', id, { base: rev, parts: ['three'] }), later = c.headers.get('X-Rev')!;
    const d = await call('GET', id, { have: rev });
    expect([d.headers.get('X-Full'), await read(d)]).toEqual(['0', ['three']]);
    const e = await call('PUT', id, { base: later, parts: ['all'] });
    for (const have of [rev, later]) { const f = await call('GET', id, { have }); expect([f.headers.get('X-Full'), await read(f)]).toEqual(['1', ['all']]); }
    expect((await call('GET', id, { have: e.headers.get('X-Rev')! })).status).toBe(204);
  });
  it('lets only one of two win who save at once', async () => {
    const id = box(), rev = (await call('PUT', id, { base: 'new', parts: ['a'] })).headers.get('X-Rev')!;
    const all = await Promise.all(['b', 'c', 'd'].map((p) => call('POST', id, { base: rev, parts: [p] })));
    expect(all.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect((await call('PUT', id, { base: 'new', parts: ['z'] })).status).toBe(409);
    expect((await read(await call('GET', id))).length).toBe(2);
  });
  it('opens only with the right token and tells apart what is wrong', async () => {
    const id = box();
    expect(await why(await call('GET', id))).toEqual([404, 'none']);
    expect(await why(await call('POST', id, { base: 'x-1', parts: ['a'] }))).toEqual([404, 'none']);
    await call('PUT', id, { base: 'new', parts: ['a'] });
    for (const m of ['GET', 'PUT', 'DELETE']) expect(await why(await call(m, id, { token: 'y'.repeat(40), ...(m === 'PUT' ? { parts: ['x'], base: 'new' } : {}) }))).toEqual([403, 'token']);
    expect(await why(await call('PUT', id, { base: 'new', raw: new Uint8Array([0, 0, 0, 9, 1]) }))).toEqual([400, 'parts']);
    expect(await why(await call('PUT', id, { base: 'new', raw: join([new Uint8Array(LIMITS.part + 1)]) }))).toEqual([413, 'big']);
    expect((await call('GET', 'no-id')).status).toBe(404);
  });
  it('limits the parts of one pairing, until they are written as one', async () => {
    now += 864e5;
    const id = box();
    let rev = (await call('PUT', id, { base: 'new', parts: Array.from({ length: LIMITS.parts }, () => 'p') })).headers.get('X-Rev')!;
    expect(await why(await call('POST', id, { base: rev, parts: ['q'] }))).toEqual([413, 'big']);
    rev = (await call('PUT', id, { base: rev, parts: ['p'] })).headers.get('X-Rev')!;
    expect((await call('POST', id, { base: rev, parts: ['q'] })).status).toBe(200);
  });
  it('counts devices and forgets one that leaves', async () => {
    const id = box(), rev = (await call('PUT', id, { base: 'new', parts: ['a'], device: 'aaaaaaaa' })).headers.get('X-Rev')!;
    const b = await call('GET', id, { have: rev, device: 'bbbbbbbb' });
    expect(b.headers.get('X-Devices')).toBe('2');
    await call('DELETE', `${id}/me`, { device: 'bbbbbbbb' });
    expect((await call('GET', id, { have: rev, device: 'aaaaaaaa' })).headers.get('X-Devices')).toBe('1');
  });
  it('deletes a pairing for all and tells the others', async () => {
    const id = box(), rev = (await call('PUT', id, { base: 'new', parts: ['a'] })).headers.get('X-Rev')!;
    expect((await call('DELETE', id)).status).toBe(204);
    expect(await why(await call('GET', id, { have: rev }))).toEqual([410, 'gone']);
    expect(await why(await call('PUT', id, { base: 'new', parts: ['a'] }))).toEqual([410, 'gone']);
  });
  it('answers only the app on the web', async () => {
    const ask = (Origin: string, method = 'GET') => fetch(`${url}/v1/box/${box()}`, { method, headers: { Origin } });
    expect((await ask('https://app.example', 'OPTIONS')).headers.get('Access-Control-Allow-Origin')).toBe('https://app.example');
    expect((await ask('https://app.example')).headers.get('Access-Control-Expose-Headers')).toContain('X-Rev');
    const other = await ask('https://other.example');
    expect([other.status, other.headers.get('Access-Control-Allow-Origin')]).toEqual([403, null]);
  });
});

describe('operating it', () => {
  it('shows only sums, and only with the password', async () => {
    expect((await admin(undefined, 'wrong password, sorry')).status).toBe(403);
    const d = await (await admin()).json() as { boxes: { n: number }; days: { requests: number }[] };
    expect(d.boxes.n).toBeGreaterThan(3);
    expect(d.days[0]!.requests).toBeGreaterThan(0);
    expect(JSON.stringify(d)).not.toContain('00000000000000');
    expect((await (await fetch(`${url}/admin`)).text())).toContain('Passwort');
  });
  it('can take no new ones, pause, end and go on, with everything still there', async () => {
    const id = box(), rev = (await call('PUT', id, { base: 'new', parts: ['a'] })).headers.get('X-Rev')!;
    await admin({ mode: 'full' });
    expect(await why(await call('PUT', box(), { base: 'new', parts: ['a'] }))).toEqual([503, 'full']);
    expect((await call('GET', id, { have: rev })).status).toBe(204);
    await admin({ mode: 'paused' });
    expect(await why(await call('GET', id))).toEqual([503, 'paused']);
    expect((await admin({ wipe: true })).status).toBe(409);
    await admin({ mode: 'ended' });
    expect(await why(await call('GET', id))).toEqual([410, 'ended']);
    await admin({ mode: 'open', poll: 45 });
    const r = await call('GET', id);
    expect([r.headers.get('X-Poll'), await read(r)]).toEqual(['45', ['a']]);
    expect((await admin({ mode: 'other' })).status).toBe(400);
    await admin({ boxes: 1 });
    expect(await why(await call('PUT', box(), { base: 'new', parts: ['a'] }))).toEqual([503, 'full']);
    await admin({ boxes: 100 });
  });
  it('stops one address from filling it', async () => {
    now += 864e5;
    const got = [];
    for (let i = 0; i < LIMITS.fresh + 1; i++) got.push((await call('PUT', box(), { base: 'new', parts: ['a'] })).status);
    expect(got).toEqual([...Array<number>(LIMITS.fresh).fill(200), 429]);
    now += 864e5;
    expect((await call('PUT', box(), { base: 'new', parts: ['a'] })).status).toBe(200);
  });
  it('clears what nobody used for a year and keeps the sums of each day', async () => {
    const id = box();
    await call('PUT', id, { base: 'new', parts: ['a'], device: 'aaaaaaaa' });
    now += 200 * 864e5;
    expect((await call('GET', id)).status).toBe(200);
    now += 300 * 864e5;
    expect((await call('GET', id)).status).toBe(200);
    now += 366 * 864e5;
    expect(await why(await call('GET', id))).toEqual([404, 'none']);
    const d = await (await admin()).json() as { boxes: { n: number }; days: { active: number | null }[] };
    expect(d.boxes.n).toBe(0);
    expect(d.days.at(-1)!.active).toBeGreaterThan(0);
  });
  it('asks apps to come less often when the day gets crowded', async () => {
    const store = sqlite(':memory:'), hub = new Hub({ store, defaults: { daily: 1000 } });
    const go = () => hub.handle(new Request(`http://x/v1/box/${box()}`, { headers: { Authorization: `Bearer ${token}` } }), '');
    expect((await go()).headers.get('X-Poll')).toBe('30');
    store.sql('UPDATE days SET requests = 600');
    expect((await go()).headers.get('X-Poll')).toBe('60');
    store.sql('UPDATE days SET requests = 950');
    expect((await go()).headers.get('X-Poll')).toBe('600');
  });
});

describe('the server on a machine of one\'s own', () => {
  it('knows the address people typed, even behind a proxy that does the encryption', async () => {
    const own = await serve({ admin: ADMIN, origins: 'https://app.example', proxy: true });
    const ask = (proto?: string) => fetch(`${own.url}/v1/admin`, { headers: { Authorization: `Bearer ${ADMIN}`, Origin: own.url.replace('http:', 'https:'), ...(proto ? { 'X-Forwarded-Proto': proto } : {}) } });
    expect([(await ask('https')).status, (await ask()).status]).toEqual([200, 403]);
    await own.close();
  });
  it('tells a web page that something is too large, and tells its own time', async () => {
    const r = await fetch(`${url}/v1/box/${box()}`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'X-Base': 'new', Origin: 'https://app.example' }, body: new Uint8Array(LIMITS.box + 2e5) });
    expect([r.headers.get('Access-Control-Allow-Origin'), await why(r)]).toEqual(['https://app.example', [413, 'big']]);
    expect((await call('GET', box())).headers.get('Date')).toBeTruthy();
  });
});
