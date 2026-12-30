/**
 * The collection is a journal of moves; what lies where is the sum of it.
 * A move names both ends, so shuffling cards around can never create or lose one.
 */
import type { Slot } from './decks.ts';

export type Finish = 'nonfoil' | 'foil' | 'etched';
export const FINISHES: Finish[] = ['nonfoil', 'foil', 'etched'];
/** Cardmarket's scale. */
export type Condition = 'MT' | 'NM' | 'EX' | 'GD' | 'LP' | 'PL' | 'PO';
export const CONDITIONS: Condition[] = ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'];
export const TRAITS = ['proxy', 'altered', 'misprint', 'signed'] as const;
export type Trait = (typeof TRAITS)[number];

export interface Copy { set: string; cn: string; lang: string; finish: Finish; cond: Condition; traits: Trait[]; loc: string }
/** All fields in a fixed order. Equal cards in the same place get the same key on every device. */
export type StackKey = string;

export type LocationKind = 'box' | 'binder' | 'deck' | 'lent' | 'unsorted';
export interface Location { id: string; kind: LocationKind; name: string; color?: string; code?: string; at: string; deleted?: boolean;
  /** Decks only: place in the order in which free cards are handed out, whether proxies count, whether to check Commander's rules. */
  rank?: number; proxies?: boolean; loose?: boolean; /** Chosen format, 'none' for no check, empty to follow the list. Goes before `loose`, which older versions wrote. */ format?: string;
  /** The highest bracket the deck is meant for, see AIMS; 5 for any, 0 or empty to keep what it is. */ bracket?: number; /** What to remember about it. */ note?: string }
export const UNSORTED: Location = { id: 'unsorted', kind: 'unsorted', name: '', at: '' };

export interface Move {
  id: string; batch: string;
  /** Sorts by time across devices, see clock.ts. */
  at: string;
  qty: number; from: StackKey | null; to: StackKey | null;
  /** Name at the time, in case the catalogue ever loses the card. */
  name?: string;
  /** Paid per copy. A move of no copies with a price only says what was paid; below zero means nobody knows any more. */
  price?: number; currency?: string;
}
export type BatchKind = 'import' | 'add' | 'remove' | 'move' | 'edit' | 'undo';
export interface Batch { id: string; at: string; kind: BatchKind; label: string; undoes?: string;
  /** Changes to decklists, with what was there before, for undo. */
  slots?: { before: Slot | null; after: Slot }[];
  /** The same for folders and decks that came or went with it. */
  places?: { before: Location | null; after: Location }[] }

const SEP = '|';
export const keyOf = (c: Copy): StackKey =>
  [c.set, c.cn, c.lang, c.finish, c.cond, TRAITS.filter((t) => c.traits.includes(t)).map((t) => t[0]).join(''), c.loc].join(SEP);
export function copyOf(key: StackKey): Copy {
  const [set = '', cn = '', lang = '', finish, cond, traits = '', ...loc] = key.split(SEP);
  return { set, cn, lang, finish: finish as Finish, cond: cond as Condition, traits: TRAITS.filter((t) => traits.includes(t[0]!)), loc: loc.join(SEP) };
}

/** Copies of all versions of a card within a set, given as "set/number" joined by "|". */
export const copiesOf = (versions: string, owned: Map<string, number>) => versions.split(SEP).reduce((n, v) => n + (owned.get(v) ?? 0), 0);

/** Catalogues before schema 5 called cards with the same card on both sides "Fox // Fox", and moves and lists still do. */
export const plainName = (name: string) => { const x = name.split(' // '); return x.length > 1 && x.at(-1) === x[0] ? x.slice(0, -1).join(' // ') : name; };

export interface Stack extends Copy { key: StackKey; qty: number; /** Time of the last arrival. */ added: string; name?: string; /** Paid per copy, on average. */ price?: number; currency?: string }

/** The steps that are taken back at present. What undoes or redoes something is no step of its own. */
function undone(batches: Batch[]): Set<string> {
  const byId = new Map(batches.map((b) => [b.id, b])), turns = new Map<string, number>();
  for (const b of batches) {
    if (!b.undoes) continue;
    let root: Batch | undefined = b;
    for (let i = 0; root?.undoes && i <= batches.length; i++) root = byId.get(root.undoes);
    if (root) turns.set(root.id, (turns.get(root.id) ?? 0) + 1);
  }
  return new Set([...turns].flatMap(([id, n]) => (n % 2 ? [id] : [])));
}

