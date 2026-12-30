import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv } from '../src/domain/csv.ts';
import { deckCode, plan, read, readCondition, readFinish, readLang, readPrice } from '../src/domain/import.ts';
import { decode } from '../src/domain/text.ts';
import type { Match, Options, Table } from '../src/domain/import.ts';
import { toList, toCollectionCsv } from '../src/domain/export.ts';
import { UNSORTED, stockOf } from '../src/domain/stock.ts';
import type { Draft, Location } from '../src/domain/stock.ts';

const HEAD = 'Binder Name,Binder Type,Name,Set code,Set name,Collector number,Foil,Rarity,Quantity,Other ID,Scryfall ID,Purchase price,Misprint,Altered,Condition,Language,Purchase price currency';
const FILE = `${HEAD}\r\nRed Box,binder,"Fox, the Sly",AAA,First,1,normal,common,3,9,ID-1,0.08,false,false,near_mint,de,EUR\r\nFoxes,deck,"Fox, the Sly",AAA,First,1,foil,common,1,9,ID-1,1.5,false,true,played,en,EUR\r\n`;
const o: Options = { mode: 'match', folders: true, decks: true, target: UNSORTED.id };
const none = new Map([[UNSORTED.id, UNSORTED]]);
const match = (name: string, cn: string): Match => ({ set: 'aaa', cn, name, setName: 'First', released: '2020', finishes: 7 });
const lines = (t: Table) => t.rows.map((row) => ({ row: { ...row, lang: row.lang || 'en' }, match: match(row.name, row.cn) }));
const apply = (drafts: Draft[]) => stockOf(drafts.map((d, i) => ({ ...d, id: String(i), batch: 'b', at: '1' })));
const withPlaces = (l: Omit<Location, 'at'>[]) => new Map([...none, ...l.map((x) => [x.id, { ...x, at: '1' }] as const)]);

