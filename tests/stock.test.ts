import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Clock, timeOf } from '../src/domain/clock.ts';
import { UNSORTED, change, conflicts, copiesOf, copyOf, history, inverse, keyOf, pay, settle, steady, stockOf, tilesOf } from '../src/domain/stock.ts';
import type { Batch, Copy, Draft, Location, Move } from '../src/domain/stock.ts';

const copy = (x: Partial<Copy> = {}): Copy => ({ set: 'aaa', cn: '1', lang: 'en', finish: 'nonfoil', cond: 'NM', traits: [], loc: 'box', ...x });
let n = 0;
const moves = (...d: Draft[]): Move[] => d.map((x) => ({ ...x, id: String(++n), batch: 'b', at: String(n).padStart(6, '0') }));
const put = (qty: number, x: Partial<Copy> = {}): Draft => ({ qty, from: null, to: keyOf(copy(x)) });
const total = (m: Move[]) => [...stockOf(m).values()].reduce((a, s) => a + s.qty, 0);

const anyCopy = fc.record({ set: fc.constantFrom('aaa', 'bbb'), cn: fc.constantFrom('1', '12★', 'A-3'), lang: fc.constantFrom('en', 'de'), finish: fc.constantFrom('nonfoil' as const, 'foil' as const), cond: fc.constantFrom('NM' as const, 'PL' as const), traits: fc.subarray(['proxy', 'altered', 'misprint', 'signed'] as const), loc: fc.constantFrom('box', 'deck', 'unsorted') });
const anyMove = fc.record({ qty: fc.integer({ min: 1, max: 9 }), from: fc.option(anyCopy.map(keyOf)), to: fc.option(anyCopy.map(keyOf)) });

describe('what one has of a set', () => {
  it('never takes a token for the card with the same number, nor the other way round', () => {
    const owned = new Map([['taaa/5', 2], ['aaa/7', 1], ['aaa/107', 3]]);
    expect(copiesOf('aaa/5', owned)).toBe(0);
    expect(copiesOf('taaa/5', owned)).toBe(2);
    expect(copiesOf('taaa/7', owned)).toBe(0);
    expect(copiesOf('aaa/7|aaa/107', owned)).toBe(4);
  });
});

describe('journal', () => {
  it('keeps every property of a card in its key', () => {
    return fc.assert(fc.property(anyCopy, (c) => { expect(copyOf(keyOf(c))).toEqual(c); }));
  });
  it('gives the same stock in any order and however often a move arrives', () => {
    return fc.assert(fc.property(fc.array(anyMove, { maxLength: 30 }), fc.integer({ min: 0, max: 29 }), (d, cut) => {
      const m = moves(...d);
      const union = (...lists: Move[][]) => [...new Map(lists.flat().map((x) => [x.id, x])).values()];
      const qty = (x: Move[]) => Object.fromEntries([...stockOf(x)].map(([k, s]) => [k, s.qty]).sort());
      const a = m.slice(0, cut), b = m.slice(Math.max(0, cut - 5));
      expect(qty(union(a, b))).toEqual(qty(m));
      expect(qty(union(b, a, b))).toEqual(qty(m));
    }));
  });
  it('never creates or loses cards by moving them', () => {
    return fc.assert(fc.property(fc.array(anyMove.filter((x) => !!x.from && !!x.to), { maxLength: 30 }), (d) => { expect(total(moves(put(5), ...d))).toBe(5); }));
  });
  it('is back to where it was after taking everything back', () => {
    return fc.assert(fc.property(fc.array(anyMove, { maxLength: 20 }), (d) => { const m = moves(...d); expect(stockOf([...m, ...moves(...inverse(m))]).size).toBe(0); }));
  });
  it('shows a card moved on two devices as a question, not as two cards', () => {
    const start = moves(put(1));
    const s = [...stockOf(start).values()][0]!;
    const both = [...start, ...moves(...change(s, 1, { loc: 'deckA' })), ...moves(...change(s, 1, { loc: 'deckB' }))];
    expect(total(both)).toBe(1);
    expect(stockOf(both).get(keyOf(copy()))!.qty).toBe(-1);
  });
  it('splits a pile when part of it changes and joins equal piles again', () => {
    let m = moves(put(4));
    const s = stockOf(m).get(keyOf(copy()))!;
    m = [...m, ...moves(...change(s, 1, { cond: 'PL' }))];
    expect([...stockOf(m).values()].map((x) => [x.cond, x.qty])).toEqual([['NM', 3], ['PL', 1]]);
    m = [...m, ...moves(...change(stockOf(m).get(keyOf(copy({ cond: 'PL' })))!, 1, { cond: 'NM' }))];
    expect([...stockOf(m).values()].map((x) => x.qty)).toEqual([4]);
    expect(change(s, 2, {})).toEqual([]);
  });
});

