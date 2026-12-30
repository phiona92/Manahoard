import 'fake-indexeddb/auto';
import * as fc from 'fast-check';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { commit, db, deleteCollection, openCollection, snapshot, useCollection } from '../src/data/db.ts';
import { endPairing, followTabs, joinPairing, leavePairing, linkNow, relay, renewPairing, startPairing, useLink } from '../src/data/link.ts';
import { choose, disconnect, saved, useSync } from '../src/data/sync.ts';
import { join, split } from '../src/domain/frames.ts';
import { fromCode, gather, keysOf, learn, linkIn, news, seal, slices, toCode, unseal } from '../src/domain/link.ts';
import type { Keys } from '../src/domain/link.ts';
import { merge, print, same } from '../src/domain/sync.ts';
import type { State } from '../src/domain/sync.ts';
import { serve } from '../server/node.ts';

const none = (): State => ({ moves: [], batches: [], locations: [], slots: [] });
const key = (cn: string) => `aaa|${cn}|en|nonfoil|NM||unsorted`;
const plus = (s: State, id: string, at: string, cn = '1'): State => ({ ...s, batches: [...s.batches, { id, at, kind: 'add', label: '' }], moves: [...s.moves, { id: `${id}/0`, batch: id, at, qty: 1, from: null, to: key(cn) }] });

describe('the code', () => {
  it('survives being written down and typed', () => fc.assert(fc.property(fc.uint8Array({ minLength: 16, maxLength: 16 }), (b) => {
    const c = toCode(b);
    expect(c).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
    for (const x of [c, c.toLowerCase().replace(/-/g, ' '), c.replace(/0/g, 'o').replace(/1/g, 'l'), `https://x.example/#pair=${c}`]) expect(fromCode(x)).toEqual(new Uint8Array(b));
  })));
  it('notices typing mistakes', () => {
    const c = toCode(new Uint8Array(16).map((_, i) => i * 7));
    let missed = 0;
    for (let i = 0; i < c.length; i++) if (c[i] !== '-') for (const x of '0123456789ABCDEFGHJKMNPQRSTVWXYZ') if (x !== c[i] && fromCode(c.slice(0, i) + x + c.slice(i + 1))) missed++;
    expect(missed).toBeLessThan(5);
    for (const x of ['', 'hello', c.slice(1), `${c}0`, c.replace('0', 'U')]) expect(fromCode(x)).toBe(null);
    expect(linkIn('https://x/#trade=abc')).toBe(null);
  });
});

describe('parts', () => {
  it('can only be read with the secret, and not for another box', async () => {
    const a = await keysOf(new Uint8Array(16), 'd1'), same_ = await keysOf(new Uint8Array(16), 'd2'), b = await keysOf(new Uint8Array(16).fill(1), 'd1');
    const s = plus(none(), 'x', '1'), p = await seal(s, a);
    expect(await unseal(p, same_)).toEqual(s);
    expect([a.box === same_.box, a.token === same_.token, a.tag === same_.tag, a.box === b.box]).toEqual([true, true, false, false]);
    await expect(unseal(p, b)).rejects.toThrow();
    await expect(unseal(p, { ...a, box: b.box })).rejects.toThrow();
    await expect(unseal(p.with(20, p[20]! ^ 1), a)).rejects.toThrow();
    await expect(unseal(p.with(0, 2), a)).rejects.toThrow('version');
    expect(new TextDecoder().decode(p)).not.toContain('aaa');
  });
  it('add up to the whole, however large', () => {
    let s = none();
    s = { ...s, moves: Array.from({ length: 20_001 }, (_, i) => ({ id: `m${i}`, batch: `b${i % 50}`, at: '5', qty: 1, from: null, to: key('1') })), batches: Array.from({ length: 50 }, (_, i) => ({ id: `b${i}`, at: '5', kind: 'add' as const, label: '' })), resetAt: '3' };
    expect(slices(s).length).toBe(3);
    expect(same(gather(slices(s)), s)).toBe(true);
    expect(slices(none()).length).toBe(1);
    expect(news(s, learn(new Map(), s))).toBe(null);
    const more = plus(s, 'x', '4');
    expect(news(more, learn(new Map(), s))).toMatchObject({ moves: [{ id: 'x/0' }], batches: [{ id: 'x' }], resetAt: '3' });
    expect(news({ ...s, resetAt: '9' }, learn(new Map(), s))).toBe('all');
  });
  it('mark the content, not its order or its latest time', () => {
    const a = plus(plus(none(), 'x', '5'), 'y', '7'), b = plus(plus(none(), 'y', '7'), 'x', '5');
    expect(print(a)).toBe(print(b));
    expect(print(plus(a, 'z', '6'))).not.toBe(print(a));
    expect(print({ ...a, resetAt: '1' })).not.toBe(print(a));
    expect(print(none())).toBe('');
  });
});