/** What was paid counts in euro unless the file it came from says otherwise. */
export const inEuro = (x: { currency?: string }) => !x.currency || /^(eur|€)$/i.test(x.currency);
const cents = (n: number) => Math.round(n * 100) / 100;
/** Says what was paid for `n` copies of a pile; null if that is no longer known. The rest of the pile keeps its share. */
export function pay(s: Stack, n: number, price: number | null): Draft[] {
  const rest = s.qty - n, now = price === null ? -1 : s.price !== undefined && inEuro(s) && rest > 0 ? cents((s.price * rest + price * n) / s.qty) : price;
  return (price === null ? s.price === undefined : now === s.price && inEuro(s)) ? [] : [{ qty: 0, from: null, to: s.key, name: s.name, price: now, currency: 'EUR' }];
}

/** With the batches given, a card brought back by undo keeps the day it came, and one that never came leaves no price behind. */
export function stockOf(moves: Iterable<Move>, batches: Batch[] = []): Map<StackKey, Stack> {
  const back = new Set(batches.flatMap((b) => (b.undoes ? [b.id] : []))), off = undone(batches);
  const all = new Map<StackKey, Stack>();
  const get = (key: StackKey) => {
    let s = all.get(key);
    if (!s) all.set(key, s = { ...copyOf(key), key, qty: 0, added: '' });
    return s;
  };
  // Averages depend on the order; the database hands moves out in any.
  let list = moves;
  if ([...moves].some((m) => m.price !== undefined)) list = [...moves].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  for (const m of list) {
    if (m.from) get(m.from).qty -= m.qty;
    if (!m.to) continue;
    const s = get(m.to), had = s.qty;
    s.qty += m.qty;
    if (m.name) s.name = plainName(m.name);
    if (back.has(m.batch) || off.has(m.batch)) continue;
    if (m.at > s.added && m.qty) s.added = m.at;
    if (m.price === undefined) continue;
    const both = m.qty > 0 && had > 0 && s.price !== undefined && inEuro(s) === inEuro(m) && (inEuro(s) || s.currency === m.currency);
    if (m.price < 0) { delete s.price; delete s.currency; } else { s.price = both ? cents((s.price! * had + m.price * m.qty) / (had + m.qty)) : m.price; s.currency = m.currency; }
  }
  // Below zero stays visible: two devices moved the same card, and only its owner knows where it is.
  for (const [k, s] of all) if (s.qty === 0) all.delete(k);
  return all;
}

/** Copies that count below zero in one place: two devices moved the same card to different places. */
export interface Conflict { stack: Stack; missing: number; /** Where copies of the same card lie as well. */ others: Stack[] }
export function conflicts(stock: Iterable<Stack>): Conflict[] {
  const all = [...stock], key = (s: Stack) => tileId(s);
  return all.filter((s) => s.qty < 0).map((stack) => ({ stack, missing: -stack.qty, others: all.filter((s) => s.qty > 0 && key(s) === key(stack)).sort((a, b) => b.qty - a.qty || (a.key < b.key ? -1 : 1)) }));
}
/**
 * The user has looked: the copies lie in `at`, or are gone altogether if that is null. The other places give back what
 * they hold too many of. What nobody can give back was counted too few, and is added.
 */
export function settle({ stack, missing, others }: Conflict, at: StackKey | null): Draft[] {
  let left = missing;
  const out: Draft[] = [];
  for (const s of others) {
    if (!left || s.key === at) continue;
    const n = Math.min(left, s.qty);
    out.push({ qty: n, from: s.key, to: stack.key, name: s.name });
    left -= n;
  }
  return left ? [...out, { qty: left, from: null, to: stack.key, name: stack.name }] : out;
}

/** One tile on screen: the same print in the same language and finish, wherever the copies lie. */
export interface Tile { id: string; set: string; cn: string; lang: string; finish: Finish; qty: number; added: string; name?: string; stacks: Stack[] }

export const tileId = (c: Pick<Copy, 'set' | 'cn' | 'lang' | 'finish'>) => [c.set, c.cn, c.lang, c.finish].join(SEP);

/** Loose cards first: nobody wants "one less" to pull a card out of a deck. */
const ORDER: Record<LocationKind, number> = { unsorted: 0, box: 1, binder: 1, deck: 2, lent: 3 };

