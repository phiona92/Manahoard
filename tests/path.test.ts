import { describe, expect, it } from 'vitest';
import { enter, leave, viewKey } from '../src/domain/path.ts';
import type { View } from '../src/store.ts';

const all: View = { kind: 'all' }, places: View = { kind: 'places' }, lists: View = { kind: 'lists' }, catalog: View = { kind: 'catalog' }, scan: View = { kind: 'scan' };
const at = (id: string): View => ({ kind: 'place', id }), set = (code: string): View => ({ kind: 'catalog', set: code });
const way = (l: View[] | null) => l?.map(viewKey).join(' > ');
const walk = (phone: boolean, ...to: View[]) => to.reduce<View[]>((s, v) => enter(s, v, phone), [all]);

describe('on phones', () => {
  it('has the list of folders above everything in the collection', () => {
    expect(way(leave([all], true))).toBe('places');
    expect(way(walk(true, places, at('a')))).toBe('places > place:a');
    expect(way(leave(walk(true, places, at('a')), true))).toBe('places');
    // A folder reached without the list, as after scanning, still leads there.
    expect(way(leave([all, at('a')], true))).toBe('places');
    expect(leave([places], true)).toBeNull();
  });
  it('goes back to the list a deck was opened from', () => {
    const s = walk(true, places, lists, at('deck'));
    expect(way(s)).toBe('places > lists > place:deck');
    expect(way(leave(s, true))).toBe('places > lists');
  });
  it('keeps the folder below the catalogue', () => {
    const s = walk(true, places, at('a'), catalog, set('neo'));
    expect(way(s)).toBe('places > place:a > catalog: > catalog:neo');
    expect(way(leave(s, true))).toBe('places > place:a > catalog:');
    expect(leave(leave(s, true)!, true)).toBeNull();
  });
  it('never leaves the camera on the way', () => {
    const s = walk(true, places, at('a'), scan);
    expect(way(leave(s, true))).toBe('places > place:a');
    expect(way(enter(s, at('b'), true))).toBe('places > place:b');
    expect(way(leave([scan], true))).toBe('all');
  });
});

describe('on large screens', () => {
  it('has all cards above folders, whichever was opened last', () => {
    expect(way(walk(false, at('a'), at('b'), at('c')))).toBe('all > place:c');
    expect(way(leave(walk(false, at('a')), false))).toBe('all');
    expect(leave([all], false)).toBeNull();
  });
});

it('stays short and without repeats however one browses', () => {
  const views = [all, places, lists, catalog, scan, at('a'), at('b'), set('neo'), set('dom')];
  let s: View[] = [all], n = 7;
  for (let i = 0; i < 2000; i++) {
    n = (n * 1103515245 + 12345) % 2147483648;
    s = n % 5 === 0 ? leave(s, true) ?? s : enter(s, views[n % views.length]!, true);
    expect(new Set(s.map(viewKey)).size).toBe(s.length);
    expect(s.length).toBeLessThanOrEqual(7);
    expect(s.slice(0, -1).some((v) => v.kind === 'scan')).toBe(false);
  }
});
