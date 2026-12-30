import { liveQuery } from 'dexie';
import { create } from 'zustand';
import { join, split } from '../domain/frames.ts';
import { fromCode, gather, keysOf, learn, news, newSecret, seal, slices, toCode, unseal } from '../domain/link.ts';
import type { Keys, Known } from '../domain/link.ts';
import { print, strangers } from '../domain/sync.ts';
import type { State } from '../domain/sync.ts';
import { absorb, db, united, useCollection } from './db.ts';
import { cardsIn, local, pairing, useSync } from './sync.ts';

/**
 * Sync between paired devices through a letterbox on a small server (see server/). Only encrypted parts travel:
 * at first the whole collection, later what is new. To take the feature out, leave VITE_RELAY empty; to remove it
 * for good, delete this file, domain/link.ts, ui/Link.tsx and server/, and the few places the compiler then names.
 */
export const relay = { url: ((import.meta.env?.VITE_RELAY as string | undefined) ?? '').replace(/\/+$/, '') };
export const canPair = () => !!relay.url;

/**
 * offline and paused pass by themselves. full: no new pairings for now. ended: the service is no more.
 * gone: someone ended the pairing for all devices. unknown: nothing lies under this code.
 */
export type LinkTrouble = 'offline' | 'paused' | 'full' | 'ended' | 'gone' | 'unknown' | 'tooBig' | 'newFile' | 'failed';
interface Row { code: string; /** What the letterbox last held, in its own words. */ rev: string; /** The same in ours, see `print`. */ mark: string; last: number | null; devices: number; gone?: boolean }
interface Link { known: boolean; on: boolean; busy: boolean; trouble: LinkTrouble | null; code: string; mark: string; last: number | null; devices: number; /** Minutes this device's clock is ahead of the server's, if it matters. */ skew: number }
const off = { on: false, busy: false, trouble: null, code: '', mark: '', last: null, devices: 0 };
export const useLink = create<Link>(() => ({ known: false, skew: 0, ...off }));
const set = useLink.setState;

const load = async (): Promise<Row | null> => { const x = (await db.meta.get('link'))?.value; return x ? JSON.parse(x) as Row : null; };
const store = async (r: Row) => { await db.meta.put({ key: 'link', value: JSON.stringify(r) }); set({ on: !r.gone, code: r.code, mark: r.mark, last: r.last, devices: r.devices, ...(r.gone ? { trouble: 'gone' as const } : {}) }); };
const device = async () => (await db.meta.get('device'))?.value ?? '';

/* ---------- the letterbox ---------- */

class Refused extends Error { why: LinkTrouble | 'moved' | 'none'; constructor(why: LinkTrouble | 'moved' | 'none') { super(why); this.why = why; } }
let poll = 30, eager = false;
/** While someone waits for the other device, it should show up at once. */
export const waitForOther = (on: boolean) => { eager = on; if (on) void linkNow(); };
async function ask(k: Keys, method: 'GET' | 'PUT' | 'POST' | 'DELETE', o: { have?: string; base?: string; parts?: Uint8Array[]; me?: boolean; /** Only looking: the server must not count this device yet. */ quiet?: boolean } = {}) {
  let r: Response;
  try {
    r = await fetch(`${relay.url}/v1/box/${k.box}${o.me ? '/me' : ''}`, {
      method, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(60_000),
      headers: { Authorization: `Bearer ${k.token}`, ...(o.quiet ? {} : { 'X-Device': k.tag }), ...(o.have ? { 'X-Have': o.have } : {}), ...(o.base ? { 'X-Base': o.base } : {}) },
      ...(o.parts ? { body: new Blob([join(o.parts) as BlobPart]) } : {}),
    });
    const at = Date.parse(r.headers.get('Date') ?? ''), skew = at ? Math.round((Date.now() - at) / 6e4) : 0;
    set({ skew: Math.abs(skew) >= 10 ? skew : 0 });
    const n = Number(r.headers.get('X-Poll'));
    if (n >= 5) poll = Math.min(n, 3600);
    if (r.ok) return { rev: r.headers.get('X-Rev') ?? '', full: r.headers.get('X-Full') === '1', count: Number(r.headers.get('X-Parts')), devices: Number(r.headers.get('X-Devices')) || 1, parts: r.status === 200 && method === 'GET' ? split(new Uint8Array(await r.arrayBuffer())) : [] };
  } catch { throw new Refused('offline'); }
  const { why } = await r.json().catch(() => ({})) as { why?: string };
  throw new Refused(why === 'ended' || why === 'gone' || why === 'full' || why === 'paused' || why === 'moved' || why === 'none' ? why : why === 'big' ? 'tooBig' : r.status === 429 || r.status >= 500 ? 'paused' : 'failed');
}
const reasonFor = (e: unknown): LinkTrouble => (e instanceof Refused ? (e.why === 'none' ? 'unknown' : e.why === 'moved' ? 'failed' : e.why) : (e as Error).message === 'version' ? 'newFile' : 'failed');
const sealed = (s: State[], k: Keys) => Promise.all(s.map((x) => seal(x, k)));

