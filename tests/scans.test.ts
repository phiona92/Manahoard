import { describe, expect, it } from 'vitest';
import { choose, priceOf, fitFinish, startFinish, sumUp, tierOf } from '../src/domain/scans.ts';
import type { ScanItem } from '../src/domain/scans.ts';
import { Steady } from '../src/domain/steady.ts';

const print = (set: string, cn = '1') => ({ set, cn, sid: '', eur: 1, eurFoil: 5, flags: 3 });
const item = (x: Partial<ScanItem> = {}): ScanItem => ({ at: 0, name: 'Fox', local: null, set: 'aaa', cn: '1', sid: '', eur: 1, eurFoil: 5, lang: 'en', finish: 'nonfoil', cond: 'NM', qty: 1, open: false, ...x });

describe('fanfare', () => {
  it('goes by the price of the version at hand', () => {
    const at = (finish: ScanItem['finish'], eur: number | null, eurFoil: number | null = null) => tierOf({ finish, eur, eurFoil });
    expect([at('nonfoil', 0.3), at('nonfoil', 1), at('nonfoil', 1.01), at('nonfoil', 10), at('nonfoil', 10.01)]).toEqual([1, 1, 2, 2, 3]);
    expect([at('foil', 0.3, 12), at('nonfoil', 0.3, 12), at('nonfoil', null, 12), at('foil', 12)]).toEqual([3, 1, 1, 1]);
  });
});

describe('choosing a printing', () => {
  it('is settled if there is only one, or only one in the fixed set', () => {
    expect(choose([print('aaa')], null, [])).toMatchObject({ print: { set: 'aaa' }, open: false });
    expect(choose([print('aaa'), print('bbb')], 'bbb', [])).toMatchObject({ print: { set: 'bbb' }, open: false });
  });
  it('bets on the set most cards come from, but keeps asking', () => {
    expect(choose([print('aaa'), print('bbb')], null, [item({ set: 'bbb' }), item({ set: 'bbb' }), item()])).toMatchObject({ print: { set: 'bbb' }, open: true });
  });
  it('does not learn from its own guesses, and ignores a fixed set the card is not in', () => {
    expect(choose([print('aaa'), print('bbb')], 'ccc', [item({ set: 'bbb', open: true })])).toMatchObject({ print: { set: 'aaa' }, open: true });
  });
  it('starts with a version that exists', () => {
    expect([startFinish(3, false), startFinish(3, true), startFinish(1, true), startFinish(2, false), startFinish(4, false)]).toEqual(['nonfoil', 'foil', 'nonfoil', 'foil', 'etched']);
  });
  it('adds up the pile', () => {
    expect(sumUp([item({ qty: 3 }), item({ finish: 'foil', open: true }), item({ finish: 'etched' })])).toEqual({ cards: 5, open: 1, value: 8 });
    expect(priceOf(item({ finish: 'foil' }))).toBe(5);
  });
});

describe('the same card twice', () => {
  const s = new Steady(), quad = [] as never, a = { look: 1, sure: true, quad }, b = { look: 2, sure: true, quad }, gone = { look: null, sure: false, quad: null };
  const run = (...x: (typeof a | typeof gone)[]) => x.map((y) => s.see(y, (l) => l)).at(-1);
  it('is reported, so that nobody counts a passing hand as a new card', () => {
    expect([run(a, a), s.repeat]).toEqual([true, false]);
    s.next();
    expect([run(gone, gone, gone, gone, a, a), s.repeat]).toEqual([true, true]);
    s.next();
    expect([run(b, b), s.repeat]).toEqual([true, false]);
    s.next();
    expect([run(a, a), s.repeat]).toEqual([true, false]);
  });
});

it('gives another printing only a version it was printed in', () => {
  // Regular 1, foil 2, etched 4.
  expect([fitFinish(1, 'foil'), fitFinish(2, 'nonfoil'), fitFinish(3, 'foil'), fitFinish(3, 'etched'), fitFinish(4, 'nonfoil')]).toEqual(['nonfoil', 'foil', 'foil', 'foil', 'etched']);
});
