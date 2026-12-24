import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compare, repair } from '../src/domain/check.ts';
import { slot } from '../src/domain/decks.ts';
import { UNSORTED, stockOf } from '../src/domain/stock.ts';
import type { Draft, Location, Move } from '../src/domain/stock.ts';

const places = new Map<string, Location>([UNSORTED, ...(['deck', 'box', 'lent', 'other'] as const).map((id): Location => ({ id, kind: id === 'other' ? 'deck' : id, name: id, at: '' }))].map((l) => [l.id, l]));
const key = (name: string, loc: string, cn = '1', lang = 'en') => `${name.toLowerCase()}|${cn}|${lang}|nonfoil|NM||${loc}`;
const moves = (d: Draft[], from = 0): Move[] => d.map((x, i) => ({ ...x, id: `${from + i}`, batch: '', at: '1' }));
const own = (...c: [name: string, loc: string, qty: number, cn?: string][]) => moves(c.map(([name, loc, qty, cn]) => ({ qty, from: null, to: key(name, loc, cn), name })));
const see = (name: string, qty = 1, cn = '1', lang = 'en') => ({ name, set: name.toLowerCase(), cn, lang, finish: 'nonfoil' as const, cond: 'NM' as const, qty });
const after = (m: Move[], d: Draft[]) => [...stockOf([...m, ...moves(d, 1000)]).values()].map((s) => `${s.qty} ${s.name} ${s.cn} ${s.loc}`).sort();

describe('checking a deck', () => {
  it('tells what is missing and what does not belong', () => {
    const slots = [slot('deck', 'main', 'Ring', 1), slot('deck', 'main', 'Bolt', 4), slot('deck', 'main', 'Forest', 10), slot('deck', 'maybe', 'Owl', 1)].map((s) => ({ ...s, at: '' }));
    const v = compare([see('Bolt', 2), see('Fox'), see('Bolt'), see('Forest', 3)], 'deck', slots, [], true);
    expect(v).toEqual({ want: 8, found: 6, missing: [{ name: 'Bolt', qty: 1 }, { name: 'Ring', qty: 1 }], extra: [{ name: 'Fox', qty: 1 }], basics: 7 });
    expect(compare([], 'deck', slots, [], false).missing.map((x) => x.name)).toEqual(['Bolt', 'Forest', 'Ring']);
  });
  it('goes by the contents if there is no list', () => {
    expect(compare([see('Ring')], 'deck', [], stockOf(own(['Ring', 'deck', 1], ['Fox', 'deck', 2], ['Owl', 'box', 1])).values(), true)).toMatchObject({ want: 3, found: 1, missing: [{ name: 'Fox', qty: 2 }], extra: [] });
  });
  it('corrects versions, fetches, adds and clears out', () => {
    const m = own(['Ring', 'deck', 1, '7'], ['Bolt', 'box', 3], ['Fox', 'deck', 1], ['Owl', 'other', 1], ['Forest', 'deck', 5]);
    const r = repair([see('Ring', 1, '9'), see('Bolt', 2), see('Owl')], 'deck', stockOf(m).values(), places, true);
    expect(r).toMatchObject({ fixed: 1, moved: 2, fresh: 1, out: 1 });
    expect(after(m, r.drafts)).toEqual(['1 Bolt 1 box', '1 Fox 1 unsorted', '1 Owl 1 deck', '1 Owl 1 other', '1 Ring 9 deck', '2 Bolt 1 deck', '5 Forest 1 deck'].sort());
  });
  it('always ends with exactly what was scanned, and loses nothing', () => {
    const name = fc.constantFrom('Ring', 'Bolt', 'Fox'), cn = fc.constantFrom('1', '2'), n = fc.integer({ min: 1, max: 3 });
    return fc.assert(fc.property(fc.array(fc.tuple(name, fc.constantFrom('deck', 'box', 'unsorted', 'other', 'lent'), n, cn), { maxLength: 12 }), fc.array(fc.tuple(name, n, cn), { maxLength: 8 }), (o, s) => {
      const m = own(...o), seen = s.map(([a, q, c]) => see(a, q, c)), r = repair(seen, 'deck', stockOf(m).values(), places, true);
      const end = [...stockOf([...m, ...moves(r.drafts, 1000)]).values()];
      const sum = (l: { name?: string; cn: string; qty: number }[]) => { const x = new Map<string, number>(); for (const y of l) x.set(`${y.name} ${y.cn}`, (x.get(`${y.name} ${y.cn}`) ?? 0) + y.qty); return [...x].sort(); };
      expect(sum(end.filter((x) => x.loc === 'deck'))).toEqual(sum(seen));
      expect(end.every((x) => x.qty > 0)).toBe(true);
      expect(end.reduce((k, x) => k + x.qty, 0)).toBe(o.reduce((k, x) => k + x[2], 0) + r.fresh);
      for (const l of ['other', 'lent']) expect(sum(end.filter((x) => x.loc === l))).toEqual(sum([...stockOf(m).values()].filter((x) => x.loc === l)));
    }));
  });
});
