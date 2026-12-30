import { describe, expect, it } from 'vitest';
import { answers, complete, count, cuts, gives, ideas, idle, rolesOf, suggest, themesOf } from '../src/domain/doctor.ts';
import { guard } from '../src/domain/bracket.ts';
import type { Info } from '../src/domain/doctor.ts';

let n = 0;
const card = (name: string, type: string, text = '', x: Partial<Info> = {}): Info => ({ o: ++n, p: n, name, local: null, type, localType: null, text, kw: '', mana: '{1}{G}', mv: 2, ci: 16, legal: 'l', gc: false, leads: false, rank: 5000, free: 1, ...x });
const role = (text: string, type = 'Sorcery') => rolesOf({ type, text });

describe('what a card does', () => {
  it('reads the usual wordings', () => {
    expect(role('{T}: Add {G}.', 'Creature — Elf Druid')).toEqual(['ramp']);
    expect(role('Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.')).toEqual(['ramp']);
    expect(role('Draw two cards.')).toEqual(['draw']);
    expect(role('Destroy target creature.')).toEqual(['removal']);
    expect(role('Destroy all creatures.')).toEqual(['wipe']);
    expect(role('Counter target spell. Draw a card.')).toEqual(['draw', 'removal']);
    expect(role('{T}: Add {G}.', 'Land')).toEqual(['land']);
  });
  it('knows cheaper spells, sacrifice, digging and more lands', () => {
    expect(role('Blue spells you cast cost {1} less to cast.', 'Artifact')).toEqual(['ramp']);
    expect(role('You may play two additional lands on each of your turns.', 'Creature')).toEqual(['ramp']);
    expect(role('Draw cards equal to the greatest power among creatures you control.')).toEqual(['draw']);
    expect(role('Look at the top five cards of your library. Put two of them into your hand and the rest on the bottom.')).toEqual(['draw']);
    expect(role('The owner of target permanent shuffles it into their library.', 'Instant')).toEqual(['removal']);
    expect(role('Each opponent sacrifices a creature of their choice.')).toEqual(['removal']);
  });
  it('tells what a card does from what it reacts to, does to its own side, or gives away', () => {
    expect(role('Whenever you draw a card, you gain 2 life.', 'Creature')).toEqual([]);
    expect(role('Whenever a creature enters, draw a card.', 'Creature')).toEqual(['draw']);
    expect(role('Exile target creature you control, then return it to the battlefield.', 'Instant')).toEqual([]);
    expect(role("Destroy target creature you don't control.", 'Instant')).toEqual(['removal']);
    expect(role('Counter target noncreature spell. Its controller creates two Treasure tokens.', 'Instant')).toEqual(['removal']);
    expect(role('Exile all other cards revealed this way.', 'Instant')).toEqual([]);
    expect(role('This spell costs {2} less to cast if it targets a Fox.', 'Instant')).toEqual([]);
  });
  it('knows overload, chosen survivors and cards played from exile', () => {
    expect(role("Return target nonland permanent you don't control to its owner's hand.\nOverload {6}{U} (You may cast this spell for its overload cost.)", 'Instant')).toEqual(['wipe', 'removal']);
    expect(role('Put all creatures on the bottom of their owners’ libraries.')).toEqual(['wipe']);
    expect(role('Put X -1/-1 counters on each creature.')).toEqual(['wipe']);
    expect(role('Each player chooses a creature or planeswalker they control, then sacrifices the rest.')).toEqual(['wipe']);
    expect(role('Exile the top two cards of your library. Until the end of your next turn, you may play those cards.')).toEqual(['draw']);
  });
  it('does not take a land on the back for extra mana', () => {
    expect(role('Destroy target creature.\n//\n{T}: Add {B}.', 'Instant // Land')).toEqual(['removal']);
    expect(role('{T}: Add {B}.\n//\nDestroy target creature.', 'Land // Instant')).toEqual(['land']);
  });
  it('notices lands and rocks that do nothing in these colours', () => {
    const c = (text: string, type = 'Land') => ({ type, text }), tower = c("{T}: Add one mana of any color in your commander's color identity."), delta = c('{T}, Pay 1 life, Sacrifice this land: Search your library for an Island or Swamp card, put it onto the battlefield, then shuffle.');
    expect([0, 16, 17].map((ci) => idle(tower, ci))).toEqual([true, true, false]);
    expect([0, 16].map((ci) => idle({ ...tower, type: 'Artifact' }, ci))).toEqual([true, false]);
    expect([16, 2, 6].map((ci) => idle(delta, ci))).toEqual([true, false, false]);
    expect(idle(c('{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.'), 16)).toBe(false);
  });
  it('counts the colours a land gives', () => {
    const land = (text: string, type = 'Land') => gives({ type, text }, 7);
    expect([land('{T}: Add {C}.'), land('{T}: Add {W}, {U}, or {B}.'), land('{T}: Add {W} or {R}.'), land('({T}: Add {U} or {B}.)', 'Land — Island Swamp'), land('{T}: Add one mana of any color.'), land('Search your library for an Island or Forest card, put it onto the battlefield.')]).toEqual([0, 3, 1, 2, 3, 1]);
  });
  it('proposes no deck led by a Background alone', () => {
    const past = card('Past', 'Legendary Enchantment — Background', 'Commander creatures you own have flying.', { leads: true }), fox = card('Fox King', 'Legendary Creature — Fox', '', { leads: true });
    expect(ideas([past, fox], new Set()).map((x) => x.c.name)).toEqual(['Fox King']);
  });
  it('is not fooled by reminders, graveyards or plain creatures', () => {
    expect(role('Cycling {2} ({2}, Discard this card: Draw a card.)')).toEqual([]);
    expect(role('Exile target card from a graveyard.')).toEqual([]);
    expect(role('Trample', 'Creature — Bear')).toEqual([]);
  });
});