/** Another device, as small as can be: it reads everything and writes everything. */
class Peer {
  k!: Keys; s = none(); n = 0;
  static async of(code: string) { const p = new Peer(); p.k = await keysOf(fromCode(code)!, 'peer'); return p; }
  ask(method: string, h: Record<string, string> = {}, body?: Uint8Array) { return fetch(`${relay.url}/v1/box/${this.k.box}`, { method, headers: { Authorization: `Bearer ${this.k.token}`, 'X-Device': this.k.tag, ...h }, ...(body ? { body: body as BodyInit } : {}) }); }
  async sync() {
    const r = await this.ask('GET');
    if (!r.ok) return r.status;
    this.s = merge(this.s, gather(await Promise.all(split(new Uint8Array(await r.arrayBuffer()))!.map((p) => unseal(p, this.k)))));
    return (await this.ask('PUT', { 'X-Base': r.headers.get('X-Rev')! }, join(await Promise.all(slices(this.s).map((x) => seal(x, this.k)))))).status;
  }
  add(cn: string, at = `zzzzzzzz${this.n}-0000-peer`) { this.s = plus(this.s, `peer${this.n++}${cn}`, at, cn); }
  cards() { return this.s.moves.map((m) => m.to!.split('|')[1]).sort(); }
}
const mine = async () => (await snapshot()).moves.map((m) => m.to!.split('|')[1]).sort();
const add = (cn: string) => commit('add', 'Fox', [{ qty: 1, from: null, to: key(cn) }]);
const state = () => { const { on, trouble } = useLink.getState(); return [on, trouble]; };
const ADMIN = 'a long enough password';
const operate = (body: object) => fetch(`${relay.url}/v1/admin`, { method: 'POST', headers: { Authorization: `Bearer ${ADMIN}` }, body: JSON.stringify(body) });
const clear = async () => { await Promise.all([db.moves.clear(), db.batches.clear(), db.locations.clear(), db.slots.clear(), db.backups.clear(), db.meta.delete('resetAt')]); await vi.waitFor(() => expect(useCollection.getState().stock.size).toBe(0)); };