/* ---------- staying the same ---------- */

/** What the letterbox holds, as far as this visit has seen it, and for which `rev` that is true. */
let known: Known | null = null, knownAt = '', count = 0;
/** What the server found too large; there is no use in sending the same again. */
let big = '';
/** So many parts are kept before they are written as one again. */
const PARTS = 40;

async function round(answered: boolean): Promise<void> {
  // Another device may save while we read; then the round starts over.
  for (let i = 0; i < 5; i++) {
    const row = await load();
    if (!row || row.gone) return void set({ on: false });
    const k = await keysOf(fromCode(row.code)!, await device()), before = await local(), clean = row.mark !== '' && print(before) === row.mark;
    if (knownAt !== row.rev) known = null;
    // Nothing changed here since we agreed, so our own content tells what lies there.
    if (!known && clean) known = learn(new Map(), before);
    // Until it is clear that this device joins, the others must not take it for paired.
    const quiet = !row.mark && !answered;
    let base = 'new', devices = 1;
    try {
      const got = await ask(k, 'GET', { have: row.rev, quiet });
      if (!got.parts) throw new Refused('failed');
      base = got.rev; count = got.count; devices = got.devices;
      if (got.parts.length) {
        const there = gather(await Promise.all(got.parts.map((p) => unseal(p, k))));
        known = got.full ? learn(new Map(), there) : known && learn(known, there);
        if (!row.mark && !answered && strangers(before, there)) return void useSync.setState({ choice: { file: there, here: cardsIn(before), there: cardsIn(there), both: cardsIn(united(before, there)), via: 'link' } });
        await absorb(there, quiet);
      }
    } catch (e) {
      // Cleared after a year without a visit. Everything is still here, so it goes back.
      if (e instanceof Refused && e.why === 'none') known = null; else throw e;
    }
    const now = await local(), fresh = known ? news(now, known) : 'all';
    let rev = base;
    if (fresh) {
      if (big && big === print(now)) throw new Refused('tooBig');
      try {
        const all = async () => { const r = await ask(k, 'PUT', { base, parts: await sealed(slices(now), k) }); known = learn(new Map(), now); return r; };
        const add = async (s: State) => { const r = await ask(k, 'POST', { base, parts: await sealed([s], k) }); learn(known!, s); return r; };
        const r = fresh === 'all' || count >= PARTS ? await all() : await add(fresh).catch((e: unknown) => { if (e instanceof Refused && e.why === 'tooBig') return all(); throw e; });
        rev = r.rev; count = r.count; devices = r.devices; saved = Date.now();
      } catch (e) { if (e instanceof Refused && e.why === 'moved') continue; if (e instanceof Refused && e.why === 'tooBig') big = print(now); throw e; }
    }
    knownAt = rev;
    // The pairing may have been ended in another tab meanwhile.
    if ((await load())?.code !== row.code) return;
    if (quiet && !fresh) again = true;
    await store({ ...row, rev, mark: print(now), last: Date.now(), devices });
    return void set({ trouble: null });
  }
  throw new Refused('failed');
}

let again = false, saved = 0, timer: ReturnType<typeof setTimeout> | undefined;
const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible';
function plan(seconds: number) { clearTimeout(timer); timer = setTimeout(() => { if (visible()) void linkNow(); }, seconds * 1000); }

/** One round. Called often and from many places; does nothing if there is nothing to do. */
export async function linkNow(answered = false): Promise<void> {
  if (!canPair() || !useLink.getState().on || useSync.getState().choice) return;
  if (useLink.getState().busy) { again = true; return; }
  set({ busy: true });
  const go = async () => {
    try { await round(answered); } catch (e) {
      const trouble = reasonFor(e), row = trouble === 'gone' ? await load() : null;
      set({ trouble });
      // Nothing under this code will ever work again, on any device.
      if (row) await store({ ...row, code: '', rev: '', mark: '', gone: true });
    }
  };
  // Two tabs would otherwise do everything twice.
  if (globalThis.navigator?.locks) await navigator.locks.request('manahoard.link', go); else await go();
  set({ busy: false });
  const { trouble, on } = useLink.getState();
  if (again) { again = false; return linkNow(); }
  if (on && trouble !== 'ended') plan(trouble ? Math.max(poll, 60) : eager && poll < 60 && useLink.getState().devices < 2 ? 4 : poll);
}
pairing.on = () => useLink.getState().on;
pairing.answered = () => linkNow(true);

