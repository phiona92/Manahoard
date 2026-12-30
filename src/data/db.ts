import Dexie, { liveQuery } from 'dexie';
import type { Table } from 'dexie';
import { create } from 'zustand';
import { toast, usePrefs } from '../store.ts';
import { t } from '../i18n.ts';
import { Clock, hash } from '../domain/clock.ts';
import { allocate, keepWords } from '../domain/decks.ts';
import type { Allocation, Slot, SlotDraft } from '../domain/decks.ts';
import { PARTS, meet, merge, newest, print, same } from '../domain/sync.ts';
import type { State } from '../domain/sync.ts';
import { deckCode, deckColor } from '../domain/import.ts';
import type { Plan } from '../domain/import.ts';
import type { ScanItem } from '../domain/scans.ts';
import type { Day } from '../domain/history.ts';
import { UNSORTED, change, history, inverse, plainName, stockOf, tilesOf } from '../domain/stock.ts';
import { SAVE } from '../domain/saves.ts';
import { isPlanOf } from '../domain/upgrade.ts';
import type { Batch, BatchKind, Draft, Location, LocationKind, Move, Stack, StackKey, Tile } from '../domain/stock.ts';

export interface Snapshot { app: 'manahoard'; v: 1; at: string; moves: Move[]; batches: Batch[]; locations: Location[]; /** Missing in files from before there were decklists. */ slots?: Slot[]; resetAt?: string }
export interface Backup { id?: number; day: string; at: number; cards: number; data: Snapshot }

/** One photo of the scanner test, with what was recognised and what it really was. */
export interface Shot { id?: number; at: number; info: Record<string, unknown>; card: ArrayBuffer; line: ArrayBuffer; frame: ArrayBuffer }

/** The user's own data. Nothing in here can be downloaded again. */
class Store extends Dexie {
  moves!: Table<Move, string>;
  batches!: Table<Batch, string>;
  locations!: Table<Location, string>;
  backups!: Table<Backup, number>;
  meta!: Table<{ key: string; value: string; /** The folder used for sync. */ handle?: FileSystemDirectoryHandle }, string>;
  shots!: Table<Shot, number>;
  slots!: Table<Slot, string>;
  scans!: Table<ScanItem, number>;
  /** Stays on this device. */ history!: Table<Day, string>;
  constructor() {
    super('manahoard');
    this.version(1).stores({ moves: 'id, batch', batches: 'id', locations: 'id', backups: '++id, day', meta: 'key' });
    this.version(2).stores({ shots: '++id' });
    this.version(3).stores({ slots: 'id, deck', scans: '++id' });
    this.version(4).stores({ history: 'day' });
  }
}
export const db = new Store();

export interface Collection {
  ready: boolean; failed: boolean;
  stock: Map<StackKey, Stack>; tiles: Tile[]; places: Map<string, Location>;
  undo: Batch | null; redo: Batch | null; steps: Batch[];
  slots: Slot[]; decks: Allocation;
  /** Time of the latest change, here or on another device. */ newest: string;
  /** Mark of the whole content, see `print`. */ print: string;
  /** Another device emptied or replaced the collection just now. */ replaced?: boolean;
}
const nothing = (): Omit<Collection, 'ready' | 'failed'> => ({ stock: new Map(), tiles: [], places: new Map([[UNSORTED.id, UNSORTED]]), undo: null, redo: null, steps: [], slots: [], decks: { decks: new Map(), planned: new Map(), short: new Set() }, newest: '', print: '' });
export const useCollection = create<Collection>(() => ({ ready: false, failed: false, ...nothing() }));

export function derive({ moves, batches, locations, slots: all, resetAt }: State, device: string): Omit<Collection, 'ready' | 'failed'> {
  const stock = stockOf(moves, batches);
  // One device deleted the folder while another put cards into it: it stays until it is empty.
  const used = new Set([...stock.values()].map((s) => s.loc));
  const places = new Map([[UNSORTED.id, UNSORTED], ...locations.filter((l) => !l.deleted || used.has(l.id)).map((l) => [l.id, l] as const)]);
  const slots = all.filter((s) => !s.deleted && s.qty > 0).map((s) => { const name = plainName(s.name); return name === s.name ? s : { ...s, name }; });
  return { stock, tiles: tilesOf(stock, places), places, slots, decks: allocate(slots, stock.values(), places, { basics: usePrefs.getState().basics }), newest: newest({ moves, batches, locations, slots: all, resetAt }), print: print({ moves, batches, locations, slots: all, resetAt }),
    // Undo takes back what was done on this device, not what someone else just did on another.
    ...((h) => ({ ...h, steps: h.steps.slice(0, 40) }))(history(batches.filter((b) => b.at.endsWith(`-${device}`)))) };
}

