import { isBasic } from './decks.ts';
import type { Slot } from './decks.ts';
import type { ScanItem } from './scans.ts';
import { UNSORTED, change, keyOf } from './stock.ts';
import type { Draft, Location, Stack } from './stock.ts';

type Seen = Pick<ScanItem, 'name' | 'set' | 'cn' | 'lang' | 'finish' | 'cond' | 'qty'>;
export interface Difference { name: string; qty: number }
export interface Verdict { want: number; found: number; missing: Difference[]; extra: Difference[]; /** Basic lands on the list that were not scanned; nobody has to scan them. */ basics: number }

const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);

/** What was scanned against the list, or against what should lie in the deck if there is no list. */
export function compare(seen: Seen[], deck: string, slots: Slot[], stock: Iterable<Stack>, easy: boolean): Verdict {
  const want = new Map<string, number>(), have = new Map<string, number>();
  const list = slots.filter((s) => s.deck === deck && s.board !== 'maybe');
  if (list.length) for (const s of list) add(want, s.name, s.qty);
  else for (const s of stock) if (s.loc === deck && s.qty > 0 && s.name) add(want, s.name, s.qty);
  for (const s of seen) add(have, s.name, s.qty);
  const v: Verdict = { want: 0, found: 0, missing: [], extra: [], basics: 0 };
  for (const [name, n] of want) {
    const h = have.get(name) ?? 0, off = n - h;
    // Whoever does not scan basic lands does not miss them either.
    if (easy && isBasic(name) && off > 0) { v.basics += off; v.want += h; v.found += h; continue; }
    v.want += n;
    v.found += Math.min(n, h);
    if (off > 0) v.missing.push({ name, qty: off });
  }
  for (const [name, h] of have) { const off = h - (want.get(name) ?? 0); if (off > 0 && !(easy && isBasic(name))) v.extra.push({ name, qty: off }); }
  const byName = (a: Difference, b: Difference) => a.name.localeCompare(b.name);
  v.missing.sort(byName);
  v.extra.sort(byName);
  return v;
}

export interface Repair { drafts: Draft[]; /** Printing, language or finish corrected. */ fixed: number; /** Brought from another place. */ moved: number; /** Not in the collection before. */ fresh: number; /** Recorded in the deck, but not on the table. */ out: number }

/**
 * Makes the recorded deck match the table. Each scanned copy is looked for in this order: exactly so in
 * the deck, the same card in the deck but recorded as another version, exactly so in a folder, and only
 * then it counts as new. What is left over in the deck goes to "unsorted", so no card is lost.
 */
/** NM is what the scanner writes by itself; anything else was said by a person. */
const seenAs = (x: Seen) => (x.cond !== 'NM' ? { cond: x.cond } : {});
export function repair(seen: Seen[], deck: string, stock: Iterable<Stack>, places: Map<string, Location>, easy: boolean): Repair {
  const pool = [...stock].filter((s) => s.qty > 0).map((s) => ({ s, left: s.qty }));
  const inDeck = pool.filter((x) => x.s.loc === deck), loose = pool.filter((x) => x.s.loc !== deck && !['deck', 'lent'].includes(places.get(x.s.loc)?.kind ?? ''));
  const same = (s: Stack, x: Seen) => s.set === x.set && s.cn === x.cn && s.lang === x.lang && s.finish === x.finish;
  const r: Repair = { drafts: [], fixed: 0, moved: 0, fresh: 0, out: 0 };
  const open = seen.map((x) => ({ x, left: x.qty }));
  const take = (from: typeof pool, fits: (s: Stack, x: Seen) => boolean, use: (s: Stack, x: Seen, n: number) => void) => {
    for (const o of open) for (const p of from) {
      const n = Math.min(o.left, p.left);
      if (n <= 0 || !fits(p.s, o.x)) continue;
      o.left -= n;
      p.left -= n;
      use(p.s, o.x, n);
    }
  };
  take(inDeck, same, () => undefined);
  take(inDeck, (s, x) => s.name === x.name, (s, x, n) => { r.fixed += n; r.drafts.push(...change(s, n, { set: x.set, cn: x.cn, lang: x.lang, finish: x.finish, ...seenAs(x) })); });
  take(loose, same, (s, x, n) => { r.moved += n; r.drafts.push(...change(s, n, { loc: deck, ...seenAs(x) })); });
  for (const { x, left } of open) if (left > 0) { r.fresh += left; r.drafts.push({ qty: left, from: null, to: keyOf({ set: x.set, cn: x.cn, lang: x.lang, finish: x.finish, cond: x.cond, traits: [], loc: deck }), name: x.name }); }
  for (const p of inDeck) if (p.left > 0 && !(easy && isBasic(p.s.name ?? ''))) { r.out += p.left; r.drafts.push(...change(p.s, p.left, { loc: UNSORTED.id })); }
  return r;
}