describe('paired devices', () => {
  let stop = async () => undefined as void, day = Date.now(), url = '';
  beforeAll(async () => { const s = await serve({ admin: ADMIN, now: () => day }); url = s.url; stop = s.close; });
  afterAll(async () => { await leavePairing(); await stop(); });
  beforeEach(async () => { day += 864e5; relay.url = url; await openCollection(); await leavePairing(); await disconnect(); await clear(); await operate({ mode: 'open' }); });

  it('bring each other what is new, and send only that', async () => {
    await add('1');
    expect(await startPairing()).toBe(true);
    const p = await Peer.of(useLink.getState().code);
    p.add('2'); expect(await p.sync()).toBe(200);
    await linkNow();
    expect(await mine()).toEqual(['1', '2']);
    expect(useLink.getState().devices).toBe(2);
    await add('3');
    const sent = vi.spyOn(globalThis, 'fetch');
    await linkNow();
    expect(sent.mock.calls.map((c) => c[1]?.method)).toEqual(['GET', 'POST']);
    sent.mockClear(); await linkNow();
    expect(sent.mock.calls.map((c) => c[1]?.method)).toEqual(['GET']);
    sent.mockRestore();
    await p.sync();
    expect(p.cards()).toEqual(['1', '2', '3']);
    expect(state()).toEqual([true, null]);
  });
  it('go along when another tab pairs or leaves', async () => {
    await add('1'); await startPairing();
    const row = (await db.meta.get('link'))!;
    const tab = followTabs();
    // As another tab would do it: only the database knows.
    await db.meta.delete('link');
    await vi.waitFor(() => expect(useLink.getState().on).toBe(false));
    await db.meta.put(row);
    await vi.waitFor(() => expect([useLink.getState().on, useLink.getState().code]).toEqual([true, JSON.parse(row.value).code]));
    tab.unsubscribe();
  });
  it('pass on something older that came in another way', async () => {
    await add('1'); await startPairing();
    const { moves, batches, locations, slots } = await snapshot();
    const { absorb } = await import('../src/data/db.ts');
    await absorb(plus({ moves, batches, locations, slots: slots ?? [] }, 'old', '000000001-0000-other', '7'));
    await linkNow();
    const p = await Peer.of(useLink.getState().code); await p.sync();
    expect(p.cards()).toEqual(['1', '7']);
  });
  it('lose nothing when both save at once', async () => {
    await add('1'); await startPairing();
    const p = await Peer.of(useLink.getState().code); await p.sync(); await linkNow();
    await add('2'); p.add('3');
    // The other one comes first, right after we have looked.
    const real = globalThis.fetch;
    let done = false;
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, o) => { if (o?.method === 'POST' && !done) { done = true; await p.sync(); } return real(u, o); });
    await linkNow(); spy.mockRestore(); await p.sync();
    expect(done).toBe(true);
    expect(p.cards()).toEqual(['1', '2', '3']); expect(await mine()).toEqual(['1', '2', '3']);
  });
  it('write many parts as one again', async () => {
    await startPairing();
    const kinds: string[] = [], real = globalThis.fetch;
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((u, o) => { if (o?.method !== 'GET') kinds.push(o!.method!); return real(u, o); });
    for (let i = 0; i < 42; i++) { await add(String(i)); await linkNow(); }
    spy.mockRestore();
    expect(kinds.filter((x) => x === 'PUT').length).toBe(1);
    const p = await Peer.of(useLink.getState().code); await p.sync();
    expect(p.cards().length).toBe(42);
  });
  it('take over a pairing on an empty device', async () => {
    await add('1'); await startPairing();
    const { code } = useLink.getState();
    await leavePairing(); await clear();
    expect(await joinPairing(code.toLowerCase())).toBe(true);
    expect(await mine()).toEqual(['1']);
    expect(useSync.getState().choice).toBe(null);
  });
  it('ask before adding up two collections, and keep a given up one from coming back', async () => {
    for (const elsewhere of [false, true]) {
      await clear(); await add('1'); await startPairing();
      const { code } = useLink.getState();
      await leavePairing(); await clear(); await add('8'); await add('9');
      // A file somewhere holds the old cards.
      const old = JSON.parse(JSON.stringify(await snapshot())) as State;
      if (elsewhere) await saved(print(old));
      await joinPairing(code);
      expect(useSync.getState().choice).toMatchObject({ here: 2, there: 1, both: 3, via: 'link' });
      const p = await Peer.of(code); await p.sync();
      expect(p.cards()).toEqual(['1']);
      await choose('file');
      expect(await mine()).toEqual(['1']);
      if (elsewhere) { const { absorb } = await import('../src/data/db.ts'); await absorb(old); expect(await mine()).toEqual(['1']); await disconnect(); }
      await p.sync(); expect(p.cards()).toEqual(['1']);
      await leavePairing();
    }
  });
  it('do not count a device that only looked or gave up', async () => {
    const p = await Peer.of(toCode(crypto.getRandomValues(new Uint8Array(16)))), code = toCode(new Uint8Array(16).fill(9));
    p.k = await keysOf(fromCode(code)!, 'peer'); p.add('1');
    await p.ask('PUT', { 'X-Base': 'new' }, join(await Promise.all(slices(p.s).map((x) => seal(x, p.k)))));
    const seen = async () => (await p.ask('GET')).headers.get('X-Devices');
    await add('8');
    expect(await joinPairing(code)).toBe('ask');
    expect(await seen()).toBe('1');
    await linkNow(); expect(await seen()).toBe('1');
    await leavePairing();
    expect([await seen(), state(), useSync.getState().choice, await mine()]).toEqual(['1', [false, null], null, ['8']]);
    expect(await joinPairing(code)).toBe('ask'); await choose('file');
    expect(await seen()).toBe('2');
    await leavePairing(); await clear();
    expect(await joinPairing(code)).toBe(true);
    await vi.waitFor(async () => expect(await seen()).toBe('2'));
    expect(useLink.getState().devices).toBe(2);
    await p.ask('DELETE');
  });
  it('add up if told so', async () => {
    await add('1'); await startPairing();
    const { code } = useLink.getState();
    await leavePairing(); await clear(); await add('8');
    await joinPairing(code); await choose('both');
    const p = await Peer.of(code); await p.sync();
    expect(p.cards()).toEqual(['1', '8']);
    expect(state()).toEqual([true, null]);
  });
  it('empty the collection everywhere, and on the server', async () => {
    await add('1'); await startPairing();
    const p = await Peer.of(useLink.getState().code); await p.sync();
    await linkNow(); await deleteCollection(); await linkNow();
    const parts = split(new Uint8Array(await (await p.ask('GET')).arrayBuffer()))!;
    expect(parts.length).toBe(1);
    expect((await unseal(parts[0]!, p.k)).moves).toEqual([]);
    await p.sync(); expect(p.cards()).toEqual([]);
  });
  it('end for all or get a new code', async () => {
    await add('1'); await startPairing();
    const { code } = useLink.getState(), p = await Peer.of(code);
    expect(await renewPairing()).toBe(true);
    expect(useLink.getState().code).not.toBe(code);
    expect(await p.sync()).toBe(410);
    expect(await joinPairing(code)).toBe(false);
    expect(useLink.getState().trouble).toBe('gone');
    await leavePairing(); await startPairing();
    const q = await Peer.of(useLink.getState().code); await q.sync();
    await q.ask('DELETE'); await linkNow();
    expect(state()).toEqual([false, 'gone']);
    expect(await mine()).toEqual(['1']);
    expect(await db.meta.get('link').then((x) => JSON.parse(x!.value) as object)).toMatchObject({ gone: true, code: '' });
    await startPairing(); expect(await endPairing()).toBe(true);
    expect([state(), await db.meta.get('link'), await mine()]).toEqual([[false, null], undefined, ['1']]);
  });
  it('get by without the server: away, paused, closed and back', async () => {
    await add('1'); await startPairing();
    const p = await Peer.of(useLink.getState().code);
    relay.url = 'http://127.0.0.1:9';
    await add('2'); await linkNow(); expect(state()).toEqual([true, 'offline']);
    relay.url = url;
    for (const [mode, trouble] of [['paused', 'paused'], ['ended', 'ended'], ['full', null]] as const) { await operate({ mode }); await add(mode); await linkNow(); expect(state()).toEqual([true, trouble]); }
    await p.sync();
    expect(p.cards()).toEqual(['1', '2', 'ended', 'full', 'paused']);
    await leavePairing(); expect(await startPairing()).toBe(false);
    expect(state()).toEqual([false, 'full']);
  });
  it('bring everything back if the server has lost it', async () => {
    await add('1'); await startPairing();
    const { code } = useLink.getState();
    await operate({ mode: 'ended' }); await operate({ wipe: true }); await operate({ mode: 'open' });
    await linkNow();
    const p = await Peer.of(code); await p.sync();
    expect(p.cards()).toEqual(['1']);
    expect(await joinPairing('not a code')).toBe(null);
    expect(state()).toEqual([true, null]);
  });
});
