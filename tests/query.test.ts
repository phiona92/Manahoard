import { describe, expect, it } from 'vitest';
import { NO_FILTERS, active, toQuery } from '../src/domain/filters.ts';
import { readNumber } from '../src/domain/number.ts';
import { dissimilar, distance, parse } from '../src/domain/query.ts';

describe('filter pane', () => {
  const f = (p: Partial<typeof NO_FILTERS>) => ({ ...NO_FILTERS, ...p });
  it('is empty when nothing is set', () => { expect(toQuery(NO_FILTERS, true)).toBe(''); expect(active(NO_FILTERS, true)).toBe(0); });
  it('says the same as the typed commands', () => {
    expect(toQuery(f({ colors: ['w', 'u'], types: ['creature', 'artifact'], text: 'draw "a" card', set: 'mh2', mvMax: '3', eurMin: '0,5' }), true)).toBe('c:wu t:"creature,artifact" o:"draw a card" set:mh2 mv<=3 eur>=0.5');
    expect(toQuery(f({ colors: ['g'], colorMode: 'identity', rarity: ['rare', 'mythic'], gameChanger: true }), false)).toBe('id:g r:"rare,mythic" is:gamechanger');
    expect(toQuery(f({ colors: ['c'], mvMin: 'x' }), false)).toBe('c:c');
  });
  it('only asks the own collection about places, languages and conditions', () => {
    const own = f({ place: 'free', lang: 'de', cond: 'NM', finish: 'foil', copies: '4' });
    expect(toQuery(own, true)).toBe('is:foil lang:de cond:NM free:yes qty>=4');
    expect([toQuery(own, false), active(own, false), active(own, true)]).toEqual(['', 0, 5]);
  });
  it('is always understood', () => {
    const all = f({ colors: ['r'], colorMode: 'exact', types: ['land', 'battle'], text: 'x', set: 'aaa', rarity: ['common', 'rare'], format: 'modern', mvMin: '1', mvMax: '2', eurMin: '1', eurMax: '2', gameChanger: true, commander: true, finish: 'etched', lang: 'ja', cond: 'PO', place: 'decks', copies: '2' });
    expect(parse(toQuery(all, true), ['de'], true).unknown).toEqual([]);
  });
});

describe('numbers', () => {
  it('reads commas, dots and thousands', () => {
    expect(['1.000', '1,000', '2,5', '2.5', '1.234,50', '1,234.5', ' 3 € ', '-1', 'drei', '', '1.2.3'].map(readNumber)).toEqual([1000, 1000, 2.5, 2.5, 1234.5, 1234.5, 3, -1, null, null, null]);
  });
  it('does not count a filter that says nothing', () => expect(active({ ...NO_FILTERS, mvMin: 'drei' }, true)).toBe(0));
});

describe('similarity', () => {
  it('counts swapped neighbours as one slip', () => {
    expect(distance('solitde', 'solitude')).toBe(1);
    expect(distance('blot', 'bolt')).toBe(1);
  });
  it('ignores accents and case and accepts half a name', () => {
    expect(dissimilar('todlicher stoss', 'Tödlicher Stoß')).toBe(0);
    expect(dissimilar('zimone', 'Zimone, Quandrix Prodigy')).toBeLessThan(0.1);
  });
});
