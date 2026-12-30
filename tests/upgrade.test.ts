import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { slot } from '../src/domain/decks.ts';
import type { Board, Slot } from '../src/domain/decks.ts';
import { readList } from '../src/domain/import.ts';
import { UNSORTED, stockOf } from '../src/domain/stock.ts';
import type { Location } from '../src/domain/stock.ts';
import { GONE, IN, OUT, STAY, WANTED, arriving, difference, guess, halves, lacking, listAfter, outcome, planText, planned, rowOf, sendOff, sizeOf, splitUpgrade, talkText, upgradeOf } from '../src/domain/upgrade.ts';
import type { Item } from '../src/domain/upgrade.ts';

const list = (d: string, ...c: [name: string, qty?: number, board?: Board][]): Slot[] => c.map(([n, q = 1, b = 'main']) => ({ ...slot(d, b, n, q), at: '' }));
const items = (...c: [name: string, qty?: number, board?: Board][]): Item[] => c.map(([name, qty = 1, board = 'main']) => ({ name, qty, board }));
const deck = (id: string): Location => ({ id, kind: 'deck', name: id, code: id, at: '' });
const places = new Map<string, Location>([UNSORTED, { id: 'box', kind: 'box' as const, name: 'Box', at: '' }, deck('A'), deck('B')].map((p) => [p.id, p]));
const own = (...c: [name: string, loc: string, qty?: number][]) => stockOf(c.map(([name, loc, qty = 1], i) => ({ id: String(i), batch: '', at: '1', qty, from: null, to: `aaa|${name}|en|nonfoil|NM||${loc}`, name })));
const read = (text: string) => { const p = splitUpgrade(text), f = (s: string) => readList(s).rows.map((r) => `${r.qty} ${r.name}${r.board === 'main' ? '' : ` ${r.board}`}`); return { in: f(p.in), out: f(p.out), rest: f(p.rest) }; };
const brief = (l: { name: string; qty: number; board: Board }[]) => l.map((x) => `${x.qty} ${x.name} ${x.board}`).sort();

describe('reading an upgrade', () => {
  it('goes by headings in both languages, with bullets, numbers and boards', () => {
    expect(read('In (2):\n1 Sol Ring\n- 1 Arcane Signet\n\nOUT\n• Mind Stone\n2x Island')).toEqual({ in: ['1 Sol Ring', '1 Arcane Signet'], out: ['1 Mind Stone', '2 Island'], rest: [] });
    expect(read('Kommt rein\nSol Ring\n## Geht raus:\nMind Stone')).toEqual({ in: ['1 Sol Ring'], out: ['1 Mind Stone'], rest: [] });
    expect(read('Cards to add\n1 Opt\nSideboard\n1 Duress\nCards to remove\n1 Shock')).toEqual({ in: ['1 Opt', '1 Duress side'], out: ['1 Shock'], rest: [] });
  });
  it('goes by signs, arrows and columns', () => {
    expect(read('+1 Sol Ring\n-1 Mind Stone\n− 2 Island\n+ Opt')).toEqual({ in: ['1 Sol Ring', '1 Opt'], out: ['1 Mind Stone', '2 Island'], rest: [] });
    expect(read('Mind Stone -> Sol Ring\n1 Shock → 1 Opt')).toEqual({ in: ['1 Sol Ring', '1 Opt'], out: ['1 Mind Stone', '1 Shock'], rest: [] });
    expect(read('Out\tIn\nMind Stone\tSol Ring\n\tOpt')).toEqual({ in: ['1 Sol Ring', '1 Opt'], out: ['1 Mind Stone'], rest: [] });
  });
  it('leaves a list without signs whole, also one with dashes', () => {
    expect(read('Commander\n1 Breena, the Demagogue\n\nDeck\n1 Cut // Ribbons\n1 Remove Soul')).toEqual({ in: [], out: [], rest: ['1 Breena, the Demagogue commander', '1 Cut // Ribbons', '1 Remove Soul'] });
    expect(read('- Sol Ring\n- Opt')).toEqual({ in: [], out: [], rest: ['1 Sol Ring', '1 Opt'] });
  });
  it('ends the part of the commander at an empty line', () => {
    expect(read('Commander\n1 Yennett\n\n+1 Opt\n-1 Shock')).toEqual({ in: ['1 Opt'], out: ['1 Shock'], rest: ['1 Yennett commander'] });
    expect(read('In\nCommander\n1 Yennett\n\n1 Opt\nOut\n1 Shock')).toEqual({ in: ['1 Yennett commander', '1 Opt'], out: ['1 Shock'], rest: [] });
    expect(read('Commander\n\n1 Tymna\n1 Thrasios\n\n1 Opt\n\n1 Shock').rest).toEqual(['1 Tymna commander', '1 Thrasios commander', '1 Opt', '1 Shock']);
  });
  it('keeps what stands above the first heading apart', () => expect(read('1 Opt\nIn\n1 Sol Ring')).toEqual({ in: ['1 Sol Ring'], out: [], rest: ['1 Opt'] }));
  it('guesses what a plain list means', () => {
    const l = list('A', ['a'], ['b'], ['c'], ['d'], ['e']);
    expect(guess(items(['a'], ['b'], ['c'], ['x'], ['y']), l)).toBe('whole');
    expect(guess(items(['a'], ['b']), l)).toBe('out');
    expect(guess(items(['x'], ['y']), l)).toBe('in');
  });
});

