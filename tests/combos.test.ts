import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { condense, itemsOf, unpacked } from '../pipeline/combos.ts';
import type { RawCombo } from '../pipeline/combos.ts';
import { bracketOf, deniesLands, givesTurns, guard } from '../src/domain/bracket.ts';
import { findCombos, isPair, outcomeOf, pairsIn, withNames } from '../src/domain/combos.ts';
import type { Combo } from '../src/domain/combos.ts';

const raw = (id: string, cards: string[], x: Partial<RawCombo> & { lead?: string; need?: string; out?: string } = {}): RawCombo => ({ id, status: 'OK', popularity: 500, legalities: { commander: true }, uses: cards.map((name) => ({ card: { name, oracleId: `id-${name}` }, quantity: 1, mustBeCommander: x.lead === name })), requires: x.need ? [{ template: { name: x.need } }] : [], produces: [{ feature: { name: x.out ?? 'Infinite damage', status: 'S' } }, { feature: { name: 'Infinite death triggers', status: 'H' } }], ...x });
async function* each<T>(l: T[]) { yield* l; }
const colors: Record<string, number> = { Ring: 0, Lamp: 0, Imp: 4, Fox: 1, Boss: 1, Owl: 2 };
const known = (id: string) => { const name = id.slice(3); return name in colors ? { name, ci: colors[name]! } : undefined; };
const made = () => condense(each([raw('1', ['Ring', 'Lamp'], { popularity: 100 }), raw('2', ['Ring', 'Imp', 'Fox']), raw('3', ['Boss', 'Ring', 'Owl'], { lead: 'Boss', out: 'Win the game' }), raw('4', ['Lamp', 'Fox'], { need: 'Haste Enabler', popularity: 90 }),
  raw('5', ['Ring', 'Unknown']), raw('6', ['Ring', 'Fox'], { status: 'E' }), raw('7', ['Ring', 'Fox', 'Owl'], { popularity: 3 }), raw('8', ['Fox', 'Owl'], { popularity: 3, out: 'Infinite turns' }), raw('9', ['Fox', 'Lamp'], { produces: [{ feature: { name: 'Infinite death triggers', status: 'H' } }] })]), known, 'now');
const book = async () => (await made()).book;