describe('what was paid', () => {
  const key = keyOf(copy()), at = (m: Move[]) => { const s = stockOf(m).get(key)!; return [s.qty, s.price]; }, buy = (qty: number, price?: number): Draft => ({ ...put(qty), ...(price !== undefined && { price }) });
  it('is an average of what is known, whatever order the moves come in', () => {
    const m = moves(buy(1, 1), buy(3, 5));
    expect([at(m), at([...m].reverse())]).toEqual([[4, 4], [4, 4]]);
    expect(at(moves(buy(2, 3), buy(1)))).toEqual([3, 3]);
    expect(at(moves(buy(1, 2), { ...buy(1, 9), currency: 'USD' }))).toEqual([2, 9]);
  });
  it('can be said later, for some copies or none, without changing how many there are', () => {
    let m = moves(buy(4, 1));
    const s = () => stockOf(m).get(key)!, day = s().added;
    m = [...m, ...moves(...pay(s(), 1, 5))];
    expect([at(m), s().added]).toEqual([[4, 2], day]);
    expect(pay(s(), 4, 2)).toEqual([]);
    m = [...m, ...moves(...pay(s(), 4, null))];
    expect(at(m)).toEqual([4, undefined]);
    expect(pay(s(), 4, null)).toEqual([]);
  });
  it('comes back with undo', () => {
    const batch = (id: string, undoes?: string): Batch => ({ id, at: id, kind: 'edit', label: '', ...(undoes && { undoes }) }), first = moves(buy(2, 1)), said = moves(...pay(stockOf(first).get(key)!, 2, 7)).map((x) => ({ ...x, batch: 'c' }));
    const back = moves(...inverse(said)).map((x) => ({ ...x, batch: 'd' })), all = [...first, ...said, ...back];
    expect(stockOf(all, [batch('b'), batch('c'), batch('d', 'c')]).get(key)!.price).toBe(1);
    expect(stockOf([...all, ...moves(...inverse(back)).map((x) => ({ ...x, batch: 'e' }))], [batch('b'), batch('c'), batch('d', 'c'), batch('e', 'd')]).get(key)!.price).toBe(7);
  });
});