describe('talking to an AI', () => {
  const l = list('A', ['Yennett', 1, 'commander'], ['Opt'], ['Shock', 2], ['Duress', 1, 'side'], ['Bolt', 1, 'maybe']);
  const plan = { ins: list(IN + 'A', ['Sol Ring'], ['Negate', 2, 'side'], ['Tymna', 1, 'commander']), outs: list(OUT + 'A', ['Shock', 2], ['Yennett', 1, 'commander']) };
  it('writes a plan that reads back the same', () => {
    expect(read(planText(plan))).toEqual({ in: ['1 Sol Ring', '2 Negate side', '1 Tymna commander'], out: ['2 Shock', '1 Yennett commander'], rest: [] });
    const back = read(talkText('About: this deck', l, plan));
    expect([back.in, back.out]).toEqual([['1 Sol Ring', '2 Negate side', '1 Tymna commander'], ['2 Shock', '1 Yennett commander']]);
  });
  it('writes no headings without a plan', () => expect(talkText('A', list('A', ['Opt']), { ins: [], outs: [] })).toBe('A\n\nDeck\n1 Opt\n'));
  it('reads the last block of an answer, and nothing said around it', () => {
    expect(read('Cut Shock.\n```\nIn\n1 Bolt\n```\nOr rather:\n```text\nIn\n1 Sol Ring\n\nOut\n1 Opt\n```\nIt is faster.')).toEqual({ in: ['1 Sol Ring'], out: ['1 Opt'], rest: [] });
    expect(read('**In**\n```\n1 Sol Ring\n```\n**Out**\n```\n1 Opt\n```')).toEqual({ in: ['1 Sol Ring'], out: ['1 Opt'], rest: [] });
  });
});