describe('reading the file of combos', () => {
  it('takes it apart wherever the pieces are cut', async () => {
    const text = JSON.stringify({ timestamp: 'x', version: '1 "variants" {', variants: [{ a: 'br{ace', b: { c: '"quoted\\" }' } }, { a: 'ü' }, { a: [1, { z: ']' }] }], aliases: [{ a: 'no' }] }), all = Buffer.from(text.replace('1 \\"variants\\" {', '1')), want = [{ a: 'br{ace', b: { c: '"quoted\\" }' } }, { a: 'ü' }, { a: [1, { z: ']' }] }];
    for (const size of [1, 2, 7, 50, 1000]) {
      const parts = Array.from({ length: Math.ceil(all.length / size) }, (_, i) => all.subarray(i * size, (i + 1) * size)), got = [];
      for await (const x of itemsOf(each(parts), 'variants')) got.push(x);
      expect(got).toEqual(want);
    }
  });
  it('reads it packed or not', async () => {
    const text = Buffer.from('{"variants":[{"a":1}]}'), read = async (b: Uint8Array) => { const got = []; for await (const x of itemsOf(unpacked(each([b.subarray(0, 5), b.subarray(5)])), 'variants')) got.push(x); return got; };
    expect([await read(text), await read(gzipSync(text))]).toEqual([[{ a: 1 }], [{ a: 1 }]]);
  });
  it('keeps what a Commander deck can use, the most played first', async () => {
    const b = await book();
    // Endless triggers count for two cards alone.
    expect(b.combos.map((c) => c[0])).toEqual(['2', '3', '9', '1', '4', '8']);
    expect(b.needs).toEqual(['Haste Enabler']);
  });
  it('keeps how each of them works, card by card', async () => {
    const x = raw('1', ['Ring', 'Lamp'], { description: 'Tap Ring. \n\nRepeat.', easyPrerequisites: '', notablePrerequisites: 'Lamp is lit.', manaNeeded: '{1}{U} ' });
    x.uses[0]!.zoneLocations = ['B'];
    Object.assign(x.uses[1]!, { zoneLocations: ['H', 'G'], battlefieldCardState: 'with "Red" chosen' });
    const { book: b, guide } = await condense(each([x, raw('9', ['Ring', 'Unknown'])]), known, 'now');
    expect(guide).toEqual({ 1: ['Tap Ring.\nRepeat.', 'Lamp is lit.\nLamp with "Red" chosen.', '{1}{U}', ['B', 'HG']] });
    expect(Object.keys((await made()).guide).sort()).toEqual((await book()).combos.map((c) => c[0]).sort());
    expect(b.combos).toHaveLength(1);
  });
  it('names the cards in the steps as the pictures do', () => {
    const local = (n: string) => ({ 'Vito, Thorn of the Dusk Rose': 'Vito, Dorn der Abendrose', 'Fire // Ice': 'Feuer // Eis' })[n] ?? n, say = (x: string, ...c: string[]) => withNames(x, c, local).map((p) => (p.card ? `[${p.text}]` : p.text)).join('');
    expect(say('Vito triggers. Cast Vito, Thorn of the Dusk Rose.', 'Vito, Thorn of the Dusk Rose')).toBe('[Vito] triggers. Cast [Vito, Dorn der Abendrose].');
    expect(say("Cast Fire, not Firefly. Fire's copy.", 'Fire // Ice')).toBe("Cast [Feuer], not Firefly. [Feuer]'s copy.");
    expect(say('Nothing here.', 'What? (No.)')).toBe('Nothing here.');
  });
  it('sorts results into a few kinds', () => {
    expect(['Win the game', 'Each opponent loses the game', 'Infinite turns', 'Near-infinite lifeloss', 'Infinite mill', 'Infinite self-mill', 'Infinite Treasure tokens', 'Infinite mana lands you control can produce', 'Infinite card draw', 'Infinite creature tokens with haste', 'Infinite combat phases', 'Infinite lifegain', 'Infinite storm count'].map(outcomeOf)).toEqual(['win', 'win', 'turns', 'damage', 'mill', 'loop', 'mana', 'mana', 'draw', 'tokens', 'combat', 'life', 'loop']);
    expect(['Lock', 'Mass Land Denial', 'Infinite creature ETB', 'Put all creature cards from your library onto the battlefield'].map(outcomeOf)).toEqual(['lock', 'lands', 'loop', 'other']);
  });
  it('passes on how the site rates two cards', async () => {
    const { book: b } = await condense(each([raw('1', ['Ring', 'Lamp'], { bracket: 1 }), raw('2', ['Ring', 'Imp', 'Fox'], { bracket: 4 }), raw('3', ['Ring', 'Owl'], { bracket: 5 }), raw('4', ['Fox', 'Owl'])]), known, 'now');
    expect(b.combos.map((c) => c[5])).toEqual([1, undefined, 5, undefined]);
    expect([...pairsIn(b)].map(([a, l]) => [a, ...l.map((x) => `${x.other} ${x.bracket}`)])).toEqual([['Ring', 'Owl 5'], ['Owl', 'Ring 5', 'Fox 4'], ['Fox', 'Owl 4']]);
  });
});

describe('combos in a deck', () => {
  it('finds whole ones and cards that are only one step away, within the colours', async () => {
    const f = findCombos(await book(), new Set(['Boss', 'Ring', 'Lamp']), new Set(['Boss']), 1 | 2);
    expect(f.whole.map((c) => [c.id, c.outcomes])).toEqual([['1', ['damage']]]);
    // Two cards are missing for the second, and the third card of it would not be allowed either.
    expect(f.near.map((n) => [n.name, n.combos.map((c) => c.id)])).toEqual([['Owl', ['3']], ['Fox', ['9', '4']]]);
    expect(f.near[1]!.combos[1]!.needs).toEqual(['Haste Enabler']);
  });
  it('asks for the right commander', async () => {
    const f = findCombos(await book(), new Set(['Boss', 'Ring', 'Owl']), new Set(['Fox']), 31);
    expect(f.whole).toEqual([]);
    expect(f.near.map((n) => n.name)).toEqual(['Lamp', 'Fox']);
  });
});

