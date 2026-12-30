/// <reference lib="webworker" />
import init from '@sqlite.org/sqlite-wasm';
import type { Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { RECIPE } from '../../scanner/hash.ts';
import { TILE_BYTES, TILE_RECIPE } from '../../scanner/turbo/kernel.ts';
import type { Book, Guide, How } from '../domain/combos.ts';
import type { Lookup } from '../domain/import.ts';
import type { Precon } from '../domain/precons.ts';
import { Catalog } from './catalog.ts';
import type { Browse, OwnedTile } from './catalog.ts';
import type { Order, Sort } from '../domain/order.ts';
import type { CorePatch, LangPatch } from './patch.ts';
import { SCHEMA, unpackHashes, unpackScan } from './schema.ts';
import type { CatalogFile, Manifest } from './schema.ts';
import { filesOf, goalOf, isNewer } from '../domain/pace.ts';
import type { Pace } from '../domain/pace.ts';

export type Status =
  | { state: 'opening' }
  | { state: 'loading'; done: number; total: number }
  | { state: 'ready'; version: string; source: string; prices: string; langs: string[]; /** Bytes to load for each language there is. */ sizes: Record<string, number>; checking: boolean; /** Bytes of a newer catalogue that waits, because it is not time for it yet. */ waiting: number | null }
  | { state: 'failed'; reason: 'offline' | 'damaged' | 'outdated' | 'other' };
export type Call = { id: number; fn: string; args: unknown[] };
export type Reply = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string } | { status: Status };

const post = (m: Reply) => self.postMessage(m);
/** The app may live in a subfolder, and the worker script sits in its assets folder. */
const base = new URL("data/", new URL(import.meta.env.DEV ? "/" : "../", self.location.href)).href;
/** The address is shared with other apps of the same owner, hence the prefix. */
const STORE = 'manahoard-catalog';
const MANIFEST = `${base}current`;

let sqlite: Promise<Sqlite3Static> | undefined;
let open: Catalog | null = null;
let current: Manifest | null = null;
let owned: OwnedTile[] = [];
/** Languages the user has switched on. English is part of the core, German always comes along. */
let active: string[] = [];
const wanted = () => ['de', ...active];
const chosen = (m: Manifest) => m.langs.filter((f) => wanted().includes(f.lang!));
let pace: Pace = 'now';
/** The next round takes the newest catalogue, whatever the pace. */
let force = false;
/** Bytes that taking it would load; null if there is nothing newer. */
let waits: number | null = null;
/** Fingerprints that came with the patch, to go behind those of the scanner's file. */
let extraLooks: Uint32Array = new Uint32Array(0);
/** What is open right now; a language may be missing until it has arrived. */
let used: CatalogFile[] = [];
/** Changes whenever answers may change. */
const names = (list: CatalogFile[]) => list.map((f) => f.name).join();

class Damaged extends Error {}

