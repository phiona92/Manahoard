import Dexie, { liveQuery } from 'dexie';
import type { Table } from 'dexie';
import { create } from 'zustand';
import { usePrefs } from '../store.ts';
import { Clock, hash } from '../domain/clock.ts';
import { allocate } from '../domain/decks.ts';
import type { Allocation, Slot, SlotDraft } from '../domain/decks.ts';
import { deckCode, deckColor } from '../domain/import.ts';
import type { Plan } from '../domain/import.ts';
import type { ScanItem } from '../domain/scans.ts';
import { UNSORTED, change, history, inverse, stockOf, tilesOf } from '../domain/stock.ts';
import type { Batch, BatchKind, Draft, Location, LocationKind, Move, Stack, StackKey, Tile } from '../domain/stock.ts';

export interface Snapshot { app: 'manahoard'; v: 1; at: string; moves: Move[]; batches: Batch[]; locations: Location[]; /** Missing in files from before there were decklists. */ slots?: Slot[] }
export interface Backup { id?: number; day: string; at: number; cards: number; data: Snapshot }

/** One photo of the scanner test, with what was recognised and what it really was. */
export interface Shot { id?: number; at: number; info: Record<string, unknown>; card: ArrayBuffer; line: ArrayBuffer; frame: ArrayBuffer }

/** The user's own data. Nothing in here can be downloaded again. */
class Store extends Dexie {
  moves!: Table<Move, string>;
  batches!: Table<Batch, string>;
  locations!: Table<Location, string>;
  backups!: Table<Backup, number>;
  meta!: Table<{ key: string; value: string }, string>;
  shots!: Table<Shot, number>;
  slots!: Table<Slot, string>;
  scans!: Table<ScanItem, number>;
  constructor() {
    super('manahoard');
    this.version(1).stores({ moves: 'id, batch', batches: 'id', locations: 'id', backups: '++id, day', meta: 'key' });
    this.version(2).stores({ shots: '++id' });
    this.version(3).stores({ slots: 'id, deck', scans: '++id' });
  }
}
export const db = new Store();

export interface Collection {
  ready: boolean; failed: boolean;
  stock: Map<StackKey, Stack>; tiles: Tile[]; places: Map<string, Location>;
  undo: Batch | null; redo: Batch | null;
  slots: Slot[]; decks: Allocation;
}
const nothing = (): Omit<Collection, 'ready' | 'failed'> => ({ stock: new Map(), tiles: [], places: new Map([[UNSORTED.id, UNSORTED]]), undo: null, redo: null, slots: [], decks: { decks: new Map(), planned: new Map(), short: new Set() } });
export const useCollection = create<Collection>(() => ({ ready: false, failed: false, ...nothing() }));

export function derive(moves: Move[], batches: Batch[], locations: Location[], all: Slot[]): Omit<Collection, 'ready' | 'failed'> {
  const places = new Map([[UNSORTED.id, UNSORTED], ...locations.filter((l) => !l.deleted).map((l) => [l.id, l] as const)]);
  const stock = stockOf(moves);
  const slots = all.filter((s) => !s.deleted && s.qty > 0);
  return { stock, tiles: tilesOf(stock, places), places, slots, decks: allocate(slots, stock.values(), places, { basics: usePrefs.getState().basics }), ...history(batches) };
}

let clock = new Clock('0000');
let opened: Promise<void> | null = null;

/** Loads everything and follows every change, also those made in other tabs. */
export function openCollection(): Promise<void> {
  return (opened ??= (async () => {
    try {
      let device = (await db.meta.get('device'))?.value;
      if (!device) await db.meta.put({ key: 'device', value: device = Math.random().toString(36).slice(2, 8).padEnd(6, '0') });
      clock = new Clock(device);
      await new Promise<void>((ok, no) => liveQuery(() => db.transaction('r', db.moves, db.batches, db.locations, db.slots, () => Promise.all([db.moves.toArray(), db.batches.toArray(), db.locations.toArray(), db.slots.toArray()])))
        .subscribe({
          next: ([moves, batches, locations, slots]) => {
            for (const x of [batches, locations, slots] as { at: string }[][]) for (const b of x) clock.see(b.at);
            useCollection.setState({ ready: true, ...derive(moves, batches, locations, slots) });
            ok();
          },
          error: no,
        }));
      usePrefs.subscribe((p, old) => { if (p.basics !== old.basics) useCollection.setState((c) => ({ decks: allocate(c.slots, c.stock.values(), c.places, { basics: p.basics }) })); });
      void daily();
    } catch {
      useCollection.setState({ failed: true });
    }
  })());
}