describe('the lowest bracket', () => {
  const card = (name: string, x: { gc?: boolean; denies?: boolean; turns?: boolean } = {}) => ({ name, gc: false, denies: false, turns: false, ...x }), gc = (n: number) => Array.from({ length: n }, (_, i) => card(`Changer ${i}`, { gc: true }));
  const pair: Combo = { id: '1', cards: ['A', 'B'], outcomes: ['damage'], needs: [] };
  const say = (deck: ReturnType<typeof card>[], combos: Combo[] = []) => { const b = bracketOf(deck, combos); return [b.least, ...b.hints.map((h) => `${h.kind} ${h.bracket}`)]; };
  it('follows the numbers of December 2026', () => {
    expect([say([card('Sol Ring')]), say(gc(3)), say(gc(4)), say(gc(6)), say(gc(7))]).toEqual([[1], [3, 'changers 3'], [4, 'changers 4'], [4, 'changers 4'], [5, 'changers 5']]);
    expect(say([card('Mox Opal', { gc: true })])).toEqual([4, 'fast 4', 'changers 3']);
    expect(say(['Mox Opal', 'Mox Amber', 'Mana Vault', 'Ancient Tomb'].map((n) => card(n, { gc: true })))[0]).toBe(5);
  });
  it('counts combos of two cards, more than one extra turn, and locked lands', () => {
    expect([isPair(pair), isPair({ ...pair, needs: ['Haste Enabler'] })]).toEqual([true, false]);
    expect([say([], [pair]), say([], [{ ...pair, cards: ['A', 'B', 'C'] }])]).toEqual([[4, 'combo 4'], [1]]);
    expect([say([card('Warp', { turns: true })]), say([card('Warp', { turns: true }), card('Walk', { turns: true })])]).toEqual([[1], [4, 'turns 4']]);
    expect(say([card('Geddon', { denies: true }), ...gc(1)])).toEqual([5, 'denial 5', 'changers 3']);
  });
  it('judges a pair as the site does, and only asks where something else has to be there', () => {
    expect([1, 3, 4, 5].map((bracket) => say([], [{ ...pair, bracket }]))).toEqual([[1, 'maybe 0'], [3, 'late 3'], [4, 'combo 4'], [4, 'combo 4']]);
    expect(say([], [{ ...pair, bracket: 5, outcomes: ['lock', 'lands'] }])).toEqual([5, 'denial 5']);
  });
  it('keeps a deck within the bracket it is meant for', () => {
    const c = (name: string, gc = false, text = '') => ({ name, gc, text }), pairs = new Map([['A', [{ other: 'B', bracket: 4 }]], ['B', [{ other: 'A', bracket: 4 }]]]);
    const two = guard(2, [c('A')], pairs), three = guard(3, [c('G1', true), c('G2', true)], pairs), four = guard(4, [c('A')], pairs);
    expect([two.ok(c('X')), two.ok(c('X', true)), two.ok(c('B')), four.ok(c('B')), four.ok(c('Geddon', false, 'Destroy all lands.'))]).toEqual([true, false, false, true, false]);
    expect([three.ok(c('G3', true)), three.ok(c('Mana Vault', true))]).toEqual([true, false]);
    three.add(c('G3', true)); three.add(c('A')); three.add(c('Walk', false, 'Take an extra turn after this one.'));
    expect([three.ok(c('G4', true)), three.ok(c('B')), three.ok(c('Warp', false, 'Take an extra turn after this one.'))]).toEqual([false, false, false]);
  });
  it('recognises such cards by their text, without false alarm', () => {
    expect(['Destroy all lands.', 'Nonbasic lands are Mountains.', 'Destroy all artifacts, creatures, and lands. They can’t be regenerated.', "Players can't untap more than one land during their untap steps.", "Nonbasic lands don't untap during their controllers' untap steps.", 'Return all lands to their owners\' hands.', 'Each player sacrifices four lands.'].map(deniesLands)).toEqual(Array(7).fill(true));
    expect(['Destroy all nonland permanents.', 'Destroy all other permanents except for lands and tokens.', 'All lands are 1/1 creatures that are still lands.', 'Return all land cards from your graveyard to the battlefield.', 'Destroy target land.', 'Each land is a Swamp in addition to its other land types.', 'Exile all creatures. Search your library for basic lands.', 'Destroy all nonbasic lands. For each land destroyed this way, its controller may search their library for a basic land card.', '−15: Exile all other permanents.', 'Each player chooses six lands they control, then sacrifices the rest.'].map(deniesLands)).toEqual(Array(10).fill(false));
    expect(['Take an extra turn after this one.', 'Target player takes an extra turn after this one.', 'After that turn, that player takes an extra turn.'].map(givesTurns)).toEqual([true, true, false]);
  });
});