describe('advice for a deck', () => {
  const boss = card('Lys, Elf Queen', 'Legendary Creature — Elf Noble', 'Whenever another Elf you control enters, put a +1/+1 counter on it.', { leads: true });
  const pool = [boss, card('Fast Elf', 'Creature — Elf Druid', '{T}: Add {G}.', { rank: 100 }), card('Wolf Pal', 'Creature — Wolf', 'Vigilance'), card('Elf Song', 'Sorcery', 'Elves you control get +2/+2 until end of turn.'), card('Red Elf', 'Creature — Elf', '', { ci: 8 }), card('Used Elf', 'Creature — Elf', '', { free: 0 }), card('Grow', 'Instant', 'Put a +1/+1 counter on target creature.')];
  it('finds what the commander cares about', () => {
    const t = themesOf([boss], pool);
    expect(t).toEqual([{ id: 'tribe', tribe: 'Elf' }, { id: 'counters' }]);
    expect(pool.filter((c) => answers(c, t[0]!)).map((c) => c.name)).toEqual(['Lys, Elf Queen', 'Fast Elf', 'Elf Song', 'Red Elf', 'Used Elf']);
  });
  it('suggests free cards in the right colours, the best first', () => {
    expect(suggest([], [boss], pool).map((t) => t.c.name)).toEqual(['Fast Elf', 'Elf Song', 'Grow', 'Wolf Pal']);
    expect(suggest([{ c: pool[1]!, qty: 1 }], [boss], pool).map((t) => t.c.name)).not.toContain('Fast Elf');
  });
  it('fills up to exactly a hundred, with enough lands and no card twice', () => {
    const big = [boss, ...Array.from({ length: 90 }, (_, i) => card(`Spell ${i}`, 'Sorcery', i % 3 ? 'Draw a card.' : '{T}: Add {G}.')), ...Array.from({ length: 30 }, (_, i) => card(`Grove ${i}`, 'Land', '{T}: Add {G}.', { mana: '' }))];
    const out = complete([], [boss], big), at = new Map(big.map((c) => [c.name, c]));
    expect(out.reduce((k, x) => k + x.qty, 0)).toBe(99);
    expect(new Set(out.map((x) => x.name)).size).toBe(out.length);
    expect(out.filter((x) => x.name !== 'Forest').every((x) => x.qty === 1)).toBe(true);
    const lands = out.filter((x) => x.name === 'Forest' || at.get(x.name)?.type === 'Land').reduce((k, x) => k + x.qty, 0);
    expect(lands).toBe(37);
    expect(count(out.flatMap((x) => (at.get(x.name) ? [{ c: at.get(x.name)!, qty: x.qty }] : []))).ramp).toBeGreaterThanOrEqual(10);
  });
  it('leaves no cheap rock behind that everybody plays, and reads "non-Elf" as what it says', () => {
    const rock = (name: string, rank: number) => ({ c: card(name, 'Artifact', '{T}: Add {C}{C}.', { ci: 0, mana: '{1}', mv: 1, rank }), qty: 1 }), list = [rock('Best Ring', 1), ...Array.from({ length: 20 }, (_, i) => rock(`Rock ${i}`, 3000))];
    expect(cuts(list, [boss], pool).map((x) => x.c.name)).not.toContain('Best Ring');
    expect(themesOf([card('Duke', 'Legendary Creature — Noble', 'Whenever you cast a non-Elf spell, scry 1.')], pool)).toEqual([]);
  });
  it('fills no more places than there are, and stays within its bracket', () => {
    const many = Array.from({ length: 80 }, (_, i) => card(`Song ${i}`, 'Sorcery', 'Draw a card.', { gc: i < 40, rank: i + 1 })), sum = (l: { qty: number }[]) => l.reduce((k, x) => k + x.qty, 0);
    expect(sum(complete([], [boss], many, { room: 60 }))).toBe(60);
    const calm = complete([], [boss], many, { guard: guard(2, [boss], null) });
    expect(calm.filter((x) => many.find((c) => c.name === x.name)?.gc)).toEqual([]);
    expect(complete([], [boss], many, { guard: guard(3, [boss], null) }).filter((x) => many.find((c) => c.name === x.name)?.gc)).toHaveLength(3);
  });
  it('leaves gaps rather than inventing cards', () => {
    const out = complete([], [boss], pool);
    expect(out.reduce((k, x) => k + x.qty, 0)).toBe(37 + 4);
  });
  it('ranks commanders by what supports them', () => {
    const lone = card('Zed, the Lost', 'Legendary Creature — Horror', '', { ci: 4, leads: true });
    expect(ideas([...pool, lone], new Set()).map((i) => [i.c.name, i.themed])).toEqual([['Lys, Elf Queen', 3], ['Zed, the Lost', 0]]);
    expect(ideas(pool, new Set(['Lys, Elf Queen']))).toEqual([]);
  });
});