describe('reading files', () => {
  it('copes with separators, quotes, byte order marks and line endings', () => {
    expect(parseCsv('\uFEFFa;b\r\n"1;2";"say ""hi"""\r\n\r\n')).toEqual([['a', 'b'], ['1;2', 'say "hi"']]);
    expect(parseCsv('sep=;\na;b,c\n')).toEqual([['a', 'b,c']]);
    expect(parseCsv('a\tb\n"two\nlines"\tx')).toEqual([['a', 'b'], ['two\nlines', 'x']]);
    expect(parseCsv(toCsv([['a,b', '"', 1]]))).toEqual([['a,b', '"', '1']]);
  });
  it('takes the language from its own column', () => {
    const t = read(FILE);
    expect(t).toMatchObject({ format: 'CSV', hasPlaces: true });
    expect(t.rows).toMatchObject([
      { name: 'Fox, the Sly', set: 'aaa', cn: '1', qty: 3, lang: 'de', finish: 'nonfoil', cond: 'NM', place: 'Red Box', placeKind: 'binder', price: 0.08, sid: 'id-1' },
      { qty: 1, lang: 'en', finish: 'foil', cond: 'PL', traits: ['altered'], place: 'Foxes', placeKind: 'deck' },
    ]);
  });
  it('reads the exports of other apps', () => {
    expect(read('"Count","Tradelist Count","Name","Edition","Condition","Language","Foil","Tags","Last Modified","Collector Number"\n"2","0","Fox","aaa","Lightly Played","German","etched","","2026","7"')).toMatchObject({ format: 'CSV', rows: [{ qty: 2, name: 'Fox', set: 'aaa', cn: '7', lang: 'de', finish: 'etched', cond: 'LP' }] });
    expect(read('Quantity,Name,Finish,Condition,Language,Edition Name,Edition Code,Scryfall ID,Collector Number\n1,Fox,Foil,NM,EN,First,aaa,x-1,7')).toMatchObject({ format: 'CSV', rows: [{ finish: 'foil', set: 'aaa', setName: 'First', cn: '7' }] });
    expect(read('Folder Name,Quantity,Trade Quantity,Card Name,Set Code,Set Name,Card Number,Condition,Printing,Language,Price Bought,Date Bought\nBox,4,0,Fox,AAA,First,7,NearMint,Normal,English,"1,20",2026-01-01')).toMatchObject({ format: 'CSV', rows: [{ qty: 4, place: 'Box', price: 1.2 }] });
    expect(read('Count,Tradelist Count,Name,Edition,Card Number,Condition,Language,Foil,Signed,My Price\n1,0,Fox,First Set,7,Good (Lightly Played),German,foil,signed,$1.50')).toMatchObject({ format: 'CSV', rows: [{ set: '', setName: 'First Set', cond: 'GD', traits: ['signed'], price: 1.5 }] });
  });
  it('reads plain lists', () => {
    const t = read('Deck\n1 Sol Ring (C21) 263 *F*\n4x Forest\nSB: 2 Fox, the Sly (AAA)\n// note\nMoss Fox');
    expect(t.rows.map((r) => [r.qty, r.name, r.set, r.cn, r.finish])).toEqual([[1, 'Sol Ring', 'c21', '263', 'foil'], [4, 'Forest', '', '', 'nonfoil'], [2, 'Fox, the Sly', 'aaa', '', 'nonfoil'], [1, 'Moss Fox', '', '', 'nonfoil']]);
    // A comma in the first card's name does not make it a table.
    expect(read('1 Etched Fox (AAA) 7\n1 Fox (AAA) 7 *E*\n1 Fox (AAA) 7 etched\n1 Fox (AAA) 7 (Etched)').rows.map((r) => [r.name, r.finish])).toEqual([['Etched Fox', 'nonfoil'], ['Fox', 'etched'], ['Fox', 'etched'], ['Fox', 'etched']]);
    expect(read('1 Fox, the Sly\n2 Forest').rows.map((r) => r.name)).toEqual(['Fox, the Sly', 'Forest']);
  });
  it('reads what the shops call things, and says what it does not know', () => {
    expect(['LightPlayed', 'slightly_played', 'Near Mint', 'HP', 'Mint'].map(readCondition)).toEqual(['LP', 'LP', 'NM', 'PO', 'MT']);
    expect(['cn', 'tw', 'ger', 'Japanisch', 'Portuguese (Brazil)', 'de'].map(readLang)).toEqual(['zhs', 'zht', 'de', 'ja', 'pt', 'de']);
    const t = read('Name,Simple Name,Quantity,extras,Condition,Language\nFox (Borderless),Fox,"1.000",foil,shiny,ger\nMoss,Moss,,,NM,klingon\nOwl,Owl,2.0,,NM,en\nCrane,Crane,0,,NM,en');
    expect(t.rows.map((r) => [r.name, r.qty, r.finish, r.odd])).toEqual([['Fox', 1000, 'foil', ['shiny']], ['Owl', 2, 'nonfoil', undefined]]);
    expect(t.skipped).toEqual([{ line: 3, text: '– Moss' }]);
  });
  it('finds a header below a title, and asks about a table it does not know', () => {
    expect(read('My cards\n\nName,Set Code,Quantity\nFox,AAA,2')).toMatchObject({ format: 'CSV', rows: [{ name: 'Fox', set: 'aaa', qty: 2 }] });
    const odd = read('idX;Bezeichnung;Stk\n17;Fox;2\n18;Owl;1');
    expect(odd).toMatchObject({ rows: [], unknown: { header: ['idX', 'Bezeichnung', 'Stk'], sample: [['17', 'Fox', '2'], ['18', 'Owl', '1']] } });
    expect(read('idX;Bezeichnung;Stk\n17;Fox;2\n18;Owl;1', { name: 1, qty: 2 }).rows.map((r) => [r.qty, r.name])).toEqual([[2, 'Fox'], [1, 'Owl']]);
    // Names with commas are still a list.
    expect(read('1 Fox, the Sly, Again\n1 Owl, the Wise, Again').rows).toHaveLength(2);
  });
  it('reads German headings, set and number of deck sites, and what chats put around names', () => {
    expect(read('Kommandeur\n1 Den Mother\n\nHauptdeck\n4 [STA#42] Thunder Bolt\n2 Fox (STA:7)\n\nBeiboard\n1 Owl').rows.map((r) => [r.board, r.qty, r.name, r.set, r.cn]))
      .toEqual([['commander', 1, 'Den Mother', '', ''], ['main', 4, 'Thunder Bolt', 'sta', '42'], ['main', 2, 'Fox', 'sta', '7'], ['side', 1, 'Owl', '', '']]);
    expect(read('- [ ] **Fox**\n1. Owl – draws cards\n- 2x [Crane](https://example.org/c)').rows.map((r) => [r.qty, r.name, r.short])).toEqual([[1, 'Fox', undefined], [1, 'Owl – draws cards', 'Owl'], [2, 'Crane', undefined]]);
    expect(read('Hello, here is your deck.\n\nDeck\n1 Fox\r1 Owl').rows.map((r) => r.name)).toEqual(['Fox', 'Owl']);
  });
  it('takes a last part for the sideboard or for who leads', () => {
    expect(read('60 Fox\n\n15 Owl').rows.map((r) => r.board)).toEqual(['main', 'side']);
    expect(read('99 Fox\n\n1 Owl').rows.map((r) => r.board)).toEqual(['main', 'commander']);
    expect(read('30 Fox\n\n30 Owl').rows.map((r) => r.board)).toEqual(['main', 'main']);
  });
  it('reads files in the encodings of spreadsheets', () => {
    const wide = (s: string) => { const b = new Uint8Array(2 + s.length * 2); b.set([0xff, 0xfe]); for (let i = 0; i < s.length; i++) b.set([s.charCodeAt(i) & 255, s.charCodeAt(i) >> 8], 2 + i * 2); return b.buffer; };
    expect(decode(new TextEncoder().encode('Höhle').buffer as ArrayBuffer)).toBe('Höhle');
    expect(decode(Uint8Array.from([0x48, 0xf6, 0x68, 0x6c, 0x65]).buffer)).toBe('Höhle');
    expect(decode(wide('Höhle'))).toBe('Höhle');
    expect(decode(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0]).buffer)).toBeNull();
  });
  it('gets through a line of nothing but spaces at once', () => { const at = performance.now(); read(`1 Fox${' '.repeat(80000)}x\n1 Owl`); expect(performance.now() - at).toBeLessThan(500); });
  it('understands numbers and foil in all spellings', () => {
    expect(['1,234.50', '1.234,50', '0,08', '€ 3', '', 'n/a'].map(readPrice)).toEqual([1234.5, 1234.5, 0.08, 3, undefined, undefined]);
    expect(['normal', '', 'Foil', 'true', 'false', 'Etched Foil', 'non-foil'].map(readFinish)).toEqual(['nonfoil', 'nonfoil', 'foil', 'foil', 'nonfoil', 'etched', 'nonfoil']);
  });
});

