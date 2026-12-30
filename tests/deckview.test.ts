import { describe, expect, it } from 'vitest';
import type { Board, Facts, Row } from '../src/domain/decks.ts';
import { arrange, mainRole, stateOf } from '../src/domain/deckview.ts';
import type { DeckSort, Grouping } from '../src/domain/deckview.ts';

const row = (name: string, x: Partial<Row> = {}, qty = 1, board: Board = 'main'): Row => ({ slot: { id: `${board}|${name}`, deck: 'd', name, qty, board, at: '' }, here: 0, lies: [], basic: 0, pulls: [], busy: [], missing: 0, ...x });
const fact = (name: string, type: string, mv: number, x: Partial<Facts> = {}) => [name, { name, local: null, type, mv, colors: 0, roles: [], eur: null, ...x }] as unknown as [string, Facts];
const facts = new Map([
  fact('Boss', 'Legendary Creature — Fox', 4, { colors: 16 }), fact('Owl', 'Creature — Bird', 2, { colors: 2, roles: ['draw'], eur: 3 }), fact('Fox', 'Creature — Fox', 9, { colors: 24, local: 'Ein Fuchs' }),
  fact('Boom', 'Sorcery', 4, { colors: 1, roles: ['removal', 'wipe'], eur: 1 }), fact('Ring', 'Artifact', 1, { roles: ['ramp'], eur: 2 }), fact('Grove', 'Land', 0, { roles: ['land'] }), fact('Shed', 'Artifact Land', 0, { roles: ['land'] }),
]);
const rows = [row('Boss', {}, 1, 'commander'), row('Owl'), row('Fox'), row('Boom'), row('Ring', {}, 2), row('Grove', {}, 8), row('Shed'), row('Nobody knows'), row('Owl', {}, 1, 'maybe')];
const show = (group: Grouping, by: DeckSort = 'name', desc = false) => Object.fromEntries(arrange(rows, facts, { group, order: { by, desc } }).map((p) => [p.id, p.rows.map((r) => r.slot.name)]));
const ids = (group: Grouping) => arrange(rows, facts, { group, order: { by: 'name', desc: false } }).map((p) => p.id);

describe('the list of a deck', () => {
  it('keeps commanders first and the maybeboard last, however it is grouped', () => {
    for (const g of ['role', 'type', 'mv', 'color', 'state', 'none'] as const) {
      const parts = arrange(rows, facts, { group: g, order: { by: 'name', desc: false } });
      expect(parts[0]!.id).toBe('commander');
      expect(parts.at(-1)!.id).toBe('maybe');
      expect(parts.reduce((n, p) => n + p.qty, 0)).toBe(17);
    }
  });
  it('groups by what cards do, and by type where that says nothing', () => {
    expect(show('role')).toEqual({ commander: ['Boss'], ramp: ['Ring'], draw: ['Owl'], wipe: ['Boom'], creatures: ['Fox'], lands: ['Grove', 'Shed'], others: ['Nobody knows'], maybe: ['Owl'] });
    expect(mainRole(['ramp', 'draw'])).toBe('ramp');
    expect(mainRole([])).toBeUndefined();
  });
  it('puts a card where the user wants it, and own categories first', () => {
    const tagged = [row('Boss', {}, 1, 'commander'), row('Owl', { slot: { ...row('Owl').slot, tag: 'role:ramp' } }), row('Ring', { slot: { ...row('Ring').slot, tag: 'Fun' } }), row('Boom')];
    expect(arrange(tagged, facts, { group: 'role', order: { by: 'name', desc: false } }).map((p) => [p.id, p.rows.map((r) => r.slot.name)])).toEqual([['commander', ['Boss']], ['own:Fun', ['Ring']], ['ramp', ['Owl']], ['wipe', ['Boom']]]);
  });
  it('groups by mana value and colour, with lands on their own', () => {
    expect(ids('mv')).toEqual(['commander', '1', '2', '4', '7', 'lands', 'others', 'maybe']);
    expect(ids('color')).toEqual(['commander', 'W', 'U', 'multi', 'none', 'lands', 'others', 'maybe']);
  });
  it('sorts by the name shown, and leaves what has no value at the end either way round', () => {
    expect(show('type').creatures).toEqual(['Fox', 'Owl']);
    expect(show('none', 'price', true).main!.slice(0, 3)).toEqual(['Owl', 'Ring', 'Boom']);
    expect(show('none', 'price').main!.slice(0, 3)).toEqual(['Boom', 'Ring', 'Owl']);
    expect(show('none', 'mv', true).main!.slice(0, 4)).toEqual(['Fox', 'Boom', 'Owl', 'Ring']);
  });
  it('counts copies in averages and sums, lands aside', () => {
    const main = arrange(rows, facts, { group: 'none', order: { by: 'name', desc: false } })[1]!;
    expect(main).toMatchObject({ qty: 15, eur: 8 });
    expect(main.mv).toBeCloseTo((2 + 9 + 4 + 2 * 1) / 5);
  });
  it('says the worst about a line of which only some copies are there', () => {
    expect(stateOf(row('Ring', { here: 1, basic: 1 }, 2))).toBe('here');
    expect(stateOf(row('Ring', { here: 1, busy: [{ loc: 'x', qty: 1 }] }, 2))).toBe('busy');
    expect(stateOf(row('Ring', { busy: [{ loc: 'x', qty: 1 }], missing: 1 }, 2))).toBe('missing');
    expect(stateOf(row('Ring'))).toBe('free');
  });
});
