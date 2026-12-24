import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { allocate, slot } from '../src/domain/decks.ts';
import type { Slot } from '../src/domain/decks.ts';
import { assign, sortDrafts } from '../src/domain/sorting.ts';
import type { Loose } from '../src/domain/sorting.ts';
import { UNSORTED, stockOf } from '../src/domain/stock.ts';
import type { Draft, Location, Move } from '../src/domain/stock.ts';

const place = (id: string, name: string, kind: Location['kind'] = 'box', rank?: number): Location => ({ id, kind, name, at: '', rank });
const places = new Map([UNSORTED, place('blb', 'Bloomburrow'), place('misc', 'Andere', 'binder'), place('ecl', 'Lorwyn Eclipsed'), place('A', 'A', 'deck', 0), place('B', 'B', 'deck', 1)].map((l) => [l.id, l]));
const names = new Map([['blb', 'Bloomburrow'], ['mrd', 'Mirrodin'], ['ecc', 'Lorwyn Eclipsed Commander'], ['xyz', 'Nowhere']].map(([c, name]) => [c!, { name: name! }]));
const moves = (d: Draft[], from = 0): Move[] => d.map((x, i) => ({ ...x, id: `${from + i}`, batch: '', at: '1' }));
const own = (...c: [name: string, set: string, loc: string, qty?: number][]) => moves(c.map(([name, set, loc, qty = 1]) => ({ qty, from: null, to: `${set}|1|en|nonfoil|NM||${loc}`, name })));
const card = (name: string, set: string, qty = 1, to?: string): Loose => ({ name, set, cn: '1', lang: 'en', finish: 'nonfoil', cond: 'NM', qty, to });
const list = (deck: string, ...c: [string, number][]): Slot[] => c.map(([n, q]) => ({ ...slot(deck, 'main', n, q), at: '' }));
const run = (items: Loose[], m: Move[] = [], slots: Slot[] = [], fill = true) => { const stock = stockOf(m); return assign(items, { places, stock: stock.values(), decks: allocate(slots, stock.values(), places, { basics: true }).decks, names, fill }).map((l) => l.map((s) => `${s.qty} ${s.to} ${s.why}`)); };

describe('finding a place for loose cards', () => {
  it('goes by the name of the folder, then by where the set lies, then gives up', () => {
    expect(run([card('Fox', 'blb'), card('Orb', 'mrd'), card('Elf', 'ecc'), card('Imp', 'xyz')], own(['X', 'mrd', 'misc', 2], ['Y', 'mrd', 'blb'], ['Z', 'blb', 'misc', 9]))).toEqual([['1 blb named'], ['1 misc set'], ['1 ecl named'], ['1 unsorted none']]);
  });
  it('fills decks in their order, each only as far as needed', () => {
    const slots = [...list('B', ['Fox', 2]), ...list('A', ['Fox', 1])];
    expect(run([card('Fox', 'blb'), card('Fox', 'blb', 4)], [], slots)).toEqual([['1 A deck'], ['2 B deck', '2 blb named']]);
    expect(run([card('Fox', 'blb')], [], slots, false)).toEqual([['1 blb named']]);
    expect(run([card('Fox', 'blb')], own(['Fox', 'blb', 'A']), list('A', ['Fox', 1]))).toEqual([['1 blb named']]);
  });
  it('respects a choice made by hand, and counts it for the deck', () => {
    expect(run([card('Fox', 'blb', 1, 'A'), card('Fox', 'blb')], [], list('A', ['Fox', 1]))).toEqual([['1 A own'], ['1 blb named']]);
  });
  it('moves what is recorded as unsorted and adds the rest', () => {
    const m = own(['Fox', 'blb', 'unsorted', 2]), items = [card('Fox', 'blb', 3)], shares = [[{ to: 'blb', qty: 3, why: 'named' as const }]];
    expect(sortDrafts(items, shares, stockOf(m).values(), true)).toMatchObject({ moved: 2, fresh: 1 });
    expect(sortDrafts(items, shares, stockOf(m).values(), false)).toMatchObject({ moved: 0, fresh: 3 });
  });
  it('never loses a card or gives a deck too many', () => {
    const name = fc.constantFrom('Fox', 'Orb', 'Elf'), set = fc.constantFrom('blb', 'mrd', 'xyz'), n = fc.integer({ min: 1, max: 4 });
    return fc.assert(fc.property(fc.array(fc.tuple(name, set, fc.constantFrom('unsorted', 'blb', 'misc', 'A'), n), { maxLength: 10 }), fc.uniqueArray(fc.tuple(fc.constantFrom('A', 'B'), name, n), { selector: (x) => x[0] + x[1], maxLength: 6 }), (c, w) => {
      const m = own(...c), stock = stockOf(m), slots = w.flatMap(([d, a, q]) => list(d, [a, q]));
      const items = [...stock.values()].filter((s) => s.loc === 'unsorted').map((s) => card(s.name!, s.set, s.qty));
      const shares = assign(items, { places, stock: stock.values(), decks: allocate(slots, stock.values(), places, { basics: true }).decks, names, fill: true });
      items.forEach((x, i) => expect(shares[i]!.reduce((k, s) => k + s.qty, 0)).toBe(x.qty));
      const r = sortDrafts(items, shares, stock.values(), true), end = [...stockOf([...m, ...moves(r.drafts, 1000)]).values()];
      expect(r.fresh).toBe(0);
      expect(end.reduce((k, s) => k + s.qty, 0)).toBe(c.reduce((k, x) => k + x[3], 0));
      const into = (d: string, a: string) => items.reduce((k, x, i) => k + (x.name === a ? shares[i]!.filter((s) => s.to === d).reduce((j, s) => j + s.qty, 0) : 0), 0);
      for (const [d, a, q] of w) { const before = [...stock.values()].filter((s) => s.loc === d && s.name === a).reduce((k, s) => k + s.qty, 0); expect(into(d, a)).toBeLessThanOrEqual(Math.max(0, q - before)); }
    }));
  });
});