const id = () => crypto.randomUUID();

/** The one way to change what is where. Each call is one step for undo. */
export async function commit(kind: BatchKind, label: string, drafts: Draft[], o: { locations?: Omit<Location, 'at'>[]; slots?: SlotDraft[]; undoes?: string; source?: string } = {}): Promise<string | null> {
  // An undo counts even without moves, or it would be offered again and again.
  if (!drafts.length && !o.locations?.length && !o.slots?.length && !o.undoes) return null;
  const at = clock.next();
  let batch: string = id();
  // The same file imported on two devices has to be recognised as one import, so its id comes from its content.
  if (o.source) {
    const base = `import-${hash(o.source)}`;
    batch = `${base}-${await db.batches.where('id').startsWith(base).count()}`;
  }
  await db.transaction('rw', db.moves, db.batches, db.locations, db.slots, async () => {
    const after = (o.slots ?? []).map((x): Slot => ({ ...x, at }));
    const before = await db.slots.bulkGet(after.map((x) => x.id));
    await db.slots.bulkPut(after);
    if (o.locations?.length) await db.locations.bulkPut(o.locations.map((l) => ({ ...l, at })));
    await db.batches.add({ id: batch, at, kind, label, ...(o.undoes ? { undoes: o.undoes } : {}), ...(after.length ? { slots: after.map((x, i) => ({ before: before[i] ?? null, after: x })) } : {}) });
    await db.moves.bulkAdd(drafts.map((d, i) => ({ ...clean(d), id: `${batch}/${i}`, batch, at })));
  });
  keep();
  return batch;
}
const clean = <T extends object>(x: T) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as T;

async function takeBack(b: Batch | null) {
  if (!b) return;
  const slots = (b.slots ?? []).map(({ before, after }): SlotDraft => before ?? { ...after, deleted: true });
  await commit('undo', b.label, inverse(await db.moves.where('batch').equals(b.id).toArray()), { undoes: b.id, slots });
}
export const undo = () => takeBack(useCollection.getState().undo);
export const redo = () => takeBack(useCollection.getState().redo);

export const applyPlan = (p: Plan, label: string, source: string) => commit('import', label, p.moves, { locations: p.locations, slots: p.slots, source });

/* ---------- places ---------- */

export async function saveLocation(l: Partial<Location> & { kind: LocationKind; name: string }): Promise<string> {
  const { places } = useCollection.getState();
  const decks = [...places.values()].filter((x) => x.kind === 'deck' && x.id !== l.id);
  const key = l.id ?? `loc-${id()}`;
  const deck = l.kind === 'deck' ? { code: (l.code?.trim() || deckCode(l.name, decks.map((d) => d.code ?? ''))).toUpperCase().slice(0, 2), color: l.color ?? deckColor(decks) } : {};
  const old = places.get(key);
  const more = l.kind === 'deck' ? { rank: l.rank ?? old?.rank, proxies: l.proxies ?? old?.proxies, loose: l.loose ?? old?.loose } : {};
  await db.locations.put(clean({ id: key, kind: l.kind, name: l.name.trim(), ...deck, ...more, at: clock.next() }));
  keep();
  return key;
}

/** The cards move to "unsorted" or leave the collection together with their folder. */
export async function deleteLocation(l: Location, cards: 'keep' | 'remove') {
  const stacks = [...useCollection.getState().stock.values()].filter((s) => s.loc === l.id);
  const drafts = stacks.flatMap((s): Draft[] => cards === 'keep' && s.qty > 0 ? change(s, s.qty, { loc: UNSORTED.id })
    : s.qty > 0 ? [{ qty: s.qty, from: s.key, to: null, name: s.name }] : [{ qty: -s.qty, from: null, to: s.key, name: s.name }]);
  const slots = useCollection.getState().slots.filter((s) => s.deck === l.id).map((s): SlotDraft => ({ ...s, deleted: true }));
  await commit(cards === 'keep' ? 'move' : 'remove', l.name, drafts, { slots });
  await db.locations.put({ ...l, deleted: true, at: clock.next() });
}

