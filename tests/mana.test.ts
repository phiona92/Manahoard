import { describe, expect, it } from 'vitest';
import { cuts } from '../src/domain/doctor.ts';
import type { Info } from '../src/domain/doctor.ts';
import { ENOUGH, chance, manaOf, pipsOf } from '../src/domain/mana.ts';
import { bottom, deal, draw, keep, owed } from '../src/domain/mulligan.ts';

let n = 0;
const card = (name: string, type: string, mana: string, mv: number, x: Partial<Info> = {}): Info => ({ o: ++n, p: n, name, local: null, type, localType: null, text: '', kw: '', mana, mv, ci: 3, legal: 'l', gc: false, leads: false, rank: 3000, free: 1, ...x });
const boss = card('Boss', 'Legendary Creature — Fox', '{W}{U}', 2, { leads: true }), plains = card('Plains', 'Basic Land — Plains', '', 0, { ci: 1 }), island = card('Island', 'Basic Land — Island', '', 0, { ci: 2 });

describe('colours of mana', () => {
  it('gives the odds as counted by drawing', () => {
    // Drawn for real a great many times, with a generator that always starts the same.
    let seed = 7;
    const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
    let able = 0, good = 0;
    for (let i = 0; i < 60_000; i++) { const deck = Array.from<unknown, number>({ length: 99 }, (_, k) => (k < 18 ? 2 : k < 37 ? 1 : 0)); let lands = 0, right = 0; for (let k = 0; k < 10; k++) { const j = k + Math.floor(random() * (99 - k)); [deck[k], deck[j]] = [deck[j]!, deck[k]!]; if (deck[k]) lands++; if (deck[k] === 2) right++; } if (lands >= 3) { able++; if (right >= 2) good++; } }
    expect(chance(99, 37, 18, 2, 3)).toBeCloseTo(good / able, 1.7);
    expect(chance(99, 37, 37, 3, 3)).toBeCloseTo(1, 9);
    expect(chance(99, 37, 0, 1, 1)).toBe(0);
  });
  it('counts only symbols that need this very colour', () => {
    expect(pipsOf('{2}{W}{W/U}{U/P} // {B}{B}')).toEqual([1, 0, 0, 0, 0]);
  });
  it('names the hardest card and shares basic lands better', () => {
    const list = [{ c: plains, qty: 30 }, { c: island, qty: 7 }, { c: card('Tide', 'Sorcery', '{1}{U}{U}', 3), qty: 1 }, { c: card('Knight', 'Creature', '{W}', 1), qty: 1 }, { c: card('Stone', 'Artifact', '{2}', 2, { text: '{T}: Add {W} or {U}.' }), qty: 60 }];
    const m = manaOf(list, [boss]), blue = m.needs.find((x) => x.color === 1)!;
    expect(blue).toMatchObject({ lands: 7, others: 60, worst: { c: { name: 'Tide' }, pips: 2 } });
    expect(blue.enough).toBeGreaterThan(15);
    expect([...m.basics!.values()].reduce((a, b) => a + b, 0)).toBe(37);
    const after = manaOf(list.map((x) => (m.basics!.has(x.c.name) ? { ...x, qty: m.basics!.get(x.c.name)! } : x)), [boss]);
    expect(Math.min(...after.needs.map((x) => x.worst!.chance))).toBeGreaterThan(Math.min(...m.needs.map((x) => x.worst!.chance)));
    expect(after.needs.reduce((k, x) => k + x.stuck, 0)).toBeLessThan(m.needs.reduce((k, x) => k + x.stuck, 0));
  });
  it('is content with a deck of one colour', () => {
    const m = manaOf([{ c: plains, qty: 37 }, { c: card('Knight', 'Creature', '{W}{W}', 2, { ci: 1 }), qty: 62 }], [card('Mono', 'Legendary Creature', '{W}', 1, { ci: 1 })]);
    expect(m).toMatchObject({ basics: null, needs: [{ stuck: 0 }] });
    expect(m.needs[0]!.worst!.chance).toBeGreaterThan(ENOUGH);
  });
});

describe('what a deck can do without', () => {
  const lead = card('Lys', 'Legendary Creature — Elf', '{G}', 1, { ci: 16, text: 'Other Elf creatures you control get +1/+1.' });
  const elf = card('Good Elf', 'Creature — Elf', '{G}', 1, { ci: 16, rank: 100 }), odd = card('Odd Whale', 'Creature — Whale', '{6}{G}', 7, { ci: 16, rank: 20_000 }), draws = (i: number) => card(`Insight ${i}`, 'Sorcery', '{G}', 1, { ci: 16, text: 'Draw two cards.' });
  it('starts with what fits least and says why', () => {
    const [first] = cuts([{ c: elf, qty: 1 }, { c: odd, qty: 1 }], [lead], [elf]);
    expect(first).toMatchObject({ c: { name: 'Odd Whale' }, reasons: [{ why: 'plan' }, { why: 'costly' }, { why: 'rare' }] });
    expect(cuts([{ c: elf, qty: 1 }], [lead], [elf])).toEqual([]);
  });
  it('protects what a deck has too little of, and names what it has too much of', () => {
    const few = Array.from({ length: 5 }, (_, i) => ({ c: draws(i), qty: 1 })), many = Array.from({ length: 20 }, (_, i) => ({ c: draws(i + 9), qty: 1 }));
    expect(cuts(few, [lead], [elf])).toEqual([]);
    expect(cuts(many, [lead], [elf])[0]!.reasons).toEqual([{ why: 'plan' }, { why: 'much', role: 'draw' }]);
  });
  it('mentions lands only if there are too many or they do nothing', () => {
    const forest = card('Forest', 'Basic Land — Forest', '', 0, { ci: 16 }), delta = card('Delta', 'Land', '', 0, { ci: 0, text: 'Search your library for an Island or Swamp card.' });
    expect(cuts([{ c: forest, qty: 37 }, { c: delta, qty: 1 }], [lead], []).map((x) => [x.c.name, x.reasons[0]!.why])).toEqual([['Delta', 'idle']]);
    expect(cuts([{ c: forest, qty: 45 }], [lead], []).map((x) => x.reasons[0]!.why)).toEqual(['much']);
  });
});

describe('opening hands', () => {
  const deck = Array.from({ length: 20 }, (_, i) => `c${i}`);
  it('makes the first mulligan free with several players only', () => {
    expect([0, 1, 2, 3].map((m) => [owed(deal(deck, m), true), owed(deal(deck, m), false)])).toEqual([[0, 0], [0, 1], [1, 2], [2, 3]]);
    expect([keep(deal(deck), false).phase, keep(deal(deck, 1), true).phase, keep(deal(deck, 2), true).phase]).toEqual(['play', 'play', 'bottom']);
  });
  it('puts the chosen cards under the deck and draws from the top', () => {
    const t = bottom(keep(deal(deck, 2), false), [0, 3]);
    expect(t.hand.map((i) => t.deck[i])).toEqual(['c1', 'c2', 'c4', 'c5', 'c6']);
    expect(t.deck.slice(-2)).toEqual(['c0', 'c3']);
    const next = draw(t);
    expect([next.turn, next.deck[next.hand.at(-1)!]]).toEqual([1, 'c7']);
    expect(Array.from({ length: 30 }).reduce<typeof t>((x) => draw(x), t).hand).toHaveLength(20);
  });
});
