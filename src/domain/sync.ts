/**
 * Bringing two states of the collection together. Moves never change, so the union of both journals
 * is the truth; everything else carries its time, and the later word wins. The order in which devices
 * meet makes no difference, and meeting twice changes nothing.
 */
import type { Slot } from './decks.ts';
import { copyOf } from './stock.ts';
import type { Batch, Location, Move } from './stock.ts';

export interface State { moves: Move[]; batches: Batch[]; locations: Location[]; slots: Slot[]; /** The collection was emptied at this time; everything older is gone. */ resetAt?: string }

type Entry = { id: string; at: string };
function latest<T extends Entry>(a: T[], b: T[]): Map<string, T> {
  const out = new Map(a.map((x) => [x.id, x]));
  for (const x of b) { const y = out.get(x.id); if (!y || x.at > y.at) out.set(x.id, x); }
  return out;
}

export function merge(a: State, b: State): State {
  const resetAt = [a.resetAt ?? '', b.resetAt ?? ''].sort().at(-1)!;
  const alive = (x: { at: string }) => x.at > resetAt;
  const batches = latest(a.batches, b.batches);
  // Two devices can import the same file and get different moves out of it. One of the two imports counts, as a whole.
  const moves = [...latest(a.moves, b.moves).values()].filter((m) => alive(m) && (batches.get(m.batch)?.at ?? m.at) === m.at);
  // A device that had not heard of the deletion may have gone on using an old folder.
  const used = new Set(moves.flatMap((m) => [m.from, m.to]).flatMap((k) => (k ? [copyOf(k).loc] : [])));
  return {
    moves, batches: [...batches.values()].filter(alive),
    locations: [...latest(a.locations, b.locations).values()].filter((l) => alive(l) || used.has(l.id)),
    slots: [...latest(a.slots, b.slots).values()].filter(alive),
    ...(resetAt ? { resetAt } : {}),
  };
}

export const PARTS = ['moves', 'batches', 'locations', 'slots'] as const;
export function same(a: State, b: State): boolean {
  return (a.resetAt ?? '') === (b.resetAt ?? '') && PARTS.every((k) => {
    const x = new Map((a[k] as Entry[]).map((e) => [e.id, e.at])), y = b[k] as Entry[];
    return x.size === y.length && y.every((e) => x.get(e.id) === e.at);
  });
}

/** Time of the latest change. Grows with every change, so it tells whether there is something new to pass on. */
export const newest = (s: State): string => {
  let at = s.resetAt ?? '';
  for (const k of PARTS) for (const x of s[k] as Entry[]) if (x.at > at) at = x.at;
  return at;
};

/**
 * A short mark for exactly this content, whatever its order. The time of the latest change would not do: with several
 * ways to sync, one may bring something older that the others have not seen.
 */
export function print(s: State): string {
  let a = 0, b = 0, n = 0;
  const add = (t: string) => {
    let x = 0xdeadbeef, y = 0x41c6ce57;
    for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); x = Math.imul(x ^ c, 2654435761); y = Math.imul(y ^ c, 1597334677); }
    a = (a + (x ^ (x >>> 15))) >>> 0; b = (b + (y ^ (y >>> 13))) >>> 0; n++;
  };
  for (const k of PARTS) for (const x of s[k] as Entry[]) add(`${x.id} ${x.at}`);
  if (s.resetAt) add(s.resetAt);
  return n ? `${n.toString(36)}.${a.toString(36)}.${b.toString(36)}` : '';
}

/** Both hold cards and have nothing in common: perhaps the same cards entered twice, which only the user can tell. */
export function strangers(a: State, b: State): boolean {
  if (!a.moves.length || !b.moves.length) return false;
  const known = new Set(a.batches.map((x) => x.id));
  return !b.batches.some((x) => known.has(x.id));
}

/**
 * The file and the copies that cloud services make of it when two devices saved at once
 * ("Manahoard (1).json", "Manahoard-Laptop.json"). Dated backups are not among them.
 */
export const FILE = 'Manahoard.json';
export const isSyncFile = (name: string) => /^manahoard([ (_-].*)?\.json$/i.test(name) && !/^manahoard-\d{4}-\d\d-\d\d/i.test(name);
/** A copy that only a machine names like this: iPhones cannot replace the file and put "Manahoard 2.json" next to it. */
export const isNumbered = (name: string) => /^manahoard( \d{1,3}| ?\(\d{1,3}\))\.json$/i.test(name);