function sortStacks(stacks: Stack[], places: Map<string, Location>): Stack[] {
  const rank = (s: Stack) => ORDER[places.get(s.loc)?.kind ?? 'unsorted'];
  return stacks.sort((a, b) => rank(a) - rank(b) || (places.get(a.loc)?.name ?? '').localeCompare(places.get(b.loc)?.name ?? '') || (a.key < b.key ? -1 : 1));
}

/** Several tiles shown as one, for example all printings of a card. The first gives the picture. */
export function mergeTiles(id: string, tiles: Tile[], places: Map<string, Location>): Tile | null {
  const [first] = tiles;
  if (!first) return null;
  return { ...first, id, qty: tiles.reduce((n, t) => n + t.qty, 0), added: tiles.reduce((a, t) => (t.added > a ? t.added : a), ''), stacks: sortStacks(tiles.flatMap((t) => t.stacks), places) };
}

export function tilesOf(stock: Map<StackKey, Stack>, places: Map<string, Location>): Tile[] {
  const tiles = new Map<string, Tile>();
  for (const s of stock.values()) {
    const id = tileId(s);
    let t = tiles.get(id);
    if (!t) tiles.set(id, t = { id, set: s.set, cn: s.cn, lang: s.lang, finish: s.finish, qty: 0, added: '', name: s.name, stacks: [] });
    t.qty += s.qty;
    if (s.added > t.added) t.added = s.added;
    t.stacks.push(s);
  }
  for (const t of tiles.values()) sortStacks(t.stacks, places);
  return [...tiles.values()];
}

/** A move without its administrative part. */
export type Draft = Pick<Move, 'qty' | 'from' | 'to' | 'name' | 'price' | 'currency'>;

/** The same copies with some properties changed; also used for putting them elsewhere. */
export function change(s: Stack, qty: number, patch: Partial<Copy>): Draft[] {
  const to = keyOf({ ...copyOf(s.key), ...patch });
  const n = Math.min(qty, s.qty);
  return to === s.key || n <= 0 ? [] : [{ qty: n, from: s.key, to, name: s.name, price: s.price, currency: s.currency }];
}

export const inverse = (moves: Move[]): Draft[] => moves.map(({ qty, from, to, name }) => ({ qty, from: to, to: from, name }));

/**
 * What undo and redo would act on. Both only add batches, so they travel to other devices as well.
 * An undo names the batch it takes back; a redo names that undo.
 */
export function history(batches: Batch[]): { undo: Batch | null; redo: Batch | null; /** All that is in effect and can be taken back, latest first: as it was done, not as it was redone. */ steps: Batch[] } {
  const sorted = [...batches].sort((a, b) => (a.at < b.at ? -1 : 1));
  const byId = new Map(sorted.map((b) => [b.id, b]));
  /** The change in effect and the batch that currently carries it: itself, or its latest redo. */
  const done: { root: Batch; by: Batch }[] = [];
  let undone: { root: Batch; by: Batch }[] = [];
  for (const b of sorted) {
    if (b.kind !== 'undo') { done.push({ root: b, by: b }); undone = []; continue; }
    const target = byId.get(b.undoes ?? '');
    if (!target) continue;
    const from = done.findIndex((x) => x.by.id === target.id);
    if (from >= 0) { undone.push({ root: done[from]!.root, by: b }); done.splice(from, 1); continue; }
    const back = undone.findIndex((x) => x.by.id === target.id);
    if (back >= 0) { done.push({ root: undone[back]!.root, by: b }); undone.splice(back, 1); }
  }
  const show = (x?: { root: Batch; by: Batch }) => (x ? { ...x.by, label: x.root.label } : null);
  return { undo: show(done.at(-1)), redo: show(undone.at(-1)), steps: done.map((x) => x.by.id === x.root.id ? x.root : { ...x.root, id: x.by.id, at: x.by.at }).reverse() };
}

/** Keeps the old order of a list: what vanished gives its place to what is new. */
export function steady(before: string[], now: string[]): string[] {
  const left = new Set(now), known = new Set(before);
  const fresh = now.filter((id) => !known.has(id));
  const out = before.flatMap((id) => { const x = left.has(id) ? id : fresh.shift(); return x === undefined ? [] : [x]; });
  return [...out, ...fresh];
}
