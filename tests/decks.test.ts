import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { allocate, canShare, checkCommander, checkFormat, curve, deckText, formatOf, groupOf, isBasic, printOf, rowsOf, sharing, slot, unlisted } from '../src/domain/decks.ts';
import type { Board, Facts, Format, Slot } from '../src/domain/decks.ts';
import { deckSlots, readList } from '../src/domain/import.ts';
import { UNSORTED, stockOf } from '../src/domain/stock.ts';
import type { Location } from '../src/domain/stock.ts';

const deck = (id: string, x: Partial<Location> = {}): Location => ({ id, kind: 'deck', name: id, code: id, at: '', ...x });
const places = (...l: Location[]) => new Map<string, Location>([UNSORTED, { id: 'box', kind: 'box' as const, name: 'Box', at: '' }, { id: 'kim', kind: 'lent' as const, name: 'Kim', at: '' }, ...l].map((p) => [p.id, p]));
const own = (...c: [name: string, loc: string, qty?: number, traits?: string, cn?: string][]) =>
  stockOf(c.map(([name, loc, qty = 1, traits = '', cn = name.length + name[0]!], i) => ({ id: String(i), batch: '', at: '1', qty, from: null, to: `aaa|${cn}|en|nonfoil|NM|${traits}|${loc}`, name })));
const list = (d: string, ...c: [name: string, qty?: number, board?: Board][]): Slot[] => c.map(([n, q = 1, b = 'main']) => ({ ...slot(d, b, n, q), at: '' }));
const run = (s: Slot[], stock: ReturnType<typeof own>, p: ReturnType<typeof places>, basics = true) => allocate(s, stock.values(), p, { basics });
const row = (a: ReturnType<typeof run>, d: string, name: string) => { const r = a.decks.get(d)!.rows.find((x) => x.slot.name === name)!; return [r.here, r.pulls.map((x) => `${x.qty} ${x.stack.loc}`), r.busy.map((x) => `${x.qty} ${x.loc}`), r.missing]; };