describe('what assistants answer', () => {
  const both = (s: string) => { const p = splitUpgrade(s); return [readList(p.in), readList(p.out)].map((l) => l.rows.map((r) => `${r.qty} ${r.short ?? r.name}`)); };
  it('takes the halves from two code blocks, with the heading above', () => expect(both('Here you go!\n\n**Out**\n```\n1 Opt\n```\nand\n\n**In (1):**\n```\n1 Shock\n```\nHave fun.')).toEqual([['1 Shock'], ['1 Opt']]));
  it('reads a table below some talk', () => expect(both('My swaps:\n\n| Out | In |\n|---|---|\n| **Opt** | 1 Shock |\n\nThey are faster.')).toEqual([['1 Shock'], ['1 Opt']]));
  it('reads numbered lines with reasons', () => expect(both('Cards to add:\n1. **Shock** – cheap\n\nCards to remove:\n1. **Opt** – slow')).toEqual([['1 Shock'], ['1 Opt']]));
  it('reads a heading and its card on one line', () => { expect(both('Raus: Opt\nRein: Shock; Bolt')).toEqual([['1 Shock', '1 Bolt'], ['1 Opt']]); expect(both('Take out:\n1 Opt\nPut in:\n1 Shock')).toEqual([['1 Shock'], ['1 Opt']]); });
  it('does not take the dashes of a list for a minus', () => expect(splitUpgrade('- 1 Opt\n- 1 Shock')).toMatchObject({ in: '', out: '' }));
  it('knows a card called Cut', () => expect(splitUpgrade('1 Cut\n1 Opt')).toMatchObject({ in: '', out: '' }));
  it('keeps suggestions for the maybeboard apart', () => expect(halves([], items(['Bolt', 1, 'maybe']), []).maybe).toMatchObject([{ name: 'Bolt' }]));
});

describe('planning an upgrade', () => {
  it('finds the board a card leaves, and names what is not there', () => {
    const h = halves(list('A', ['Opt', 1], ['Opt', 1, 'side'], ['Duress', 1, 'maybe']), items(['Shock'], ['Bolt', 1, 'maybe']), items(['Opt', 3], ['Duress'], ['Ghost']));
    expect(brief(h.outs)).toEqual(['1 Opt main', '1 Opt side']);
    expect(h.absent).toEqual(['Duress', 'Ghost']);
    expect(brief(h.ins)).toEqual(['1 Shock main']);
  });
  it('compares with a whole list, which need not name the commander or a sideboard', () => {
    const l = list('A', ['Breena', 1, 'commander'], ['Island', 10], ['Opt'], ['Duress', 1, 'side']);
    const d = difference(l, items(['Breena'], ['Island', 9], ['Shock']));
    expect([brief(d.ins), brief(d.outs)]).toEqual([['1 Shock main'], ['1 Island main', '1 Opt main']]);
  });
  it('reads the same list twice without doubling it', () => {
    const add = { ins: items(['Shock']), outs: items(['Opt']) }, l = list('A', ['Opt']);
    const once = planned('A', upgradeOf(l, 'A'), add).map((s) => ({ ...s, at: '' }));
    expect(once.map((s) => s.deck)).toEqual([IN + 'A', OUT + 'A']);
    expect(planned('A', upgradeOf([...l, ...once], 'A'), add).map((s) => s.qty)).toEqual([1, 1]);
    expect(planned('A', upgradeOf([...l, ...once], 'A'), { ins: items(['Bolt']), outs: [] }, true).map((s) => [s.name, !!s.deleted])).toEqual([['Shock', true], ['Opt', true], ['Bolt', false]]);
  });
  it('forgets what has left the list by other ways', () => expect(upgradeOf([...list('A', ['Opt']), ...list(OUT + 'A', ['Opt', 2], ['Gone'])], 'A').outs.map((s) => [s.name, s.qty])).toEqual([['Opt', 1]]));
  it('leads from any list to any other', async () => {
    const some = fc.uniqueArray(fc.tuple(fc.constantFrom('a', 'b', 'c', 'd'), fc.integer({ min: 1, max: 4 }), fc.constantFrom<Board>('main', 'commander', 'side')), { selector: (x) => x[0] + x[2] });
    await fc.assert(fc.property(some, some, (a, b) => {
      const l = list('A', ...a), next = items(...b, ['z', 1, 'commander'], ['z', 1, 'side']), d = difference(l, next), out = new Map(l.map((s) => [s.id, s.qty]));
      for (const s of listAfter('A', l, d.ins, d.outs)) out.set(s.id, s.qty);
      expect([...out].filter(([, n]) => n > 0).sort()).toEqual(next.map((x): [string, number] => [`A|${x.board}|${x.name}`, x.qty]).sort());
    }));
  });
});