/* ---------- beginning and ending ---------- */

const enter = async (work: () => Promise<void>): Promise<boolean> => {
  set({ busy: true, trouble: null });
  try { await work(); return true; } catch (e) { set({ trouble: reasonFor(e) }); return false; } finally { set({ busy: false }); }
};
async function open(secret: Uint8Array): Promise<void> {
  const k = await keysOf(secret, await device()), now = await local();
  const r = await ask(k, 'PUT', { base: 'new', parts: await sealed(slices(now), k) });
  known = learn(new Map(), now); knownAt = r.rev; count = r.count;
  await store({ code: toCode(secret), rev: r.rev, mark: print(now), last: Date.now(), devices: r.devices });
}
export async function startPairing(): Promise<boolean> {
  const ok = await enter(() => open(newSecret()));
  if (ok) plan(5);
  return ok;
}
/** Returns null if the text is no code at all, and 'ask' if the user first has to say what to do with two collections. */
export async function joinPairing(text: string): Promise<boolean | 'ask' | null> {
  const secret = fromCode(text);
  if (!secret) return null;
  const ok = await enter(async () => {
    const k = await keysOf(secret, await device()), got = await ask(k, 'GET', { quiet: true });
    if (!got.parts?.length) throw new Refused('failed');
    await unseal(got.parts[0]!, k);
    await store({ code: toCode(secret), rev: '', mark: '', last: null, devices: got.devices });
  });
  if (!ok) return false;
  await linkNow();
  if (useSync.getState().choice?.via === 'link') return 'ask';
  return useLink.getState().on && !useLink.getState().trouble;
}
const forget = async () => { clearTimeout(timer); known = null; knownAt = ''; await db.meta.delete('link'); set({ ...off }); if (useSync.getState().choice?.via === 'link') useSync.setState({ choice: null }); };
/** Only this device. The others go on, whether or not the server hears of it. */
export async function leavePairing() {
  const row = await load();
  if (row?.code) void keysOf(fromCode(row.code)!, await device()).then((k) => ask(k, 'DELETE', { me: true })).catch(() => undefined);
  await forget();
}
/** For all devices. What lies on the server is deleted at once, the cards stay on every device. */
export const endPairing = () => enter(async () => {
  const row = await load();
  if (row?.code) await ask(await keysOf(fromCode(row.code)!, await device()), 'DELETE');
  await forget();
});
/** A new code, and the old one stops working everywhere. */
export const renewPairing = () => enter(async () => {
  const old = await load(), me = await device();
  await open(newSecret());
  // If the old one cannot be ended now, it stays, or it would lie there for good with nobody able to open it.
  if (old?.code) await ask(await keysOf(fromCode(old.code)!, me), 'DELETE').catch(async (e: unknown) => {
    const made = await load();
    await store(old);
    if (made) await ask(await keysOf(fromCode(made.code)!, me), 'DELETE').catch(() => undefined);
    throw e;
  });
  plan(5);
});

/** Paired, renewed or ended in another tab: this one goes along. */
export const followTabs = () => liveQuery(load).subscribe({ next: (now) => {
  const { on, code, busy } = useLink.getState();
  if (busy) return;
  if (!now) { if (on) { clearTimeout(timer); set({ ...off }); } return; }
  if (now.gone || now.code === code) return;
  set({ on: true, trouble: null, code: now.code, mark: now.mark, last: now.last, devices: now.devices });
  void linkNow();
}, error: () => undefined });

let started = false;
/** Picks up where the last visit ended, and stays with it while the app is open. */
export async function startLink() {
  if (started || !canPair()) return void set({ known: true });
  started = true;
  const row = await load();
  if (row) await store(row);
  set({ known: true });
  void linkNow();
  useCollection.subscribe((c, old) => {
    const { on, mark, trouble } = useLink.getState();
    if (!on || trouble === 'ended' || c.print === old.print || c.print === mark) return;
    // Soon after a change, but not for each of many in a row.
    plan(Math.max(1, 10 - (Date.now() - saved) / 1000));
  });
  document.addEventListener('visibilitychange', () => {
    const { on, mark, trouble } = useLink.getState();
    // On the way out only if there is something to pass on; the system leaves a few seconds for it.
    if (on && trouble !== 'ended' && (visible() || useCollection.getState().print !== mark)) void linkNow();
  });
  addEventListener('online', () => void linkNow());
  followTabs();
}