describe('who gets which card', () => {
  it('tells apart: in the deck, free elsewhere, busy, missing', () => {
    const a = run(list('A', ['Ring'], ['Bolt'], ['Crane'], ['Ghost'], ['Loan']), own(['Ring', 'A'], ['Bolt', 'box'], ['Crane', 'B'], ['Loan', 'kim']), places(deck('A'), deck('B')));
    expect(row(a, 'A', 'Ring')).toEqual([1, [], [], 0]);
    expect(row(a, 'A', 'Bolt')).toEqual([0, ['1 box'], [], 0]);
    expect(row(a, 'A', 'Crane')).toEqual([0, [], ['1 B'], 0]);
    expect(row(a, 'A', 'Ghost')).toEqual([0, [], [], 1]);
    expect(row(a, 'A', 'Loan')).toEqual([0, [], ['1 kim'], 0]);
    expect(a.decks.get('A')).toMatchObject({ want: 5, here: 1, free: 1, busy: 2, missing: 1 });
  });
  it('serves decks in their order, and only sets a copy aside once', () => {
    const s = [...list('A', ['Ring']), ...list('B', ['Ring'])], stock = own(['Ring', 'box']);
    const a = run(s, stock, places(deck('A', { rank: 1 }), deck('B', { rank: 0 })));
    expect(row(a, 'B', 'Ring')).toEqual([0, ['1 box'], [], 0]);
    expect(row(a, 'A', 'Ring')).toEqual([0, [], [], 1]);
    expect([...a.short]).toEqual(['Ring']);
    expect([...a.planned.values()]).toEqual([[{ deck: 'B', qty: 1 }]]);
  });
  it('offers what lies unlisted in another deck, and names what does not belong', () => {
    const a = run([...list('A', ['Ring']), ...list('B', ['Bolt'])], own(['Ring', 'B', 2], ['Bolt', 'B']), places(deck('A'), deck('B')));
    expect(row(a, 'A', 'Ring')).toEqual([0, ['1 B'], [], 0]);
    // Both lie there without being listed, even if one of them is promised to the other deck.
    expect(a.decks.get('B')!.extra.map((x) => [x.stack.name, x.qty])).toEqual([['Ring', 2]]);
  });
  it('does not call a copy busy that it already offers', () => {
    const a = run([...list('A', ['Ring', 2]), ...list('B', ['Bolt'])], own(['Ring', 'B'], ['Bolt', 'B']), places(deck('A'), deck('B')));
    expect(row(a, 'A', 'Ring')).toEqual([0, ['1 B'], [], 1]);
  });
  it('shows the printing that is in the deck, then one owned elsewhere, then the one the list names', () => {
    const s = { deck: 'A', name: 'Ring', pin: { set: 'aaa', cn: '3' } };
    expect(printOf(s, own(['Ring', 'box', 1, '', '3'], ['Ring', 'A', 1, '', '9']).values())).toEqual({ set: 'aaa', cn: '9' });
    expect(printOf(s, own(['Ring', 'A', 1, '', '1'], ['Ring', 'A', 1, '', '3']).values())).toEqual(s.pin);
    expect(printOf(s, own(['Ring', 'box', 1, '', '9'], ['Bolt', 'A', 1, '', '1']).values())).toEqual({ set: 'aaa', cn: '9' });
    expect(printOf(s, [])).toEqual(s.pin);
    expect(printOf({ deck: 'A', name: 'Ring' }, [])).toBeUndefined();
  });
  it('leaves decks without a list alone', () => {
    const a = run(list('A', ['Ring']), own(['Ring', 'B']), places(deck('A'), deck('B')));
    expect(row(a, 'A', 'Ring')).toEqual([0, [], ['1 B'], 0]);
    expect(a.decks.get('B')!.extra).toEqual([]);
  });
  it('takes basic lands as given unless told otherwise', () => {
    const s = list('A', ['Forest', 10]), stock = own(['Forest', 'A', 4]);
    expect(run(s, stock, places(deck('A'))).decks.get('A')).toMatchObject({ here: 4, basic: 6, missing: 0 });
    expect(run(s, stock, places(deck('A')), false).decks.get('A')).toMatchObject({ here: 4, missing: 6 });
    expect(['Snow-Covered Island', 'Wastes', 'Forest Bear'].map(isBasic)).toEqual([true, true, false]);
  });
  it('counts proxies only where the deck allows them', () => {
    const s = list('A', ['Ring']), stock = own(['Ring', 'A', 1, 'p']);
    expect(run(s, stock, places(deck('A'))).decks.get('A')).toMatchObject({ here: 0, missing: 1 });
    expect(run(s, stock, places(deck('A', { proxies: true }))).decks.get('A')).toMatchObject({ here: 1, missing: 0 });
  });
  it('prefers the printing the list names and ignores the maybeboard', () => {
    const s = [{ ...list('A', ['Ring'])[0]!, pin: { set: 'aaa', cn: '9' } }, ...list('A', ['Bolt', 1, 'maybe'])];
    const a = run(s, own(['Ring', 'unsorted', 1, '', '1'], ['Ring', 'box', 1, '', '9'], ['Bolt', 'box']), places(deck('A')));
    expect(row(a, 'A', 'Ring')[1]).toEqual(['1 box']);
    expect(a.decks.get('A')).toMatchObject({ want: 1 });
  });
  it('never hands out more than there is, and always adds up', () => {
    const name = fc.constantFrom('Ring', 'Bolt', 'Crane'), loc = fc.constantFrom('A', 'B', 'C', 'box', 'unsorted', 'kim');
    return fc.assert(fc.property(fc.array(fc.tuple(name, loc, fc.integer({ min: 1, max: 4 })), { maxLength: 12 }), fc.array(fc.tuple(fc.constantFrom('A', 'B', 'C'), name, fc.integer({ min: 1, max: 4 })), { maxLength: 8 }), (c, w) => {
      const stock = own(...c), slots = [...new Map(w.map(([d, n, q]) => [`${d}${n}`, list(d, [n, q])[0]!])).values()];
      const a = run(slots, stock, places(deck('A'), deck('B'), deck('C')));
      const used = new Map<string, number>();
      for (const d of a.decks.values()) {
        expect(d.here + d.basic + d.free + d.busy + d.missing).toBe(d.want);
        for (const r of d.rows) { expect(r.here + r.basic + r.pulls.reduce((n, p) => n + p.qty, 0) + r.busy.reduce((n, p) => n + p.qty, 0) + r.missing).toBe(r.slot.qty); for (const p of r.pulls) used.set(p.stack.key, (used.get(p.stack.key) ?? 0) + p.qty); }
      }
      for (const [k, n] of used) expect(n).toBeLessThanOrEqual(stock.get(k)!.qty);
    }));
  });
});