describe('planning an import', () => {
  const t = read(FILE);
  const first = plan(t, lines(t), new Map(), none, o);
  const stock = apply(first.moves), places = withPlaces(first.locations);
  it('creates folders and decks with a code and colour', () => {
    expect(first).toMatchObject({ plus: 4, minus: 0 });
    expect(first.locations).toMatchObject([{ kind: 'binder', name: 'Red Box' }, { kind: 'deck', name: 'Foxes', code: 'FO', color: expect.stringMatching(/^#/) }]);
  });
  it('counts copies in a listed folder only for that folder', () => {
    const own = read('Binder Name,Name,Set code,Collector number,Quantity\nRed Box,Fox,AAA,1,1\nUnsorted,Fox,AAA,1,1');
    const start = plan(own, lines(own).slice(0, 1), new Map(), none, o);
    expect(plan(own, lines(own), apply(start.moves), withPlaces(start.locations), o)).toMatchObject({ plus: 1, minus: 0, same: 1 });
  });
  it('leaves the language open if the file does not name one', () => {
    expect(read('Name,Menge\nDonnerschlag,1').rows[0]!.lang).toBe('');
    expect(read('Name,Sprache\nDonnerschlag,Deutsch').rows[0]!.lang).toBe('de');
  });
  it('makes the same places on every device', () => {
    expect(plan(t, lines(t), new Map(), none, o).locations.map((l) => l.id)).toEqual(first.locations.map((l) => l.id));
  });
  it('changes nothing the second time, unless asked to add', () => {
    expect(plan(t, lines(t), stock, places, o)).toMatchObject({ plus: 0, minus: 0, same: 4, moves: [], locations: [] });
    expect(plan(t, lines(t), stock, places, { ...o, mode: 'add' })).toMatchObject({ plus: 4, minus: 0 });
  });
  it('brings a folder in line with the file, but leaves other folders alone', () => {
    const less = read(FILE.replace(',common,3,', ',common,1,').split('\r\n').slice(0, 2).join('\r\n'));
    expect(plan(less, lines(less), stock, places, o)).toMatchObject({ plus: 0, minus: 2, same: 1 });
  });
  it('takes nothing away that an open line may be about', () => {
    const two = `${HEAD}\r\nRed Box,binder,Fox,AAA,First,1,normal,common,1,9,,,false,false,near_mint,en,EUR\r\nRed Box,binder,Owl,,,,normal,common,2,9,,,false,false,near_mint,en,EUR`, f = read(two), all = lines(f);
    const start = plan(f, all, new Map(), none, o), has = apply(start.moves), at = withPlaces(start.locations), open = [{ row: f.rows[1]!, names: ['Owl'] }];
    expect(plan(f, all.slice(0, 1), has, at, o, open)).toMatchObject({ plus: 0, minus: 0, kept: 2 });
    // Without knowing of the line, they would go.
    expect(plan(f, all.slice(0, 1), has, at, o)).toMatchObject({ minus: 2 });
  });
  it('counts copies in any place if the file has no folders', () => {
    const list = read('Name,Set,Collector Number,Quantity,Language\n"Fox, the Sly",aaa,1,5,German');
    expect(plan(list, lines(list), stock, places, o)).toMatchObject({ plus: 2, minus: 0, same: 3 });
  });
  it('puts everything into one place on request', () => {
    const p = plan(t, lines(t), new Map(), none, { ...o, folders: false, decks: false });
    expect(p.locations).toEqual([]);
    expect([...apply(p.moves).values()].every((s) => s.loc === UNSORTED.id)).toBe(true);
  });
  it('finds two free letters for a deck', () => {
    expect(deckCode('March of the Foxes', [])).toBe('MO');
    expect(deckCode('March of the Foxes', ['MO'])).toBe('MA');
    expect(deckCode('X', [])).toBe('X1');
  });

  it('survives the round trip through our own export', () => {
    const all = new Map<string, Location>([...places, ['l', { id: 'l', kind: 'lent', name: 'Kim', at: '1' }]]);
    const more = apply([...first.moves, { qty: 2, from: null, to: 'aaa|1|ja|etched|PO|ps|l', name: 'Fox, the Sly' }, { qty: 1, from: null, to: 'aaa|2|en|nonfoil|MT||unsorted', name: 'Moss "M" Fox' }]);
    const csv = toCollectionCsv([...more.values()], all, (s) => ({ name: s.name!, setName: 'First', sid: 'x', rarity: 'common' }), { unsorted: 'Unsortiert', lent: 'Verliehen' });
    const back = read(csv);
    const p = plan(back, lines(back), new Map(), none, o);
    const strip = (m: typeof more, l: Map<string, Location>) => [...m.values()].map((s) => [s.set, s.cn, s.lang, s.finish, s.cond, s.traits.join(), l.get(s.loc)!.kind, l.get(s.loc)!.name, s.qty, s.price].join('|')).sort();
    expect(strip(apply(p.moves), withPlaces(p.locations))).toEqual(strip(more, all));
  });
  it('writes a list other sites understand', () => {
    expect(toList([...stock.values()], () => 'Fox')).toBe('3 Fox (AAA) 1\n1 Fox (AAA) 1 *F*\n');
  });
});
