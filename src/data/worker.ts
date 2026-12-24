/// <reference lib="webworker" />
import init from '@sqlite.org/sqlite-wasm';
import type { Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { RECIPE } from '../../scanner/hash.ts';
import type { Lookup } from '../domain/import.ts';
import { Catalog } from './catalog.ts';
import type { Browse, OwnedTile, Sort } from './catalog.ts';
import { SCHEMA, unpackScan } from './schema.ts';
import type { CatalogFile, Manifest } from './schema.ts';

export type Status =
  | { state: 'opening' }
  | { state: 'loading'; done: number; total: number }
  | { state: 'ready'; version: string; source: string; prices: string; langs: string[]; checking: boolean }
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
/** Changes whenever answers may change. */
const versionOf = (m: Manifest) => [m.core, ...m.langs, m.prices].map((f) => f.name).join();

class Damaged extends Error {}

async function unpack(gz: Blob) {
  return new Uint8Array(await new Response(gz.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

async function start(m: Manifest, read: (f: CatalogFile) => Promise<Blob>) {
  const s = await (sqlite ??= init());
  const next = new Catalog(s, await unpack(await read(m.core)));
  for (const f of m.langs) next.addLanguage(f.lang!, await unpack(await read(f)));
  next.setPrices(await unpack(await read(m.prices)));
  next.setOwned(owned);
  open?.close();
  open = next;
  current = m;
}

const ready = (checking: boolean) => {
  if (current) post({ status: { state: 'ready', version: versionOf(current), source: current.source, prices: current.prices.asOf, langs: open!.langs, checking } });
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

async function load() {
  const store = await caches.open(STORE);
  if (!open) {
    post({ status: { state: 'opening' } });
    try {
      const m = (await (await store.match(MANIFEST))?.json()) as Manifest | undefined;
      if (m?.schema === SCHEMA) {
        await start(m, async (f) => { const r = await store.match(base + f.name); if (!r) throw new Error('gone'); return r.blob(); });
      }
    } catch { /* a broken copy is simply fetched again */ }
  }
  ready(true);
  try {
    const r = await fetch(`${base}manifest.json`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const m = (await r.json()) as Manifest;
    if (m.schema !== SCHEMA) { if (!open) post({ status: { state: 'failed', reason: 'outdated' } }); return; }
    if (current && versionOf(m) === versionOf(current)) return;
    const files = [m.core, ...m.langs, m.prices];
    const total = files.reduce((n, f) => n + f.size, 0);
    let done = 0;
    const got = new Map<string, Blob>();
    for (const f of files) {
      const kept = await store.match(base + f.name);
      if (kept) { done += f.size; got.set(f.name, await kept.blob()); continue; }
      got.set(f.name, await download(f, (n) => { done += n; if (!open) post({ status: { state: 'loading', done, total } }); }));
    }
    // The old catalogue stays in use until the new one is complete and has opened.
    const cards = (x: Manifest) => [x.core, ...x.langs].map((f) => f.name).join();
    if (open && current && cards(m) === cards(current)) { open.setPrices(await unpack(got.get(m.prices.name)!)); current = m; } else await start(m, async (f) => got.get(f.name)!);
    try {
      for (const [name, blob] of got) await store.put(base + name, new Response(blob));
      await store.put(MANIFEST, new Response(JSON.stringify(m)));
      for (const k of await store.keys()) if (k.url !== MANIFEST && ![...files, ...(m.scan ? [m.scan] : [])].some((f) => k.url === base + f.name)) await store.delete(k);
    } catch { /* storage full: works now, loads again next time */ }
  } catch (e) {
    if (!open) post({ status: { state: 'failed', reason: e instanceof Damaged ? 'damaged' : !navigator.onLine || e instanceof TypeError ? 'offline' : 'other' } });
  } finally {
    ready(false);
  }
}

let loading: Promise<void> | null = null;
const api: Record<string, (...a: never[]) => unknown> = {
  load: () => (loading ??= load().finally(() => { loading = null; })),
  search: (text: string, prefer: string, o?: Browse) => open!.search(text, prefer, o),
  rows: (ids: number[], prints: number[], prefer: string) => open!.rows(ids, prints, prefer),
  card: (o: number) => open!.card(o),
  sets: () => open!.sets(),
  infos: (names: string[] | null, prefer: string) => open!.infos(names, prefer),
  offers: (list: { name: string; set?: string; cn?: string }[], prefer: string) => open!.offers(list, prefer),
  lines: (prefer: string) => open!.lines(prefer),
  setSizes: () => open!.setSizes(),
  versions: (set: string, cn: string, prefer: string) => open!.versions(set, cn, prefer),
  look: (id: number, prefer: string) => open!.look(id, prefer),
  /** The scanner's file belongs to one catalogue, so both are handed out together. */
  scanIndex: async () => {
    const f = current?.scan;
    if (f?.recipe !== RECIPE) return null;
    const store = await caches.open(STORE);
    let blob = await (await store.match(base + f.name))?.blob();
    if (!blob) {
      blob = await download(f, () => undefined);
      await store.put(base + f.name, new Response(blob)).catch(() => undefined);
    }
    return { hashes: unpackScan(await unpack(blob)).hashes, cards: open!.lookCards() };
  },
  setOwned: (tiles: OwnedTile[]) => { owned = tiles; open?.setOwned(tiles); },
  searchOwned: (text: string, place: string | null, sort: Sort, prefer: string, group: boolean) => open!.searchOwned(text, place, sort, prefer, group),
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