describe('what a deck shows', () => {
  const p = places(deck('a'), deck('b')), stock = own(['Sol Ring', 'a', 2], ['Opt', 'a'], ['Opt', 'box']);
  // From an import so old that the name is missing.
  const all = [...stock.values(), { ...[...stock.values()][0]!, key: 'old', set: 'abc', cn: '7', name: undefined }];
  const show = (s: Slot[], d: string) => { const st = allocate(s, all, p, { basics: true }).decks.get(d); return [rowsOf(d, st, all).map((r) => [r.slot.name, r.slot.qty, r.here]), unlisted(d, st, all).map((x) => [x.stack.name ?? x.stack.key, x.qty])]; };
  it('is its list, and apart from that what else lies in it', () => {
    expect(show(list('a', ['Sol Ring'], ['Brainstorm']), 'a')).toEqual([[['Brainstorm', 1, 0], ['Sol Ring', 1, 1]], [['Sol Ring', 1], ['Opt', 1], ['old', 2]]]);
  });
  it('is everything in it if there is no list', () => {
    expect(show([], 'a')).toEqual([[['Sol Ring', 2, 2], ['Opt', 1, 1], ['ABC 7', 2, 2]], [['Sol Ring', 2], ['Opt', 1], ['old', 2]]]);
    expect(show([], 'b')).toEqual([[], []]);
  });
});

