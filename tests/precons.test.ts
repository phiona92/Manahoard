import { describe, expect, it } from 'vitest';
import { precons } from '../pipeline/precons.ts';
import type { Known, RawCard, RawDeck } from '../pipeline/precons.ts';
import type { Stack } from '../src/domain/stock.ts';
import { FLAG } from '../src/data/schema.ts';
import { read } from '../src/domain/import.ts';
import { cameIn, countOwn, findPrecons, isFirstHand, ownedOf } from '../src/domain/precons.ts';

const W = 1, G = 16;
const known: Record<string, Known> = {
  'aaa/1': { name: 'Den Mother', type: 'Legendary Creature — Fox', flags: FLAG.etched, colors: G, ci: W | G },
  'aaa/2': { name: 'Dawn // Dusk', type: 'Instant', flags: FLAG.nonfoil | FLAG.foil, colors: W, ci: W },
  'aaa/3': { name: 'Forest', type: 'Basic Land — Forest', flags: FLAG.nonfoil, colors: 0, ci: G },
};
const find = (set: string, cn: string) => known[`${set}/${cn}`];
const card = (number: string, count: number, foil = false): RawCard => ({ name: 'x', set_code: 'aaa', number, count, foil });
const deck = (x: Partial<RawDeck> = {}): RawDeck => ({ name: 'Fox Den', type: 'Commander Deck', set_name: 'First Set', release_date: '2024-05-01', source: 'https://magic.wizards.com/x', commander: [card('1', 1, true)], cards: [card('2a', 1, true), card('3', 98)], sideboard: [], ...x });

describe('precons', () => {
  it('come back from their text with board, printing and finish', () => {
    const { decks, dropped } = precons([deck()], find);
    expect(dropped).toEqual([]);
    expect(decks[0]).toMatchObject({ name: 'Fox Den', colors: 'WG', set: 'First Set' });
    expect(read(decks[0]!.list).rows.map((r) => [r.qty, r.name, r.set, r.cn, r.finish, r.board])).toEqual([[1, 'Den Mother', 'aaa', '1', 'etched', 'commander'], [1, 'Dawn // Dusk', 'aaa', '2', 'foil', 'main'], [98, 'Forest', 'aaa', '3', 'nonfoil', 'main']]);
  });
  it('tell how much of them is owned, and how much of that is free', () => {
    const p = precons([deck()], find).decks[0]!, s = (name: string, loc: string, qty = 1, traits: string[] = []) => ({ key: `${name}${loc}`, name, loc, qty, traits }) as unknown as Stack;
    const own = countOwn([s('Den Mother', 'd'), s('Dawn // Dusk', 'box'), s('Dawn // Dusk', 'box2', 1, ['proxy']), s('Forest', 'box', 10)], new Map([['d', { kind: 'deck' as const }], ['box', { kind: 'box' as const }]]), new Map([['Forestbox', [{ qty: 4 }]]]));
    expect(ownedOf(p, own, false)).toEqual({ of: 100, have: 12, free: 7 });
    expect(ownedOf(p, own, true)).toEqual({ of: 2, have: 2, free: 1 });
  });
  it('are left out if a card is unknown, the count is off or nobody leads', () => {
    expect(precons([deck({ cards: [card('9', 99)] }), deck({ cards: [card('3', 98)] }), deck({ commander: [], cards: [card('3', 100)] })], find)).toMatchObject({ decks: [], dropped: [{}, {}, {}].map(() => 'Fox Den (First Set)') });
  });
  it('are whole decks only, newest first', () => {
    const sixty = { commander: [], cards: [card('2', 4), card('3', 56)], sideboard: [card('2', 1)] };
    const { decks, dropped } = precons([deck({ type: 'Jumpstart' }), deck({ type: 'Theme Deck', name: 'Small', commander: [], cards: [card('3', 20)] }), deck({ type: 'Theme Deck', name: 'Old', release_date: '1999-01-01', ...sixty }), deck()], find);
    expect(decks.map((d) => [d.name, d.colors])).toEqual([['Fox Den', 'WG'], ['Old', 'W']]);
    expect(dropped).toEqual([]);
    expect(read(decks[1]!.list).rows.at(-1)).toMatchObject({ board: 'side', qty: 1 });
  });
  it('are found by any mix of name, set, year and translated commander', () => {
    const { decks } = precons([deck(), deck({ name: 'Other', release_date: '2020-01-01' })], find);
    const names = (q: string) => findPrecons(decks, q, () => 'Baumutter').map((d) => d.name);
    expect([names(''), names('fox 2024'), names('first 2020'), names('baumutter other'), names('mutter')]).toEqual([['Fox Den', 'Other'], ['Fox Den'], ['Other'], ['Other'], []]);
  });
  it('know the languages they came in, under the codes of the catalogue', () => {
    const [p] = precons([deck({ languages: ['cs', 'de', 'en', 'jp', 'sp'] })], find).decks, [q] = precons([deck()], find).decks;
    expect(p!.langs).toEqual(['zhs', 'de', 'en', 'ja', 'es']);
    expect([cameIn(p!, 'de'), cameIn(p!, 'fr'), cameIn(q!, 'fr'), cameIn(null, 'fr')]).toEqual([true, false, true, true]);
  });
  it('say whether the list is from Wizards', () => {
    expect(['https://magic.wizards.com/a', 'http://www.wizards.com/a', 'https://mtg.wiki/a', 'https://notwizards.com', ''].map(isFirstHand)).toEqual([true, true, false, false, false]);
  });
});