/** Puts the decks into this order; free cards go to the first that wants them. */
export async function rankDecks(ids: string[]) {
  const { places } = useCollection.getState();
  await db.locations.bulkPut(ids.flatMap((id, i) => { const l = places.get(id); return l ? [{ ...l, rank: i, at: clock.next() }] : []; }));
}

/* ---------- backups ---------- */

const KEPT = 10;
export async function snapshot(): Promise<Snapshot> {
  return db.transaction('r', db.moves, db.batches, db.locations, db.slots, async () => ({
    app: 'manahoard', v: 1, at: new Date().toISOString(), moves: await db.moves.toArray(), batches: await db.batches.toArray(), locations: await db.locations.toArray(), slots: await db.slots.toArray(),
  }));
}
export async function backup(day: string) {
  const data = await snapshot();
  if (!data.moves.length && !data.slots?.length) return;
  const cards = [...stockOf(data.moves).values()].reduce((n, s) => n + s.qty, 0);
  await db.transaction('rw', db.backups, async () => {
    await db.backups.add({ day, at: Date.now(), cards, data });
    const old = await db.backups.orderBy('id').reverse().offset(KEPT).primaryKeys();
    await db.backups.bulkDelete(old);
  });
}
/** One backup per day, renewed whenever the app goes to the background after a change. */
let changed = false;
async function daily() {
  const day = new Date().toISOString().slice(0, 10);
  const today = await db.backups.where('day').equals(day).primaryKeys();
  if (today.length && !changed) return;
  changed = false;
  await backup(day);
  await db.backups.bulkDelete(today);
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && changed) void daily().catch(() => undefined); });

export function readSnapshot(text: string): Snapshot {
  const d = JSON.parse(text) as Snapshot;
  if (d?.app !== 'manahoard' || !Array.isArray(d.moves) || !Array.isArray(d.batches) || !Array.isArray(d.locations)) throw new Error('format');
  if (d.v !== 1) throw new Error('version');
  return d;
}

/** Puts a saved state in place of the current one, which is itself saved first. */
export async function restore(d: Snapshot) {
  await backup('before');
  // New times in the old order: what comes back is the latest word, also for devices that saw it deleted.
  const stamps = new Map([...new Set([...d.batches, ...d.locations, ...d.moves, ...(d.slots ?? [])].map((x) => x.at))].sort().map((at) => [at, clock.next()]));
  const fresh = <T extends { at: string }>(x: T[]) => x.map((y) => ({ ...y, at: stamps.get(y.at)! }));
  await db.transaction('rw', db.moves, db.batches, db.locations, db.slots, async () => {
    await Promise.all([db.moves.clear(), db.batches.clear(), db.locations.clear(), db.slots.clear()]);
    await db.slots.bulkAdd(fresh(d.slots ?? []));
    await db.moves.bulkAdd(fresh(d.moves));
    await db.batches.bulkAdd(fresh(d.batches));
    await db.locations.bulkAdd(fresh(d.locations));
  });
}

/* ---------- deleting ---------- */

/** Empties the collection. A backup stays behind, so this can be taken back in the settings. */
export async function deleteCollection() {
  await backup('before');
  await db.transaction('rw', db.moves, db.batches, db.locations, db.slots, db.meta, async () => {
    await Promise.all([db.moves.clear(), db.batches.clear(), db.locations.clear(), db.slots.clear()]);
    // For sync: everything older than this moment counts as gone on every device.
    await db.meta.put({ key: 'resetAt', value: clock.next() });
  });
}

/** Leaves the browser as if the app had never been opened. Other apps on this address keep their data. */
export async function deleteEverything(forgetCatalog: () => Promise<unknown>) {
  await forgetCatalog().catch(() => undefined);
  if ('caches' in globalThis) await Promise.all((await caches.keys()).filter((k) => k.startsWith('manahoard')).map((k) => caches.delete(k)));
  const here = new URL('.', location.href).href;
  if ('serviceWorker' in navigator) await Promise.all((await navigator.serviceWorker.getRegistrations()).filter((r) => r.scope === here).map((r) => r.unregister()));
  Object.keys(localStorage).filter((k) => k.startsWith('manahoard.')).forEach((k) => localStorage.removeItem(k));
  await db.delete();
}

/** Asks the browser once not to clear the data when space runs low. */
let asked = false;
function keep() {
  changed = true;
  if (asked) return;
  asked = true;
  void navigator.storage?.persist?.().catch(() => undefined);
}