describe('commander rules', () => {
  const fact = (name: string, x: Partial<Facts> = {}): Facts => ({ name, local: null, type: 'Creature', localType: null, mana: '', mv: 2, ci: 0, colors: 0, roles: [], legal: 'l', gc: false, leads: false, partner: '', changeling: false, denies: false, turns: false, limit: 1, o: 1, p: 1, sid: '', eur: null, tokens: [], ...x });
  const facts = new Map([fact('Boss', { leads: true, ci: 1 }), fact('Pal', { leads: true, partner: 'partner' }), fact('Red', { ci: 8 }), fact('Bad', { legal: 'b' }), fact('Rat', { limit: Infinity }), fact('Plain'), fact('Forest', { type: 'Basic Land — Forest', mv: 0 })].map((f) => [f.name, f]));
  const kinds = (...c: [string, number?, Board?][]) => checkCommander(list('A', ...c), facts).map((i) => ('names' in i ? `${i.kind}: ${i.names.join()}` : i.kind === 'count' ? `count ${i.n}` : i.kind));
  it('accepts a proper deck', () => { expect(kinds(['Boss', 1, 'commander'], ['Rat', 30], ['Forest', 68], ['Plain'])).toEqual([]); });
  it('finds what is wrong', () => {
    expect(kinds(['Boss', 1, 'commander'], ['Red'], ['Bad'], ['Plain', 2], ['Who'])).toEqual(['count 6', 'banned: Bad', 'identity: Red', 'copies: Plain', 'unknown: Who']);
    expect(kinds(['Rat', 100])).toEqual(['noCommander']);
    expect(kinds(['Plain', 1, 'commander'], ['Pal', 1, 'commander'], ['Rat', 98])).toEqual(['leader: Plain', 'pair: Plain,Pal']);
  });
  it('tells the kinds of partners apart', () => {
    expect([['Legendary Creature — Fox', 'Flying\nPartner (You can have two commanders if both have partner.)'], ['Legendary Creature — Fox', 'Partner with Owl, the Wise (When this creature enters, …)'], ['Legendary Creature — Fox', 'Partner—Friends forever (…)'], ['Legendary Creature — Fox', 'Choose a Background (…)'], ['Legendary Enchantment — Background', ''], ['Legendary Creature — Time Lord Doctor', ''], ['Legendary Creature — Human', "Doctor's companion (…)"], ['Legendary Creature — Fox', 'Your partner draws a card.']].map(([a, b]) => sharing(a!, b!)))
      .toEqual(['partner', 'with Owl, the Wise', 'Friends forever', 'choose', 'background', 'doctor', 'companion', '']);
    const ok = (a: string, b: string) => canShare({ name: 'A', partner: a }, { name: 'B', partner: b }) && canShare({ name: 'B', partner: b }, { name: 'A', partner: a });
    expect([['partner', 'partner'], ['choose', 'background'], ['doctor', 'companion'], ['with B', 'with A'], ['Survivors', 'Survivors']].map(([a, b]) => ok(a!, b!))).toEqual([true, true, true, true, true]);
    expect([['partner', 'background'], ['partner', 'Survivors'], ['choose', 'choose'], ['with C', 'with A'], ['partner', '']].map(([a, b]) => ok(a!, b!))).toEqual([false, false, false, false, false]);
  });
  it('lets a Background lead only next to somebody who chose it', () => {
    const all = new Map([...facts, ...[fact('Past', { leads: true, partner: 'background', type: 'Legendary Enchantment — Background' }), fact('Hero', { leads: true, partner: 'choose' })].map((f) => [f.name, f] as const)]);
    const say = (...n: string[]) => checkCommander(list('A', ...n.map((x): [string, number, Board] => [x, 1, 'commander']), ['Forest', 100 - n.length]), all).map((i) => i.kind);
    expect([say('Hero', 'Past'), say('Past'), say('Pal', 'Past')]).toEqual([[], ['leader'], ['pair']]);
  });
  it('knows commanders that break the rule of colours', () => {
    const all = new Map([fact('Seluma, Light of Aysen', { leads: true, ci: 1 }), fact('Tolabow, Loch Rascal', { leads: true, ci: 2 }), fact('Whtz, the Bibliophile', { leads: true, ci: 2 }), fact('Black Angel', { ci: 4, type: 'Creature — Angel' }), fact('Shapeless', { ci: 4, changeling: true }), fact('Demon', { ci: 4 }), fact('Swamp', { ci: 4, type: 'Basic Land — Swamp' }),
      fact('Shock', { ci: 8, type: 'Instant' }), fact('Burn', { ci: 8, type: 'Sorcery' }), fact('Kill', { ci: 4, type: 'Instant' })].map((f) => [f.name, f]));
    const say = (boss: string, n: number, ...c: string[]) => checkCommander(list('A', [boss, 1, 'commander'], ...c.map((x): [string] => [x]), ['Swamp', n - 1 - c.length]), all).map((i) => ('names' in i ? `${i.kind}: ${i.names.join()}` : i.kind));
    expect(say('Seluma, Light of Aysen', 100, 'Black Angel', 'Shapeless', 'Demon')).toEqual(['identity: Demon']);
    expect(say('Tolabow, Loch Rascal', 100, 'Shock', 'Burn', 'Kill', 'Demon')).toEqual(['identity: Kill,Demon']);
    // A colour of one's choice, read from the deck.
    all.set('Faceless One', { ...all.get('Tolabow, Loch Rascal')!, name: 'Faceless One', ci: 0 });
    expect([say('Faceless One', 100, 'Demon', 'Black Angel'), say('Faceless One', 100, 'Shock', 'Black Angel', 'Demon')]).toEqual([[], ['identity: Shock']]);
    expect([say('Whtz, the Bibliophile', 200), say('Whtz, the Bibliophile', 99), say('Seluma, Light of Aysen', 101)]).toEqual([['identity: Swamp'], ['count', 'identity: Swamp'], ['count']]);
  });
  it('sorts cards into groups and a curve', () => {
    expect(['Artifact Creature — Golem', 'Land Creature — Forest Dryad', 'Artifact Land', 'Instant // Land', 'Legendary Enchantment'].map(groupOf)).toEqual(['creatures', 'creatures', 'lands', 'spells', 'enchantments']);
    expect(curve(list('A', ['Boss', 1, 'commander'], ['Forest', 9], ['Red', 3], ['Plain', 1, 'maybe']), facts)).toEqual([0, 4, 0, 0, 0, 0]);
  });
});

