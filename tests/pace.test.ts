import { describe, expect, it } from 'vitest';
import type { CatalogFile, Manifest } from '../src/data/schema.ts';
import { idKey, packIds, unpackIds } from '../src/data/schema.ts';
import { filesOf, goalOf } from '../src/domain/pace.ts';

const file = (name: string, lang?: string): CatalogFile => ({ name, size: 10, sha256: '', ...(lang ? { lang } : {}) });
const made = (n: number, day: string): Manifest => ({ schema: 5, built: `${day}T10:00:00Z`, source: day, core: file(`core${n}`), langs: ['de', 'fr'].map((l) => file(`${l}${n}`, l)), prices: { ...file(`prices${n}`), asOf: day }, ids: file(`ids${n}`), scan: { ...file(`scan${n}`), recipe: 2 }, decks: file(`decks${n}`), combos: file(`combos${n}`) });
const old = made(1, '2026-12-01'), next = made(2, '2026-12-08'), later = made(5, '2026-12-29');
const names = (m: Manifest, langs = ['de']) => filesOf(m, langs).map((f) => f.name);
const all = (f: CatalogFile) => f.name.endsWith('1');

describe('how often the catalogue is renewed', () => {
  it('takes every new one, or waits for four weeks, or for good', () => {
    expect([goalOf(old, next, 'week', ['de'], all), goalOf(old, next, 'month', ['de'], all), goalOf(old, later, 'month', ['de'], all), goalOf(old, later, 'hand', ['de'], all)].map((m) => m.core.name)).toEqual(['core2', 'core1', 'core5', 'core1']);
    expect(goalOf(null, next, 'hand', ['de'], all).core.name).toBe('core2');
  });
  it('gets new prices for the old catalogue, with what they were sorted by', () => {
    const m = goalOf(old, next, 'month', ['de'], all);
    expect(names(m)).toEqual(['core1', 'de1', 'prices2', 'ids2']);
    expect([m.scan!.name, m.decks!.name, goalOf(old, next, 'month', ['de'], (f) => all(f) && f.name !== 'decks1').decks!.name]).toEqual(['scan1', 'decks1', 'decks2']);
    // The next day, and once the catalogue has caught up.
    const day = goalOf(m, { ...next, prices: { ...file('prices3'), asOf: 'x' } }, 'month', ['de'], all);
    expect(names(day)).toEqual(['core1', 'de1', 'prices3', 'ids2']);
    expect(names(goalOf(day, later, 'month', ['de'], all))).toEqual(['core5', 'de5', 'prices5']);
  });
  it('does not wait if something of the old one is missing, as its files are no longer online', () => {
    expect(goalOf(old, next, 'hand', ['de', 'fr'], (f) => all(f) && f.lang !== 'fr').core.name).toBe('core2');
    expect(goalOf(old, next, 'hand', ['de'], (f) => f.name !== 'core1').core.name).toBe('core2');
    expect(goalOf(old, { ...next, ids: undefined }, 'hand', ['de'], all).core.name).toBe('core2');
  });
  it('finds a print by its id again', () => {
    const sids = ['', '7022506d-8685-41e0-bd1a-2c27c964128b', '7022506d-8685-41e0-bd1a-2c27c964128c'], at = unpackIds(packIds(sids));
    expect(sids.slice(1).map((s) => at.get(idKey(s)))).toEqual([1, 2]);
  });
});
