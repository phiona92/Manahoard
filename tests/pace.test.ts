import { describe, expect, it } from 'vitest';
import type { CatalogFile, Manifest } from '../src/data/schema.ts';
import { idKey, packHashes, packIds, unpackHashes, unpackIds } from '../src/data/schema.ts';
import { filesOf, goalOf, isNewer } from '../src/domain/pace.ts';
import type { Pace } from '../src/domain/pace.ts';

const file = (name: string, lang?: string): CatalogFile => ({ name, size: 10, sha256: '', ...(lang ? { lang } : {}) });
const at = (day: string) => `${day}T10:00:00Z`;
/** Catalogue `n`, with the patch of a later day if there is one. */
const made = (n: number, day: string, patch?: [id: string, day: string]): Manifest => ({
  schema: 5, built: at(day), source: day, core: file(`core${n}`), langs: ['de', 'fr'].map((l) => file(`${l}${n}`, l)), prices: { ...file(`prices${n}${patch?.[0] ?? ''}`), asOf: day }, ids: file(`ids${n}${patch?.[0] ?? ''}`), scan: { ...file(`scan${n}`), recipe: 2 }, decks: file(`decks${n}`), combos: file(`combos${n}`),
  ...(patch ? { patch: { built: at(patch[1]), core: file(`patch${n}${patch[0]}`), langs: ['de', 'fr'].map((l) => file(`patch-${l}${n}${patch[0]}`, l)) } } : {}),
});
const names = (m: Manifest, langs = ['de']) => filesOf(m, langs).map((f) => f.name), all = () => true;
const first = made(1, '2026-12-01'), next = made(1, '2026-12-01', ['a', '2026-12-03']), week = made(1, '2026-12-01', ['b', '2026-12-09']), base = made(2, '2026-12-29'), after = made(2, '2026-12-29', ['c', '2027-01-04']);

describe('how soon new cards are fetched', () => {
  const goal = (have: Manifest, now: Manifest, pace: Pace) => names(goalOf(have, now, pace, ['de'], all));
  it('takes a patch at once, after a week, after four, or never', () => {
    const patched = ['core1', 'de1', 'patch1a', 'patch-de1a', 'prices1a'], waiting = ['core1', 'de1', 'prices1a'];
    expect((['now', 'week', 'month', 'hand'] as const).map((p) => goal(first, next, p))).toEqual([patched, waiting, waiting, waiting]);
    expect(goal(first, week, 'week')).toContain('patch1b');
    // Counted from the last time something came, not from the catalogue.
    expect(goal(next, made(1, '2026-12-01', ['x', '2026-12-08']), 'week')).toEqual(['core1', 'de1', 'patch1a', 'patch-de1a', 'prices1x']);
    expect([isNewer(next, first), isNewer(next, next), isNewer(base, week)]).toEqual([true, false, true]);
  });
  it('takes a new catalogue in the same way', () => {
    expect((['now', 'week', 'month', 'hand'] as const).map((p) => goal(week, base, p)[0])).toEqual(['core2', 'core2', 'core1', 'core1']);
    expect(goal(first, base, 'month')[0]).toBe('core2');
  });
  it('gets new prices for the old catalogue, with what they were sorted by', () => {
    const m = goalOf(week, base, 'hand', ['de'], all);
    expect(names(m)).toEqual(['core1', 'de1', 'patch1b', 'patch-de1b', 'prices2', 'ids2']);
    expect([m.scan!.name, m.decks!.name, goalOf(week, base, 'hand', ['de'], (f) => f.name !== 'decks1').decks!.name]).toEqual(['scan1', 'decks1', 'decks2']);
    expect(names(goalOf(m, after, 'hand', ['de'], all))).toEqual(['core1', 'de1', 'patch1b', 'patch-de1b', 'prices2c', 'ids2c']);
    expect(names(goalOf(m, after, 'now', ['de'], all))).toEqual(['core2', 'de2', 'patch2c', 'patch-de2c', 'prices2c']);
  });
  it('does not wait if something old is missing, as such files are no longer online', () => {
    const lacks = (name: string) => (f: CatalogFile) => f.name !== name, hand = (have: Manifest, now: Manifest, langs: string[], here: (f: CatalogFile) => boolean) => names(goalOf(have, now, 'hand', langs, here))[0];
    expect([hand(week, base, ['de', 'fr'], lacks('fr1')), hand(week, base, ['de'], lacks('core1')), hand(week, base, ['de'], lacks('patch-de1b')), hand(week, { ...base, ids: undefined }, ['de'], all), hand(week, base, ['de'], all)]).toEqual(['core2', 'core2', 'core2', 'core2', 'core1']);
    expect(goalOf(null, next, 'hand', ['de'], all).patch).toBeDefined();
  });
  it('packs ids and fingerprints and finds them again', () => {
    const sids = ['', '7022506d-8685-41e0-bd1a-2c27c964128b', '7022506d-8685-41e0-bd1a-2c27c964128c'], found = unpackIds(packIds(sids));
    expect(sids.slice(1).map((s) => found.get(idKey(s)))).toEqual([1, 2]);
    expect([...unpackHashes(packHashes(Uint32Array.of(1, 0xffffffff, 77)))]).toEqual([1, 0xffffffff, 77]);
  });
});