describe('other formats', () => {
  // In the order of FORMATS: commander, standard, pioneer, modern, legacy, vintage, pauper.
  const fact = (name: string, legal: string, limit = 1) => [name, { name, legal, limit } as Facts] as const;
  const facts = new Map([fact('Bolt', 'lnnlllln'), fact('Lotus', 'bnnnbrnn'), fact('Rat', 'llllllll', Infinity), fact('Forest', 'llllllll')]);
  const say = (f: Exclude<Format, 'commander'>, ...c: [string, number?, Board?][]) => checkFormat(list('A', ...c), facts, f).map((i) => ('names' in i ? `${i.kind}: ${i.names.join()}` : 'n' in i ? `${i.kind} ${i.n}` : i.kind));
  it('checks size, copies across the sideboard, bans and restrictions', () => {
    expect(say('modern', ['Bolt', 4], ['Rat', 30], ['Forest', 26])).toEqual([]);
    expect(say('modern', ['Bolt', 4], ['Forest', 50], ['Bolt', 1, 'side'])).toEqual(['few 54', 'copies: Bolt']);
    expect(say('standard', ['Bolt', 4], ['Forest', 56], ['Rat', 16, 'side'])).toEqual(['side 16', 'illegal: Bolt']);
    expect([say('legacy', ['Lotus'], ['Forest', 59]), say('vintage', ['Lotus'], ['Forest', 59]), say('vintage', ['Lotus', 2], ['Forest', 58])]).toEqual([['banned: Lotus'], [], ['restricted: Lotus']]);
  });
  it('follows the choice, and the look of the list without one', () => {
    const edh = list('A', ['Bolt', 1, 'commander']), sixty = list('A', ['Bolt', 60]);
    expect([formatOf({}, edh), formatOf({}, sixty), formatOf({ format: 'modern' }, edh), formatOf({ format: 'none' }, edh), formatOf({ loose: true }, edh), formatOf({ loose: true, format: 'pauper' }, sixty)]).toEqual(['commander', null, 'modern', null, null, 'pauper']);
  });
});

describe('reading decklists', () => {
  const boards = (s: string) => readList(s).rows.map((r) => `${r.qty} ${r.name} ${r.board}`);
  it('knows the headings of common exports', () => {
    expect(boards('Commander\n1 Boss (AAA) 1\n\nDeck\n1 Ring\n\nSideboard\n2 Bolt')).toEqual(['1 Boss commander', '1 Ring main', '2 Bolt side']);
    expect(boards('// COMMANDER\n1 Boss\n// CREATURES (1)\n1 Pal\nSB: 1 Bolt\n1 Ring *CMDR*')).toEqual(['1 Boss commander', '1 Pal main', '1 Bolt side', '1 Ring commander']);
  });
  it('knows categories in square brackets and files with card elements', () => {
    expect(boards('1x Boss (aaa) 1 [Commander{top}]\n1x Ring (aaa) 2 *F* [Ramp]\n1x Bolt (aaa) 3 [Maybeboard{noDeck}{noPrice},Burn]')).toEqual(['1 Boss commander', '1 Ring main', '1 Bolt maybe']);
    expect(boards('<Deck><Cards CatID="1" Quantity="4" Sideboard="false" Name="Will O&apos;Wisp" /><Cards CatID="2" Quantity="1" Sideboard="true" Name="Fire/Ice" /></Deck>')).toEqual(["4 Will O'Wisp main", '1 Fire // Ice side']);
  });
  it('adds up and survives its own export', () => {
    const rows = readList('2 Ring\n1 Ring (AAA) 5\nSideboard\n1 Ring').rows.map((row) => ({ row, match: { set: 'aaa', cn: '5', name: 'Ring', setName: '', released: '', finishes: 1 } }));
    const s = deckSlots('A', rows);
    expect(s.map((x) => [x.board, x.qty])).toEqual([['main', 3], ['side', 1]]);
    expect(boards(deckText(s.map((x) => ({ ...x, at: '' }))))).toEqual(['3 Ring main', '1 Ring side']);
  });
});