describe('putting it into effect', () => {
  const run = (l: Slot[], stock: ReturnType<typeof own>, ins: Item[], outs: Item[]) => outcome('A', listAfter('A', l.filter((s) => s.deck === 'A'), ins, outs), l, stock.values(), places, { basics: true });
  it('sends off only what the upgrade takes out, not what lay there unlisted before', () => {
    const o = run(list('A', ['Opt'], ['Shock']), own(['Opt', 'A'], ['Shock', 'A'], ['Forest', 'A']), [], items(['Opt']));
    expect(o.leaving.map((p) => [p.stack.name, p.qty])).toEqual([['Opt', 1]]);
    expect(sendOff(o.leaving, 'box').map((d) => d.to)).toEqual(['aaa|Opt|en|nonfoil|NM||box']);
    expect(sendOff(o.leaving, GONE)).toMatchObject([{ to: null, qty: 1 }]);
    expect(sendOff(o.leaving, STAY)).toEqual([]);
  });
  it('also names what another deck is waiting for, and can send it there', () => {
    const o = run([...list('A', ['Opt'], ['Shock']), ...list('B', ['Opt'])], own(['Opt', 'A'], ['Shock', 'A']), [], items(['Opt'], ['Shock']));
    expect(o.leaving.map((p) => p.stack.name).sort()).toEqual(['Opt', 'Shock']);
    expect([...o.wanted.values()]).toEqual([[{ deck: 'B', qty: 1 }]]);
    expect(sendOff(o.leaving, WANTED, o.wanted).map((d) => d.to!.split('|').at(-1)).sort()).toEqual(['B', 'unsorted']);
  });
  it('can empty a deck to the last card', () => expect(run(list('A', ['Opt']), own(['Opt', 'A']), [], items(['Opt'])).leaving).toHaveLength(1));
  it('keeps a card in the deck that only changes its board', () => expect(run(list('A', ['Opt']), own(['Opt', 'A']), items(['Opt', 1, 'side']), items(['Opt'])).leaving).toEqual([]));
  it('says where new cards are and what is lacking', () => {
    const ins = items(['Bolt'], ['Crane'], ['Ghost', 2]), o = run([...list('A', ['Opt']), ...list('B', ['Crane'])], own(['Bolt', 'box', 3], ['Crane', 'B'], ['Ghost', 'box']), ins, []);
    expect(arriving(o, ins).map((p) => [p.stack.name, p.qty])).toEqual([['Bolt', 1], ['Ghost', 1]]);
    expect(rowOf(o, ins[1]!)!.busy).toEqual([{ loc: 'B', qty: 1 }]);
    expect(ins.map((x) => lacking(o, x))).toEqual([0, 0, 1]);
  });
  it('takes a card off the maybeboard when it comes in', () => {
    expect(listAfter('A', list('A', ['Opt', 1, 'maybe']), items(['Opt']), []).map((s) => [s.board, s.qty])).toEqual([['main', 1], ['maybe', 0]]);
  });
  it('does not let the plan count for the deck', () => {
    const l = [...list('A', ['Opt']), ...list(IN + 'A', ['Bolt'])];
    expect(outcome('A', [], l, own(['Bolt', 'box']).values(), places, { basics: true }).state).toMatchObject({ want: 1, missing: 1 });
  });
  it('knows the size the format asks for', () => {
    expect(sizeOf({}, list('A', ['x', 1, 'commander'], ['Island', 99], ['y', 1, 'maybe']))).toEqual({ n: 100, good: true });
    expect(sizeOf({}, list('A', ['Island', 40]))).toEqual({ n: 40, good: null });
  });
});
