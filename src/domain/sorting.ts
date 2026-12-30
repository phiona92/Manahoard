/** Where a loose card belongs: first into a deck that lacks it, then to the other cards of its set. */
import type { Allocation } from './decks.ts';
import { fold } from './query.ts';
import type { ScanItem } from './scans.ts';
import { UNSORTED, change, keyOf } from './stock.ts';
import type { Draft, Location, Stack } from './stock.ts';

export type Loose = Pick<ScanItem, 'name' | 'set' | 'cn' | 'lang' | 'finish' | 'cond' | 'qty' | 'to'>;
/** `deck`: lacks the card. `named`: the folder is called like the set. `set`: most cards of the set lie there. `own`: chosen by hand. */
export type Why = 'deck' | 'named' | 'set' | 'none' | 'own';
export interface Share { to: string; qty: number; why: Why }
export interface Shelf { places: Map<string, Location>; stock: Iterable<Stack>; decks: Allocation['decks']; /** Set names by code. */ names: Map<string, { name: string }>; /** Whether decks are filled at all. */ fill: boolean }

/** Shares line up with `items`. Earlier cards choose first, so what was said about a card stays true while more are scanned. */
export function assign(items: Loose[], shelf: Shelf): Share[][] {
  const { places, names } = shelf;
  const folders = [...places.values()].filter((l) => l.kind === 'box' || l.kind === 'binder');
  const lies = new Map<string, Map<string, number>>();
  const real = new Set(folders.map((l) => l.id));
  for (const s of shelf.stock) if (s.qty > 0 && real.has(s.loc)) { const m = lies.get(s.set) ?? new Map<string, number>(); m.set(s.loc, (m.get(s.loc) ?? 0) + s.qty); lies.set(s.set, m); }
  // The allocation lists the decks in their order.
  const need = new Map<string, { deck: string; left: number }[]>();
  if (shelf.fill) for (const [deck, d] of shelf.decks) for (const r of d.rows) {
    const left = r.slot.board === 'maybe' ? 0 : r.slot.qty - r.here - r.basic;
    if (left > 0) need.set(r.slot.name, [...(need.get(r.slot.name) ?? []), { deck, left }]);
  }
  const known = new Map<string, { to: string; why: Why }>();
  const folderFor = (set: string) => {
    let f = known.get(set);
    if (!f) {
      const title = fold(names.get(set)?.name ?? ''), called = folders.map((l) => ({ id: l.id, n: fold(l.name.trim()) })).filter((x) => x.n);
      const exact = called.find((x) => x.n === set || x.n === title);
      const most = [...(lies.get(set) ?? [])].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
      // "Lorwyn Eclipsed Commander" goes to the folder "Lorwyn Eclipsed" if it has no other home.
      const near = called.filter((x) => x.n.length > 3 && title.startsWith(`${x.n} `)).sort((a, b) => b.n.length - a.n.length)[0];
      f = exact ? { to: exact.id, why: 'named' } : most ? { to: most[0], why: 'set' } : near ? { to: near.id, why: 'named' } : { to: UNSORTED.id, why: 'none' };
      known.set(set, f);
    }
    return f;
  };
  return items.map((x) => {
    const out: Share[] = [];
    let left = x.qty;
    for (const d of need.get(x.name) ?? []) {
      // A copy put into the deck by hand counts there, too.
      if (x.to && x.to !== d.deck) continue;
      const n = Math.min(left, d.left);
      if (n <= 0) continue;
      d.left -= n;
      if (x.to) break;
      left -= n;
      out.push({ to: d.deck, qty: n, why: 'deck' });
    }
    if (x.to && places.has(x.to)) return [{ to: x.to, qty: x.qty, why: 'own' }];
    if (left > 0) out.push({ ...folderFor(x.set), qty: left });
    return out;
  });
}

/**
 * The moves behind it. With `reuse`, copies already recorded under "unsorted" are the ones on the table and
 * are moved; whatever is not recorded there is new.
 */
export function sortDrafts(items: Loose[], shares: Share[][], stock: Iterable<Stack>, reuse: boolean): { drafts: Draft[]; moved: number; fresh: number } {
  const pool = reuse ? [...stock].filter((s) => s.loc === UNSORTED.id && s.qty > 0).map((s) => ({ s, left: s.qty })) : [];
  const r = { drafts: [] as Draft[], moved: 0, fresh: 0 };
  items.forEach((x, i) => {
    const fits = pool.filter((p) => p.s.set === x.set && p.s.cn === x.cn && p.s.lang === x.lang && p.s.finish === x.finish).sort((a, b) => Number(b.s.cond === x.cond) - Number(a.s.cond === x.cond));
    for (const { to, qty } of shares[i] ?? []) {
      let left = qty;
      for (const p of fits) {
        const n = Math.min(left, p.left);
        if (n <= 0) continue;
        p.left -= n;
        left -= n;
        r.moved += n;
        // NM is what the scanner writes by itself; anything else was said by a person.
        r.drafts.push(...change(p.s, n, { loc: to, ...(x.cond !== 'NM' ? { cond: x.cond } : {}) }));
      }
      if (left > 0) { r.fresh += left; r.drafts.push({ qty: left, from: null, to: keyOf({ set: x.set, cn: x.cn, lang: x.lang, finish: x.finish, cond: x.cond, traits: [], loc: to }), name: x.name }); }
    }
  });
  return r;
}