let clock = new Clock('0000'), me = '0000';
let opened: Promise<void> | null = null;

/** Loads everything and follows every change, also those made in other tabs. */
export function openCollection(): Promise<void> {
  return (opened ??= (async () => {
    try {
      let device = (await db.meta.get('device'))?.value;
      if (!device) await db.meta.put({ key: 'device', value: device = Math.random().toString(36).slice(2, 8).padEnd(6, '0') });
      clock = new Clock(device);
      me = device;
      await new Promise<void>((ok, no) => liveQuery(current)
        .subscribe({
          next: (s) => {
            const c = derive(s, me!);
            clock.see(c.newest);
            ahead = ahead.filter((x) => x.at > c.newest);
            useCollection.setState({ ready: true, ...c });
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

const TABLES = [db.moves, db.batches, db.locations, db.slots, db.meta];
const current = (): Promise<State> => db.transaction('r', TABLES, async () => {
  const [moves, batches, locations, slots, reset] = await Promise.all([db.moves.toArray(), db.batches.toArray(), db.locations.toArray(), db.slots.toArray(), db.meta.get('resetAt')]);
  return { moves, batches, locations, slots, ...(reset ? { resetAt: reset.value } : {}) };
});

const id = () => crypto.randomUUID();

/** Moves written down, but not yet part of what is on screen. */
let ahead: { at: string; moves: Draft[] }[] = [];
/** Two quick taps on "move" both mean the same copy. Only what is still there can go. */
function possible(drafts: Draft[]): Draft[] {
  const { stock, ready } = useCollection.getState();
  if (!ready) return drafts;
  const left = new Map<StackKey, number>(), has = (k: StackKey) => left.get(k) ?? stock.get(k)?.qty ?? 0;
  const go = (d: Draft, qty: number) => { if (d.from) left.set(d.from, has(d.from) - qty); if (d.to) left.set(d.to, has(d.to) + qty); };
  for (const x of ahead) for (const d of x.moves) go(d, d.qty);
  return drafts.flatMap((d) => {
    // No copies, only what was paid for them.
    if (!d.qty && d.price !== undefined) return [d];
    const qty = d.from ? Math.min(d.qty, Math.max(0, has(d.from))) : d.qty;
    if (qty <= 0) return [];
    go(d, qty);
    return [qty === d.qty ? d : { ...d, qty }];
  });
}

/** Until everything written down here has arrived on screen. */
const shown = () => new Promise<void>((ok) => {
  if (!useCollection.getState().ready || !ahead.length) return ok();
  const end = () => { stop(); clearTimeout(late); ok(); }, stop = useCollection.subscribe(() => { if (!ahead.length) end(); }), late = setTimeout(end, 2000);
});
/**
 * For steps that count from what is there now, such as "one more on the list". Tapped twice, the second one waits
 * until the first is on screen, so it counts from there and not from the same number again.
 */
let turn: Promise<unknown> = Promise.resolve();
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = turn.then(shown).then(work);
  turn = mine.catch(() => undefined);
  return mine;
}
/** Whether an entry says the same as before, apart from the time. What never was there and is not to be there counts as well. */
const alike = (a: object | null | undefined, b: { qty?: number; deleted?: boolean }) => {
  if (!a) return !!b.deleted || b.qty === 0;
  const plain = (x: object) => JSON.stringify(Object.entries(x).filter(([k, v]) => k !== 'at' && v !== undefined).sort(([x], [y]) => (x < y ? -1 : 1)));
  return plain(a) === plain(b);
};

/** The one way to change what is where. Each call is one step for undo; returns its id, or null if there was nothing to change. */
export async function commit(kind: BatchKind, label: string, wanted: Draft[], o: { locations?: Omit<Location, 'at'>[]; slots?: SlotDraft[]; undoes?: string; source?: string; /** Scanned entries this uses up. They go in the same breath, so nothing is ever counted twice. */ scans?: number[] } = {}): Promise<string | null> {
  const drafts = kind === 'undo' ? wanted : possible(wanted);
  // An undo counts even without moves, or it would be offered again and again.
  const empty = !drafts.length && !o.undoes;
  if (empty && !o.locations?.length && !o.slots?.length) {
    // Cards that lie where they belong already have been dealt with, too.
    if (o.scans?.length) await db.scans.bulkDelete(o.scans);
    return null;
  }
  const at = clock.next();
  let batch: string = id();
  const mine = { at, moves: drafts };
  ahead.push(mine);
  // The same file imported on two devices has to be recognised as one import, so its id comes from its content.
  if (o.source) {
    const base = `import-${hash(o.source)}`;
    batch = `${base}-${await db.batches.where('id').startsWith(base).count()}`;
  }
  const { slots: listed } = useCollection.getState();
  const done = await db.transaction('rw', db.moves, db.batches, db.locations, db.slots, db.scans, async () => {
    const wants = (o.slots ?? []).flatMap((x): Slot[] => {
      // An entry from before its card was renamed, see `plainName`, gives way to the new one.
      const old = listed.find((y) => y.id !== x.id && y.deck === x.deck && y.board === x.board && y.name === x.name);
      return [...(old ? [{ ...old, at, deleted: true }] : []), { ...x, at }];
    });
    const had = await db.slots.bulkGet(wants.map((x) => x.id));
    if (kind !== 'undo') wants.forEach((x, i) => { wants[i] = { ...keepWords(x, had[i], listed.find((y) => y.id !== x.id && y.deck === x.deck && y.board === x.board && y.name === x.name)), at }; });
    const after = wants.filter((x, i) => !alike(had[i], x)), before = had.filter((x, i) => !alike(x, wants[i]!));
    const spots = (o.locations ?? []).map((l): Location => clean({ ...l, at })), stood = await db.locations.bulkGet(spots.map((l) => l.id)), places = spots.filter((x, i) => !alike(stood[i], x)), were = stood.filter((x, i) => !alike(x, spots[i]!));
    const nothing = empty && !after.length && !places.length;
    if (o.scans?.length) {
      if (nothing) await db.scans.bulkDelete(o.scans);
      else {
        // Taking this step back brings the pile back as well, so it is only set aside for a day, without its photos.
        await db.scans.filter((x) => !!x.used && x.at < Date.now() - 864e5).delete();
        await db.scans.where('id').anyOf(o.scans).modify((x) => { x.used = true; x.step = batch; delete x.line; });
      }
    }
    if (nothing) return false;
    await db.slots.bulkPut(after);
    await db.locations.bulkPut(places);
    await db.batches.add({ id: batch, at, kind, label, ...(o.undoes ? { undoes: o.undoes } : {}), ...(after.length ? { slots: after.map((x, i) => ({ before: before[i] ?? null, after: x })) } : {}), ...(places.length ? { places: places.map((x, i) => ({ before: were[i] ?? null, after: x })) } : {}) });
    await db.moves.bulkAdd(drafts.map((d, i) => ({ ...clean(d), id: `${batch}/${i}`, batch, at })));
    return true;
  }).catch((e: unknown) => {
    ahead = ahead.filter((x) => x !== mine);
    // Nobody may believe that something was saved when the device had no room for it.
    toast(t('notSaved'));
    throw e;
  });
  if (!done) { ahead = ahead.filter((x) => x !== mine); return null; }
  keep();
  return batch;
}
const clean = <T extends object>(x: T) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as T;

/**
 * What was done last is asked of the database, in the same breath as it is taken back. The screen may lag behind by a
 * moment, and another tab may be faster; nothing is ever taken back twice.
 */
const takeBack = (way: 'undo' | 'redo'): Promise<Batch | null> => db.transaction('rw', db.moves, db.batches, db.locations, db.slots, db.scans, async () => {
  const all = await db.batches.toArray(), b = history(all.filter((x) => x.at.endsWith(`-${me}`)))[way];
  if (!b) return null;
  let first: Batch | undefined = b;
  for (let i = 0; first?.undoes && i < all.length; i++) { const of: string = first.undoes; first = all.find((x) => x.id === of); }
  await db.scans.filter((x) => !!x.step && x.step === first?.id).modify({ used: way === 'redo' });
  clock.see(b.at);
  const slots = (b.slots ?? []).map(({ before, after }): SlotDraft => before ?? { ...after, deleted: true });
  const locations = (b.places ?? []).map(({ before, after }) => before ?? { ...after, deleted: true });
  await commit('undo', b.label, inverse(await db.moves.where('batch').equals(b.id).toArray()), { undoes: b.id, slots, locations });
  return b;
});
/** Both return the step they were about, or null if there was none. */
export const undo = () => takeBack('undo');
export const redo = () => takeBack('redo');

export const applyPlan = (p: Plan, label: string, source: string) => commit('import', label, p.moves, { locations: p.locations, slots: p.slots, source });

/* ---------- places ---------- */

/** A folder or deck as it is to be saved, with everything that was not given filled in. Goes into `commit` with whatever belongs to the same step. */
export function locationOf(l: Partial<Location> & { kind: LocationKind; name: string }): Omit<Location, 'at'> {
  const { places } = useCollection.getState();
  const decks = [...places.values()].filter((x) => x.kind === 'deck' && x.id !== l.id);
  const key = l.id ?? `loc-${id()}`;
  const deck = l.kind === 'deck' ? { code: (l.code?.trim() || deckCode(l.name, decks.map((d) => d.code ?? ''))).toUpperCase().slice(0, 2), color: l.color ?? deckColor(decks) } : {};
  const old = places.get(key);
  const more = l.kind === 'deck' ? { rank: l.rank ?? old?.rank, proxies: l.proxies ?? old?.proxies, loose: l.loose ?? old?.loose, format: l.format ?? old?.format, bracket: l.bracket ?? old?.bracket } : {}, note = l.note ?? old?.note;
  return clean({ id: key, kind: l.kind, name: l.name.trim(), ...deck, ...more, ...(note?.trim() ? { note: note.trim() } : {}) });
}
export async function saveLocation(l: Partial<Location> & { kind: LocationKind; name: string }): Promise<string> {
  const x = locationOf(l);
  await commit('edit', x.name, [], { locations: [x] });
  return x.id;
}

/** The cards move to "unsorted" or leave the collection together with their folder. */
export async function deleteLocation(l: Location, cards: 'keep' | 'remove'): Promise<string | null> {
  const stacks = [...useCollection.getState().stock.values()].filter((s) => s.loc === l.id);
  const drafts = stacks.flatMap((s): Draft[] => cards === 'keep' && s.qty > 0 ? change(s, s.qty, { loc: UNSORTED.id })
    : s.qty > 0 ? [{ qty: s.qty, from: s.key, to: null, name: s.name }] : [{ qty: -s.qty, from: null, to: s.key, name: s.name }]);
  const slots = useCollection.getState().slots.filter((s) => s.deck === l.id || isPlanOf(s, l.id) || s.deck === SAVE + l.id).map((s): SlotDraft => ({ ...s, deleted: true }));
  return commit(cards === 'keep' ? 'move' : 'remove', l.name, drafts, { slots, locations: [{ ...l, deleted: true }] });
}

/** Puts the decks into this order; free cards go to the first that wants them. */
export async function rankDecks(ids: string[], label: string) {
  const { places } = useCollection.getState();
  await commit('edit', label, [], { locations: ids.flatMap((id, i) => { const l = places.get(id); return l ? [{ ...l, rank: i }] : []; }) });
}

/* ---------- backups ---------- */

/** Saves before something big are counted apart, so that many of them cannot push out the daily ones. */
const KEPT = 10, BEFORE = 5;
export async function snapshot(): Promise<Snapshot> {
  return { app: 'manahoard', v: 1, at: new Date().toISOString(), ...await current() };
}
export async function backup(day: string) {
  const data = await snapshot();
  if (!data.moves.length && !data.slots?.length) return;
  const cards = [...stockOf(data.moves).values()].reduce((n, s) => n + s.qty, 0);
  await db.transaction('rw', db.backups, async () => {
    await db.backups.add({ day, at: Date.now(), cards, data });
    const all = (await db.backups.orderBy('id').reverse().keys()) as number[], before = new Set(await db.backups.where('day').equals('before').primaryKeys());
    await db.backups.bulkDelete([...all.filter((id) => before.has(id)).slice(BEFORE), ...all.filter((id) => !before.has(id)).slice(KEPT)]);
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
  if (d?.app !== 'manahoard') throw new Error('format');
  if (typeof d.v === 'number' && d.v > 1) throw new Error('version');
  // Every entry is looked at before anything here makes way for it.
  const str = (x: unknown) => typeof x === 'string', num = (x: unknown) => typeof x === 'number' && Number.isFinite(x), loc = (x: unknown) => x === null || str(x);
  const list = <T extends { id: string; at: string }>(l: T[] | undefined, good: (x: T) => boolean) => Array.isArray(l) && l.every((x) => !!x && str(x.id) && str(x.at) && good(x)) && new Set(l.map((x) => x.id)).size === l.length;
  if (d.v !== 1 || !list(d.moves, (m) => str(m.batch) && num(m.qty) && loc(m.from) && loc(m.to)) || !list(d.batches, (b) => str(b.kind)) || !list(d.locations, (l) => str(l.name) && str(l.kind))
    || (d.slots !== undefined && !list(d.slots, (s) => str(s.deck) && str(s.name) && str(s.board) && num(s.qty)))) throw new Error('format');
  return d;
}

/** Puts a saved state in place of the current one, which is itself saved first. */
export async function restore(d: Snapshot) {
  await backup('before');
  // New times in the old order, after a reset: other devices drop what they have and take this instead.
  const resetAt = clock.next();
  const stamps = new Map([...new Set([...d.batches, ...d.locations, ...d.moves, ...(d.slots ?? [])].map((x) => x.at))].sort().map((at) => [at, clock.next()]));
  const fresh = <T extends { at: string }>(x: T[]) => x.map((y) => ({ ...y, at: stamps.get(y.at)! }));
  await put({ moves: fresh(d.moves), batches: fresh(d.batches), locations: fresh(d.locations), slots: fresh(d.slots ?? []), resetAt });
}
const put = (s: State) => db.transaction('rw', TABLES, async () => {
  await Promise.all([db.moves.clear(), db.batches.clear(), db.locations.clear(), db.slots.clear(), db.meta.delete('resetAt')]);
  await Promise.all([db.moves.bulkAdd(s.moves), db.batches.bulkAdd(s.batches), db.locations.bulkAdd(s.locations), db.slots.bulkAdd(s.slots), s.resetAt && db.meta.put({ key: 'resetAt', value: s.resetAt })]);
});

/* ---------- other devices ---------- */

/**
 * Two collections that have never met, as they would be together. Emptying a collection was only ever meant for the
 * devices that shared it then, so it takes nothing from the other side.
 */
export const united = (here: State, there: State): State => { clock.see(newest(there)); return meet(here, there, () => clock.next()); };

/** Adds what another device knows. Returns whether that changed anything here. `first` if they have never met before. */
export async function absorb(there: State, first = false): Promise<boolean> {
  const together = (here: State) => (first ? united(here, there) : merge(here, there));
  const now = await current(), after = together(now);
  if (same(now, after)) return false;
  // Cards disappearing because of another device are worth a way back, and so is the time before the two met.
  const left = new Set(after.moves.map((m) => m.id));
  const gone = now.moves.some((m) => !left.has(m.id));
  if (first || gone) await backup('before');
  if (gone && !first) useCollection.setState({ replaced: true });
  clock.see(newest(there));
  return db.transaction('rw', TABLES, async () => {
    const here = await current(), all = together(here);
    for (const k of PARTS) {
      const table = db[k] as unknown as Table<{ id: string; at: string }, string>, old = new Map((here[k] as { id: string; at: string }[]).map((x) => [x.id, x.at])), now = all[k] as { id: string; at: string }[];
      await table.bulkPut(now.filter((x) => old.get(x.id) !== x.at));
      for (const x of now) old.delete(x.id);
      await table.bulkDelete([...old.keys()]);
    }
    if (all.resetAt) await db.meta.put({ key: 'resetAt', value: all.resetAt }); else await db.meta.delete('resetAt');
    changed = true;
    return true;
  });
}
/** Forgets what is here in favour of the other state. */
export async function adopt(there: State) {
  await backup('before');
  clock.see(newest(there));
  await put(there);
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

/**
 * Leaves the browser as if the app had never been opened. Other apps on this address keep their data. So does the app
 * itself: with a second tab open its service worker lives on and would find nothing to start from offline.
 */
export async function deleteEverything(forgetCatalog: () => Promise<unknown>) {
  await forgetCatalog().catch(() => undefined);
  if ('caches' in globalThis) await Promise.all((await caches.keys()).filter((k) => k.startsWith('manahoard') && !k.startsWith('manahoard-precache')).map((k) => caches.delete(k)));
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
  void protect();
}
export const protect = async () => { await navigator.storage?.persist?.().catch(() => undefined); };
