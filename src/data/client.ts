import { create } from 'zustand';
import type { Book, How } from '../domain/combos.ts';
import type { Facts } from '../domain/decks.ts';
import type { Lookup, Resolved } from '../domain/import.ts';
import type { Order, Sort } from '../domain/order.ts';
import type { Idea, Info } from '../domain/doctor.ts';
import type { Precon } from '../domain/precons.ts';
import type { Browse, Card, DeckFound, Found, Line, OwnedFound, OwnedRow, OwnedTile, PrintInfo, Row } from './catalog.ts';
import type { Call, Reply, Status } from './worker.ts';
import { usePrefs } from '../store.ts';

export const useCatalog = create<Status>(() => ({ state: 'opening' }));

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const waiting = new Map<number, { ok: (v: never) => void; no: (e: Error) => void }>();
let next = 0;

worker.onmessage = ({ data }: MessageEvent<Reply>) => {
  if ('status' in data) return useCatalog.setState(data.status, true);
  const w = waiting.get(data.id);
  waiting.delete(data.id);
  if (data.ok) w?.ok(data.value as never);
  else w?.no(new Error(data.error));
};
worker.onerror = () => useCatalog.setState({ state: 'failed', reason: 'other' }, true);

function call<T>(fn: string, ...args: unknown[]): Promise<T> {
  return new Promise((ok, no) => {
    const id = ++next;
    waiting.set(id, { ok, no });
    worker.postMessage({ id, fn, args } satisfies Call);
  });
}

/** `now` takes the newest catalogue, even if the chosen pace would wait. */
export const loadCatalog = (now = false) => { const { langs, pace } = usePrefs.getState(); return call<void>('load', langs, pace, now); };
/** Waits for the catalogue; if fetching it has failed, tries once more. */
export function catalogReady(): Promise<void> {
  if (useCatalog.getState().state === 'failed') { useCatalog.setState({ state: 'opening' }, true); void loadCatalog(); }
  return new Promise((ok, no) => {
    const look = (s: Status) => { if (s.state !== 'ready' && s.state !== 'failed') return false; if (s.state === 'ready') ok(); else no(new Error(s.reason)); return true; };
    if (look(useCatalog.getState())) return;
    const stop = useCatalog.subscribe((s) => { if (look(s)) stop(); });
  });
}
export const search = (text: string, prefer: string, o?: Browse) => call<Found>('search', text, prefer, o);
export const rows = (ids: number[], prints: number[], prefer: string) => call<Row[]>('rows', ids, prints, prefer);
export const card = (o: number) => call<Card | null>('card', o);
export const setOwned = (tiles: OwnedTile[]) => call<void>('setOwned', tiles);
export const searchOwned = (text: string, place: string | null, order: Order<Sort>, prefer: string, group: boolean) => call<OwnedFound>('searchOwned', text, place, order, prefer, group);
export const searchDeck = (text: string, place: string, away: string[]) => call<DeckFound>('searchDeck', text, place, away);
export const ownedRows = (ids: string[]) => call<(OwnedRow | null)[]>('ownedRows', ids);
export const facts = (names: string[], prefer: string) => call<Facts[]>('facts', names, prefer);
export const printInfo = (prints: [string, string][]) => call<(PrintInfo | null)[]>('printInfo', prints);
export const resolve = (rows: Lookup[]) => call<Resolved[]>('resolve', rows);
/** The same in parts, so that long lists show how far they are and can be stopped. Null once `go` says no. */
export async function resolveAll(rows: Lookup[], go: (done: number) => boolean): Promise<Resolved[] | null> {
  const out: Resolved[] = [];
  // Names that are only similar take a hundred times longer, so the parts follow the clock.
  for (let size = 50; out.length < rows.length;) {
    if (!go(out.length)) return null;
    const at = performance.now();
    out.push(...await resolve(rows.slice(out.length, out.length + size)));
    size = Math.min(1000, Math.max(5, Math.round((size * 300) / Math.max(20, performance.now() - at))));
  }
  return go(out.length) ? out : null;
}
export type Look = NonNullable<ReturnType<import('./catalog.ts').Catalog['look']>>;
export const look = (id: number, prefer: string) => call<Look | null>('look', id, prefer);
export type Versions = NonNullable<ReturnType<import('./catalog.ts').Catalog['versions']>>;
export const versions = (set: string, cn: string, prefer: string) => call<Versions | null>('versions', set, cn, prefer);
export const scanIndex = () => call<{ hashes: Uint32Array; cards: Int32Array } | null>('scanIndex');
/** For scanning many cards at once: tiles and a number per card name, in the order of the looks. Null if the published catalogue has none yet. */
export const turboIndex = () => call<{ tiles: Uint8Array; cards: Int32Array } | null>('turboIndex');
/** Decks as they are sold; null if the published catalogue has none yet. */
export const precons = () => call<Precon[] | null>('precons');
let book: { version: string; at: Promise<Book | null> } | null = null;
/** All combos worth knowing; null if the published catalogue has none yet. Asked for once per catalogue. */
export function combos(version: string): Promise<Book | null> {
  if (book?.version === version) return book.at;
  const mine = book = { version, at: call<Book | null>('combos') };
  mine.at.catch(() => { if (book === mine) book = null; });
  return mine.at;
}
/** How a combo works; null if the published catalogue does not say. */
export const how = (id: string) => call<How | null>('how', id);
export const forgetCatalog = () => call<boolean>('forget');
export const infos = (names: string[] | null, prefer: string) => call<Info[]>('infos', names, prefer);
/** Commanders of the collection, best supported first. */
export const ideas = (busy: string[], prefer: string) => call<Idea[]>('ideas', busy, prefer);
export type Offer = Row & { owned: number };
export const offers = (list: { name: string; set?: string; cn?: string }[], prefer: string) => call<Offer[]>('offers', list, prefer);
export const lines = (prefer: string) => call<Line[]>('lines', prefer);
export const setSizes = () => call<{ code: string; name: string; released: string; n: number; tokens: number }[]>('setSizes');
export const sets = () => call<{ code: string; name: string; released: string }[]>('sets');

/** Pictures come straight from Scryfall's file server, which has no request limit. */
export const imageUrl = (sid: string, size: 'thumb' | 'grid' | 'display' = 'grid', back = false) =>
  `https://cards.scryfall.io/${size}/${back ? 'back' : 'front'}/${sid[0]}/${sid[1]}/${sid}.webp`;