describe('tiles', () => {
  const places = new Map<string, Location>([UNSORTED, { id: 'box', kind: 'box' as const, name: 'Red', at: '' }, { id: 'deck', kind: 'deck' as const, name: 'Elves', at: '' }].map((l) => [l.id, l]));
  it('gathers the same print from all places, loose cards first', () => {
    const [t, ...rest] = tilesOf(stockOf(moves(put(1, { loc: 'deck' }), put(2), put(3, { loc: 'unsorted' }), put(1, { cond: 'PL' }))), places);
    expect(rest).toEqual([]);
    expect(t!.qty).toBe(7);
    expect(t!.stacks.map((s) => s.loc)).toEqual(['unsorted', 'box', 'box', 'deck']);
  });
  it('keeps foils and other languages apart', () => {
    expect(tilesOf(stockOf(moves(put(1), put(1, { finish: 'foil' }), put(1, { lang: 'de' }))), places)).toHaveLength(3);
  });
  it('does not reorder a list under the finger', () => {
    expect(steady(['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual(['a', 'b', 'c']);
    expect(steady(['a', 'b', 'c'], ['x', 'c', 'a'])).toEqual(['a', 'x', 'c']);
    expect(steady(['a'], ['b', 'a', 'c'])).toEqual(['a', 'b', 'c']);
  });
});

describe('undo and redo', () => {
  const b = (id: string, kind: Batch['kind'] = 'add', undoes?: string): Batch => ({ id, at: id, kind, label: id, ...(undoes ? { undoes } : {}) });
  const ids = (list: Batch[]) => { const h = history(list); return [h.undo?.id, h.redo?.id]; };
  it('walks back and forth', () => {
    expect(ids([])).toEqual([undefined, undefined]);
    expect(ids([b('1'), b('2')])).toEqual(['2', undefined]);
    expect(ids([b('1'), b('2'), b('3', 'undo', '2')])).toEqual(['1', '3']);
    expect(ids([b('1'), b('2'), b('3', 'undo', '2'), b('4', 'undo', '1')])).toEqual([undefined, '4']);
    expect(ids([b('1'), b('2'), b('3', 'undo', '2'), b('4', 'undo', '3')])).toEqual(['4', undefined]);
    expect(ids([b('1'), b('2'), b('3', 'undo', '2'), b('4', 'undo', '3'), b('5', 'undo', '4')])).toEqual(['1', '5']);
  });
  it('forgets the way forward after a new change, and keeps the first name', () => {
    expect(ids([b('1'), b('2', 'undo', '1'), b('3')])).toEqual(['3', undefined]);
    expect(history([b('1'), b('2', 'undo', '1')]).redo!.label).toBe('1');
  });
  it('lists what can be taken back, latest first', () => {
    const b = (id: string, undoes?: string): Batch => ({ id, at: id, kind: undoes ? 'undo' : 'add', label: `step ${id}`, undoes });
    const ids = (l: Batch[]) => history(l).steps.map((x) => [x.id, x.label, x.kind]);
    expect(ids([b('1'), b('2'), b('3', '2')])).toEqual([['1', 'step 1', 'add']]);
    // Done again, a step is carried by its redo, which holds the moves, and still says what it was.
    expect(ids([b('1'), b('2'), b('3', '2'), b('4', '3')])).toEqual([['4', 'step 2', 'add'], ['1', 'step 1', 'add']]);
  });
});

describe('clock', () => {
  it('always moves forward, even if the system clock does not', () => {
    let now = 1000;
    const c = new Clock('dev', () => now);
    const a = c.next(), b = c.next();
    now = 500;
    const d = c.next();
    expect([a, b, d]).toEqual([a, b, d].sort());
    c.see(new Clock('other', () => 9e12).next());
    expect(timeOf(c.next())).toBe(9e12);
  });
});

describe('the same cards moved on two devices', () => {
  const at = (loc: string) => keyOf(copy({ loc })), qty = (m: Move[], loc: string) => stockOf(m).get(at(loc))?.qty ?? 0;
  it('lie where their owner says', () => {
    const both = moves(put(4), { qty: 4, from: at('box'), to: at('a') }, { qty: 4, from: at('box'), to: at('b') });
    const [c] = conflicts(stockOf(both).values());
    expect([c!.missing, c!.others.map((s) => s.loc)]).toEqual([4, ['a', 'b']]);
    const after = [...both, ...moves(...settle(c!, at('b')))];
    expect([qty(after, 'box'), qty(after, 'a'), qty(after, 'b'), conflicts(stockOf(after).values())]).toEqual([0, 0, 4, []]);
  });
  it('are still there or not, if only one place is left', () => {
    const one = moves({ qty: 1, from: at('unsorted'), to: at('a') });
    const [c] = conflicts(stockOf(one).values());
    expect(total([...one, ...moves(...settle(c!, at('a')))])).toBe(1);
    expect(stockOf([...one, ...moves(...settle(c!, null))]).size).toBe(0);
  });
  it('are never below zero afterwards', () => fc.assert(fc.property(fc.array(anyMove, { maxLength: 12 }), fc.nat(), (d, pick) => {
    let all = moves(...d);
    for (let i = 0; i < 40; i++) { const [c] = conflicts(stockOf(all).values()); if (!c) break; all = [...all, ...moves(...settle(c, c.others[pick % (c.others.length || 1)]?.key ?? null))]; }
    expect(conflicts(stockOf(all).values())).toEqual([]);
  })));
});