async function unpack(gz: Blob) {
  return new Uint8Array(await new Response(gz.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

async function start(m: Manifest, read: (f: CatalogFile) => Promise<Blob>, langs = chosen(m)) {
  const s = await (sqlite ??= init()), text = new TextDecoder(), codes = langs.map((f) => f.lang!);
  const json = async <T,>(f: CatalogFile | undefined) => (f ? JSON.parse(text.decode(await unpack(await read(f)))) as T : undefined);
  const patch = await json<CorePatch>(m.patch?.core);
  const next = new Catalog(s, await unpack(await read(m.core)), patch);
  for (const f of langs) next.addLanguage(f.lang!, await unpack(await read(f)), await json<LangPatch>(m.patch?.langs.find((x) => x.lang === f.lang)));
  next.setPrices(await unpack(await read(m.prices)), m.priceIds && await unpack(await read(m.priceIds)));
  next.setOwned(owned);
  open?.close();
  open = next;
  current = m;
  extraLooks = unpackHashes(patch?.hashes ?? '');
  used = filesOf(m, codes);
}

const ready = (checking: boolean) => {
  if (current) post({ status: { state: 'ready', version: names(used), source: current.patch?.built ?? current.source, prices: current.prices.asOf, langs: open!.langs, sizes: Object.fromEntries(current.langs.map((f) => [f.lang!, f.size])), checking, waiting: waits } });
};

async function download(f: CatalogFile, progress: (n: number) => void): Promise<Blob> {
  const r = await fetch(base + f.name);
  if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const reader = r.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    progress(value.length);
  }
  const blob = new Blob(parts);
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  if ([...sum].map((x) => x.toString(16).padStart(2, '0')).join('') !== f.sha256) throw new Damaged(f.name);
  return blob;
}

/** Browsers that may not keep anything still get a catalogue, it is just loaded anew on every visit. */
type Shelf = Pick<Cache, 'match' | 'put' | 'delete' | 'keys'>;
const shelf = async (): Promise<Shelf> => { try { return await caches.open(STORE); } catch { return { match: async () => undefined, put: async () => undefined, delete: async () => false, keys: async () => [] }; } };

async function load() {
  const store = await shelf();
  if (!open) {
    post({ status: { state: 'opening' } });
    try {
      const m = (await (await store.match(MANIFEST))?.json()) as Manifest | undefined;
      if (m?.schema === SCHEMA) {
        const here: CatalogFile[] = [];
        const at = async (f?: CatalogFile) => !f || !!await store.match(base + f.name);
        for (const f of chosen(m)) if (await at(f) && await at(m.patch?.langs.find((x) => x.lang === f.lang))) here.push(f);
        await start(m, async (f) => { const r = await store.match(base + f.name); if (!r) throw new Error('gone'); return r.blob(); }, here);
      }
    } catch { /* a broken copy is simply fetched again */ }
  }
  ready(true);
  try {
    const r = await fetch(`${base}manifest.json`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const now = (await r.json()) as Manifest;
    if (now.schema !== SCHEMA) { if (!open) post({ status: { state: 'failed', reason: 'outdated' } }); return; }
    const stored = new Set((await store.keys()).map((k) => k.url)), here = (f: CatalogFile) => stored.has(base + f.name);
    const scans = !!current?.scan && here(current.scan), turbo = !!current?.turbo && here(current.turbo);
    const m = goalOf(open && current, now, force ? 'now' : pace, wanted(), here), files = filesOf(m, wanted());
    const settle = () => { const later = isNewer(now, m); waits = later ? [...filesOf(now, wanted()), ...(scans && now.scan ? [now.scan] : []), ...(turbo && now.turbo ? [now.turbo] : [])].reduce((n, f) => (here(f) || f.name === m.prices.name ? n : n + f.size), 0) : null; };
    // The files that are only loaded on demand may have changed all the same.
    if (open && names(files) === names(used)) { current = m; settle(); await store.put(MANIFEST, new Response(JSON.stringify(m))).catch(() => undefined); return; }
    const total = files.reduce((n, f) => n + f.size, 0);
    let done = 0;
    const got = new Map<string, Blob>();
    for (const f of files) {
      const kept = await store.match(base + f.name);
      if (kept) { done += f.size; got.set(f.name, await kept.blob()); continue; }
      const blob = await download(f, (n) => { done += n; if (!open) post({ status: { state: 'loading', done, total } }); });
      got.set(f.name, blob);
      // Kept at once: whoever loses the connection halfway need not load it again.
      await store.put(base + f.name, new Response(blob)).catch(() => undefined);
    }
    // The old catalogue stays in use until the new one is complete and has opened.
    const light = new Set([current, m].flatMap((x) => [x?.prices.name, x?.priceIds?.name])), heavy = (l: CatalogFile[]) => names(l.filter((f) => !light.has(f.name)));
    if (open && heavy(files) === heavy(used)) { open.setPrices(await unpack(got.get(m.prices.name)!), m.priceIds && await unpack(got.get(m.priceIds.name)!)); current = m; used = files; } else await start(m, async (f) => got.get(f.name)!);
    settle();
    try {
      for (const [name, blob] of got) await store.put(base + name, new Response(blob));
      await store.put(MANIFEST, new Response(JSON.stringify(m)));
      for (const k of await store.keys()) if (k.url !== MANIFEST && ![...files, ...(m.scan ? [m.scan] : []), ...(m.turbo ? [m.turbo] : []), ...(m.turboNew ? [m.turboNew] : []), ...(m.decks ? [m.decks] : []), ...(m.combos ? [m.combos] : []), ...(m.steps ? [m.steps] : [])].some((f) => k.url === base + f.name)) await store.delete(k);
    } catch { /* storage full: works now, loads again next time */ }
  } catch (e) {
    if (!open) post({ status: { state: 'failed', reason: e instanceof Damaged ? 'damaged' : !navigator.onLine || e instanceof TypeError ? 'offline' : 'other' } });
  } finally {
    ready(false);
  }
}

/** A file that is only loaded once it is needed, and kept from then on. */
async function extra(f: CatalogFile) {
  const store = await shelf();
  let blob = await (await store.match(base + f.name))?.blob();
  if (!blob) {
    blob = await download(f, () => undefined);
    await store.put(base + f.name, new Response(blob)).catch(() => undefined);
  }
  return unpack(blob);
}

let guide: { name: string; at: Promise<Guide> } | null = null;
/** Read once and kept: taking it apart takes a moment. */
function guideOf(f: CatalogFile): Promise<Guide> {
  if (guide?.name === f.name) return guide.at;
  const mine = guide = { name: f.name, at: extra(f).then((b) => JSON.parse(new TextDecoder().decode(b)) as Guide) };
  mine.at.catch(() => { if (guide === mine) guide = null; });
  return mine.at;
}

/** Fingerprints and the cards they belong to, in the same order. */
function withExtra(base: Uint32Array) {
  const hashes = new Uint32Array(base.length + extraLooks.length);
  hashes.set(base);
  hashes.set(extraLooks, base.length);
  return { hashes, cards: open!.lookCards() };
}

/** An older catalogue whose file is no longer online, or was made for another way of recognising cards, has to give way. */
async function belonging<T>(get: () => Promise<T | null>): Promise<T | null> {
  const first = await get().catch((e: unknown) => { if (navigator.onLine === false) throw e; return null; });
  if (first) return first;
  force = true;
  await round();
  return get();
}

let loading: Promise<void> | null = null;
/** A language switched on while loading, or any other wish, gets a round of its own. */
function round(): Promise<void> {
  const wish = () => [...active, pace].join();
  return (loading ??= (async () => { let seen, forced; do { seen = wish(); forced = force; await load(); if (forced) force = false; } while (force || seen !== wish()); })().finally(() => { loading = null; }));
}
const api: Record<string, (...a: never[]) => unknown> = {
  load: (langs: string[], speed: Pace, at_once?: boolean) => {
    active = langs;
    pace = speed;
    if (at_once) force = true;
    return round();
  },
  search: (text: string, prefer: string, o?: Browse) => open!.search(text, prefer, o),
  rows: (ids: number[], prints: number[], prefer: string) => open!.rows(ids, prints, prefer),
  card: (o: number) => open!.card(o),
  sets: () => open!.sets(),
  infos: (names: string[] | null, prefer: string) => open!.infos(names, prefer),
  ideas: (busy: string[], prefer: string) => open!.ideas(busy, prefer),
  offers: (list: { name: string; set?: string; cn?: string }[], prefer: string) => open!.offers(list, prefer),
  lines: (prefer: string) => open!.lines(prefer),
  setSizes: () => open!.setSizes(),
  versions: (set: string, cn: string, prefer: string) => open!.versions(set, cn, prefer),
  look: (id: number, prefer: string) => open!.look(id, prefer),
  /** The scanner's file belongs to one catalogue, so both are handed out together. */
  scanIndex: () => belonging(async () => { const f = current?.scan; return f?.recipe === RECIPE ? withExtra(unpackScan(await extra(f)).hashes) : null; }),
  turboIndex: () => belonging(async () => {
    const f = current?.turbo, late = current?.turboNew;
    if (f?.recipe !== TILE_RECIPE) return null;
    const old = await extra(f), fresh = late ? await extra(late) : new Uint8Array(0), cards = open!.lookNames(), tiles = new Uint8Array(cards.length * TILE_BYTES);
    // Whoever waits with new cards has fewer looks than the newest file. What is added always stands at the end.
    tiles.set(old.subarray(0, tiles.length));
    tiles.set(fresh.subarray(0, Math.max(0, tiles.length - old.length)), Math.min(old.length, tiles.length));
    return { tiles, cards };
  }),
  precons: async () => (current?.decks ? JSON.parse(new TextDecoder().decode(await extra(current.decks))) as Precon[] : null),
  combos: async () => (current?.combos ? JSON.parse(new TextDecoder().decode(await extra(current.combos))) as Book : null),
  how: async (id: string): Promise<How | null> => { const x = current?.steps && (await guideOf(current.steps))[id]; return x ? { steps: x[0], before: x[1], mana: x[2], zones: x[3] } : null; },
  setOwned: (tiles: OwnedTile[]) => { owned = tiles; open?.setOwned(tiles); },
  searchOwned: (text: string, place: string | null, order: Order<Sort>, prefer: string, group: boolean) => open!.searchOwned(text, place, order, prefer, group),
  searchDeck: (text: string, place: string, away: string[]) => open!.searchDeck(text, place, away),
  ownedRows: (ids: string[]) => open!.ownedRows(ids),
  facts: (names: string[], prefer: string) => open!.facts(names, prefer),
  printInfo: (prints: [string, string][]) => open!.printInfo(prints),
  resolve: (rows: Lookup[]) => open!.resolve(rows),
  forget: () => caches.delete(STORE),
};

self.onmessage = async ({ data: { id, fn, args } }: MessageEvent<Call>) => {
  try {
    post({ id, ok: true, value: await api[fn]!(...(args as never[])) });
  } catch (e) {
    post({ id, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
