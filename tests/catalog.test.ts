import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import init from '@sqlite.org/sqlite-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { CoreBuilder, LangBuilder, kindOf } from '../pipeline/convert.ts';
import type { SfCard } from '../pipeline/convert.ts';
import { Catalog } from '../src/data/catalog.ts';
import type { OwnedTile } from '../src/data/catalog.ts';
import { packIds, packPrices } from '../src/data/schema.ts';
import { orderBy } from '../src/domain/order.ts';
import type { Sort } from '../src/domain/order.ts';
import type { Lookup } from '../src/domain/import.ts';

let n = 0;
/** Invented cards: the repository holds no card data. */
const make = (name: string, x: Partial<SfCard> = {}): SfCard => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, oracle_id: `oracle-${name}`, lang: 'en', layout: 'normal', name,
  set: 'aaa', set_name: 'First Set', set_type: 'expansion', collector_number: String(n), released_at: '2020-01-01', rarity: 'common', cmc: 2,
  type_line: 'Instant', oracle_text: '', colors: [], color_identity: [], legalities: { commander: 'legal' }, games: ['paper'], finishes: ['nonfoil'],
  image_status: 'highres_scan', border_color: 'black', frame: '2015', ...x,
});

let c: Catalog;
const names = (q: string, prefer = 'en') => { const f = c.search(q, prefer); return c.rows(f.ids, f.prints, prefer).map((r) => r.name); };

beforeAll(async () => {
  const token = make('Moss Fox', { layout: 'token', type_line: 'Token Creature — Fox', power: '1', toughness: '1' });
  const bolt = make('Thunder Bolt', { colors: ['R'], color_identity: ['R'], cmc: 1, oracle_text: 'Deals 3 damage.', edhrec_rank: 5, collector_number: '10' });
  const cards = [
    // The oddity comes first in the file; the card must still count as a real one.
    make('Paper Crane', { set: 'mem', set_type: 'memorabilia', type_line: 'Creature — Bird', colors: ['W', 'U'], color_identity: ['W', 'U'], cmc: 3, game_changer: true }),
    make('Paper Crane', { set: 'bbb', set_name: 'Second Set', rarity: 'mythic', type_line: 'Creature — Bird', released_at: '2022-01-01', collector_number: '7' }),
    bolt,
    make('Thunder Bolt', { set: 'bbb', set_name: 'Second Set', collector_number: '11', released_at: '2023-01-01', promo: true, finishes: ['foil'] }),
    make('Thunder Bolt', { set: 'ggg', set_name: 'Guests', collector_number: '1', released_at: '2026-01-01', security_stamp: 'triangle' }),
    make('Den Mother', { type_line: 'Legendary Creature — Fox', colors: ['G'], color_identity: ['G'], cmc: 4, oracle_text: 'Create a token.', all_parts: [{ id: token.id, component: 'token' }] }),
    make('Screen Only', { games: ['arena'] }),
    make('Hidden Ace', { legalities: { commander: 'banned' }, type_line: 'Artifact' }),
    token,
  ];
  const dir = mkdtempSync(join(tmpdir(), 'manahoard-'));
  const core = new CoreBuilder(join(dir, 'core'));
  cards.forEach((x) => core.add(x));
  core.finish().close();
  const de = new LangBuilder(core, join(dir, 'de'));
  de.add({ ...bolt, id: 'de-1', lang: 'de', printed_name: 'Donnerschlag', printed_type_line: 'Spontanzauber', printed_text: 'Fügt 3 Schadenspunkte zu.', image_status: 'placeholder' });
  de.add({ ...cards[3]!, id: 'de-2', lang: 'de', printed_name: 'Donnerschlag', image_status: 'lowres' });
  de.add({ ...cards[5]!, id: 'de-3', lang: 'de', printed_name: 'Höhlenmutter', printed_type_line: 'Legendäre Kreatur', image_status: 'lowres' });
  de.finish().close();
  c = new Catalog(await init(), readFileSync(join(dir, 'core')));
  c.addLanguage('de', readFileSync(join(dir, 'de')));
});

describe('search', () => {
  it('finds a card by its English and its German name', () => {
    expect(names('thunder')).toEqual(['Thunder Bolt']);
    expect(names('Donnerschlag')).toEqual(['Thunder Bolt']);
    expect(names('hohlenmutter')).toEqual(['Den Mother']);
  });
  it('forgives typing errors and says so', () => {
    expect(c.search('Donnershclag', 'de')).toMatchObject({ fuzzy: true });
    expect(names('Donnershclag')).toEqual(['Thunder Bolt']);
    expect(names('Pajer Crane')).toEqual(['Paper Crane']);
    expect(names('Donnershclag c:g')).toEqual([]);
  });
  it('understands types, text, colours and numbers', () => {
    expect(names('t:creature')).toEqual(expect.arrayContaining(['Paper Crane', 'Den Mother']));
    expect(names('t:kreatur')).toEqual(['Den Mother']);
    expect(names('o:"3 damage"')).toEqual(['Thunder Bolt']);
    expect(names('o:"damage 3"')).toEqual([]);
    expect(names('c:wu')).toEqual(['Paper Crane']);
    expect(names('c:m')).toEqual(['Paper Crane']);
    expect(names('id:rg -t:artifact')).toEqual(['Thunder Bolt', 'Den Mother']);
    expect(names('mv>=3 mv<4')).toEqual(['Paper Crane']);
  });
  it('knows game changers, commanders, formats and languages', () => {
    expect(names('is:gamechanger')).toEqual(['Paper Crane']);
    expect(names('is:commander')).toEqual(['Den Mother']);
    expect(names('t:artifact f:commander')).toEqual([]);
    expect(names('lang:de')).toEqual(['Thunder Bolt', 'Den Mother']);
  });
  it('asks one and the same print for all print filters', () => {
    expect(names('set:bbb is:foil')).toEqual(['Thunder Bolt']);
    expect(names('set:aaa is:foil')).toEqual([]);
    expect(names('-set:bbb t:creature')).toEqual(['Den Mother']);
  });
  it('joins two filters with "or", and leaves the word alone in names', () => {
    expect(names('t:instant or is:commander').sort()).toEqual(['Den Mother', 'Thunder Bolt']);
    expect(names('t:instant oder is:commander c:g')).toEqual(['Den Mother']);
    expect(names('bolt OR crane').sort()).toEqual(['Paper Crane', 'Thunder Bolt']);
    expect(names('t:instant or set:zzz')).toEqual(['Thunder Bolt']);
    expect(names('bolt or crane')).toEqual([]);
  });
  it('knows years, power and toughness', () => {
    expect(names('t:instant jahr:2020')).toEqual(['Thunder Bolt']);
    expect(names('t:instant year<2000')).toEqual([]);
    expect(names('t:token stärke>=1 widerstand=1')).toEqual(['Moss Fox']);
    expect(names('t:token pow>1')).toEqual([]);
    // Cards without power are neither weak nor strong.
    expect(names('t:instant pow<5')).toEqual([]);
  });
  it('tells symbols from letters', () => { expect(names('o:"{T}"')).toEqual([]); expect(names('o:+1/+1')).toEqual([]); });
  it('takes an unknown filter for a name first', () => expect(c.search('paper:crane', 'en')).toMatchObject({ ids: [expect.any(Number)], unknown: [] }));
  it('denies versions one by one within a set', () => {
    const at = (q: string) => c.search(q, 'en', { each: true }).ids.length;
    expect(at('bolt -is:foil') + at('bolt is:foil')).toBe(at('bolt'));
    expect(names('bolt -is:foil')).toEqual([]);
  });
  it('hides tokens unless asked and cards that only exist on screens', () => {
    expect(names('')).not.toContain('Moss Fox');
    expect(names('t:token')).toEqual(['Moss Fox']);
    expect(names('screen')).toEqual([]);
  });
  it('reports filters it does not know instead of ignoring them silently', () => {
    expect(c.search('foo:bar thunder', 'en')).toMatchObject({ unknown: ['foo:bar'], ids: [expect.any(Number)] });
    expect(c.search('c:xyz', 'en').unknown).toEqual(['c:xyz']);
  });
  it('survives anything people type', () => {
    for (const q of ['"', '""', "'", '-', ':', 't:', '%', '_', '(', 'AND', 'NOT x', 'NEAR(', 'a"b', '*', '{T}', "'; DROP TABLE oracle", 'mv:x', '-"', '🂡']) expect(() => c.search(q, 'de')).not.toThrow();
  });
});

describe('unusual layouts', () => {
  it('knows a card with the same card on both sides as one, and creatures with an adventure as permanents', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'manahoard-')), 'core'), core = new CoreBuilder(path);
    for (const x of [
      make('Twin Moth // Twin Moth', { oracle_id: undefined, layout: 'reversible_card', type_line: undefined, cmc: undefined, collector_number: '70', card_faces: [1, 2].map(() => ({ name: 'Twin Moth', oracle_id: 'oracle-Twin Moth', type_line: 'Creature — Insect', mana_cost: '{1}{B}', cmc: 2, oracle_text: 'Flying' })) }),
      make('Fire Tale // Ember', { type_line: 'Creature — Giant // Instant — Adventure' }),
    ]) core.add(x);
    core.finish().close();
    const own = new Catalog(await init(), readFileSync(path)), found = own.search('is:permanent', 'en');
    expect(own.facts(['Twin Moth'], 'en')[0]).toMatchObject({ name: 'Twin Moth', type: 'Creature — Insect', mana: '{1}{B}', mv: 2 });
    expect(own.rows(found.ids, found.prints, 'en').map((r) => r.name).sort()).toEqual(['Fire Tale // Ember', 'Twin Moth']);
    own.close();
  });
});

describe('prints', () => {
  it('prefers a plain Magic print, but one with a picture in the chosen language', () => {
    const [en] = c.rows(c.search('thunder', 'en').ids, c.search('thunder', 'en').prints, 'en');
    expect(en).toMatchObject({ set: 'aaa', lang: 'en', local: null });
    const [de] = c.rows(c.search('thunder', 'de').ids, c.search('thunder', 'de').prints, 'de');
    expect(de).toMatchObject({ set: 'bbb', lang: 'de', sid: 'de-2', local: 'Donnerschlag', localType: 'Spontanzauber' });
  });
  it('falls back to the English picture if the German one is missing', () => {
    const f = c.search('thunder set:aaa', 'de');
    expect(c.rows(f.ids, f.prints, 'de')[0]).toMatchObject({ set: 'aaa', lang: 'en', img: true });
  });
  it('lists all prints with their languages and the tokens a card makes', () => {
    const bolt = c.card(c.search('thunder', 'en').ids[0]!)!;
    expect(bolt.prints.map((p) => p.set)).toEqual(['ggg', 'bbb', 'aaa']);
    expect(bolt.prints[2]!.langs).toEqual([{ lang: 'de', sid: 'de-1', img: 0 }]);
    expect(c.card(c.search('den mother', 'en').ids[0]!)!.tokens).toMatchObject([{ name: 'Moss Fox', pt: '1/1' }]);
  });
  it('tells cards, tokens and extras apart', () => {
    expect(kindOf(make('x'))).toBe(0);
    expect(kindOf(make('x', { layout: 'emblem' }))).toBe(1);
    expect(kindOf(make('x', { layout: 'art_series' }))).toBe(2);
  });
});

describe('prices', () => {
  it('knows them by version and searches by them', () => {
    const bolt = c.card(c.search('thunder', 'en').ids[0]!)!;
    const aaa = bolt.prints.find((p) => p.set === 'aaa')!, bbb = bolt.prints.find((p) => p.set === 'bbb')!;
    const regular = new Uint32Array(20), foil = new Uint32Array(20);
    regular[aaa.p] = 250; foil[aaa.p] = 900; foil[bbb.p] = 1250;
    c.setPrices(packPrices(regular, foil));
    expect([c.price(aaa.p, 'nonfoil'), c.price(aaa.p, 'foil'), c.price(aaa.p, null), c.price(bbb.p, 'nonfoil'), c.price(bbb.p, null), c.price(aaa.p, 'etched')]).toEqual([2.5, 9, 2.5, null, 12.5, null]);
    expect(names('eur>10')).toEqual(['Thunder Bolt']);
    // The same prices sorted for another catalogue, in which the prints stand elsewhere.
    const sids = Array.from({ length: 20 }, () => ''), other = new Uint32Array(20), shiny = new Uint32Array(20);
    sids[13] = aaa.sid; sids[4] = bbb.sid; other[13] = 300; shiny[4] = 1300;
    c.setPrices(packPrices(other, shiny), packIds(sids));
    expect([c.price(aaa.p, 'nonfoil'), c.price(bbb.p, 'foil'), c.price(aaa.p, 'foil')]).toEqual([3, 13, null]);
    c.setPrices(packPrices(regular, foil));
    expect(names('eur>100')).toEqual([]);
  });
});

describe('own cards', () => {
  const tile = (id: string, x: Partial<OwnedTile> = {}): OwnedTile => ({ id, set: 'aaa', cn: '10', lang: 'en', finish: 'nonfoil', qty: 1, added: '1', stacks: [{ loc: 'box', place: 'Röte Box', kind: 'box', code: '', cond: 'NM', traits: '', qty: 1, planned: 0 }], ...x });
  const find = (q: string, place: string | null = null, sort: Sort = 'added', desc = orderBy(sort).desc) => c.searchOwned(q, place, { by: sort, desc }, 'en');
  beforeAll(() => c.setOwned([
    tile('bolt', { qty: 3, added: '3', stacks: [{ loc: 'box', place: 'Röte Box', kind: 'box', code: '', cond: 'NM', traits: '', qty: 1, planned: 0 }, { key: 'bolt-d', loc: 'd', place: 'Foxes', kind: 'deck', code: 'FO', cond: 'PL', traits: '', qty: 2, planned: 0 }] }),
    tile('foil', { finish: 'foil', lang: 'de', added: '2', stacks: [{ loc: 'd', place: 'Foxes', kind: 'deck', code: 'FO', cond: 'NM', traits: 'proxy', qty: 1, planned: 0 }] }),
    tile('lost', { set: 'zzz', cn: '99', name: 'Gone From Catalogue' }),
  ]));
  it('uses the same search with extra filters', () => {
    expect(find('').tiles).toEqual(['bolt', 'foil', 'lost']);
    expect(find('donnerschlag').tiles).toEqual(['bolt', 'foil']);
    expect(find('frei:ja').tiles).toEqual(['bolt', 'lost']);
    // Two of the three bolts are not free, for they lie in a deck.
    expect(find('frei:nein')).toMatchObject({ tiles: ['bolt', 'foil'], cards: 3 });
    expect(find('in:fo').tiles).toEqual(['bolt', 'foil']);
    expect(find('ort:"rote box"').tiles).toEqual(['bolt', 'lost']);
    expect(find('menge>2').tiles).toEqual(['bolt']);
    expect(find('zustand:pl').tiles).toEqual(['bolt']);
    expect(find('lang:de').tiles).toEqual(['foil']);
    expect(find('is:foil').tiles).toEqual(['foil']);
    expect(find('-is:foil set:aaa').tiles).toEqual(['bolt']);
    expect(find('Tunder Bolt').tiles).toEqual(['bolt', 'foil']);
    expect(c.search('frei:ja', 'en').unknown).toEqual(['frei:ja']);
  });
  it('asks one and the same pile for place, condition and number', () => {
    expect(find('zustand:pl', 'box').tiles).toEqual([]);
    expect(find('menge>=2', 'box').tiles).toEqual([]);
    expect(find('zustand:pl')).toMatchObject({ tiles: ['bolt'], cards: 2, piles: ['bolt-d'] });
    expect(find('in:fo -zustand:nm').tiles).toEqual(['bolt']);
    expect(find('').piles).toBeNull();
    // Stacked by name, all versions of a card count together.
    expect(c.searchOwned('menge>=4', null, { by: 'added', desc: true }, 'en', true)).toMatchObject({ cards: 4 });
    expect(find('menge>=4').tiles).toEqual([]);
  });
  it('sorts by the name on the card, umlauts and all', () => expect(find('', null, 'name').tiles).toEqual(['foil', 'lost', 'bolt']));
  it('counts and values what is shown, but not proxies', () => {
    expect(find('')).toMatchObject({ cards: 5, value: 7.5 });
    expect(find('', 'd')).toMatchObject({ tiles: ['bolt', 'foil'], cards: 3, value: 5 });
    expect(find('', null, 'value').tiles[0]).toBe('foil');
  });
  it('sorts both ways, with what has no price or set last', () => {
    expect(find('', null, 'value').tiles).toEqual(['foil', 'bolt', 'lost']);
    expect(find('', null, 'value', false).tiles).toEqual(['bolt', 'foil', 'lost']);
    expect(find('', null, 'added', false).tiles).toEqual(['lost', 'foil', 'bolt']);
    expect(find('', null, 'qty', false).tiles.at(-1)).toBe('bolt');
    expect(find('', null, 'number', true).tiles.at(-1)).toBe('lost');
    expect(c.searchOwned('', null, { by: 'qty', desc: false }, 'en', true).tiles[0]).toBe('lost');
  });
  it('can show all printings of a card as one', () => {
    const f = c.searchOwned('', null, orderBy('added'), 'de', true);
    expect(f).toMatchObject({ cards: 5, value: 7.5 });
    expect(f.tiles).toHaveLength(2);
    // The German copy gives the picture, whatever is added to the English one.
    expect(f.groups![f.tiles[0]!]).toEqual({ tiles: ['foil', 'bolt'], low: 2.5, high: 9 });
    expect(f.tiles[1]).toBe('lost');
    expect(Object.values(c.searchOwned('is:foil', null, orderBy('qty'), 'en', true).groups!)).toEqual([{ tiles: ['foil'], low: 9, high: 9 }]);
  });
  it('finds the cards of a deck, there or not', () => {
    const at = (q: string) => { const { tiles, names } = c.searchDeck(q, 'd', ['Paper Crane', 'Hidden Ace', 'Nobody Knows']); return [tiles.sort(), names.sort()]; };
    expect(at('t:instant')).toEqual([['bolt', 'foil'], []]);
    expect(at('t:creature')).toEqual([[], ['Paper Crane']]);
    expect(at('ace')).toEqual([[], ['Hidden Ace']]);
    // Any printing will do for a card that is not there, but one that is there counts as it is.
    expect(at('set:bbb')).toEqual([[], ['Paper Crane']]);
    // Only real copies have a language, a finish or a condition.
    expect(at('lang:de')).toEqual([['foil'], []]);
    expect(at('-is:foil')).toEqual([['bolt'], []]);
    // A slip of the finger is forgiven only if nothing matches as typed.
    expect(at('Papr Crane')).toEqual([[], ['Paper Crane']]);
    expect(at('Tunder Bolt')).toEqual([['bolt', 'foil'], []]);
    expect(at('Den Mother')).toEqual([[], []]);
    expect(c.searchDeck('quatsch:ja', 'd', []).unknown).toEqual(['quatsch:ja']);
  });
  it('answers by id, in the language of the card, and admits what it does not know', () => {
    expect(c.ownedRows(['foil', 'nobody', 'lost'])).toMatchObject([{ id: 'foil', local: 'Donnerschlag', eur: 9 }, null, { id: 'lost', name: 'Gone From Catalogue', o: null, img: false }]);
  });
});

describe('matching lists', () => {
  const look = (x: Partial<Lookup>) => c.resolve([{ name: '', set: '', setName: '', cn: '', sid: '', finish: 'nonfoil', lang: '', ...x }])[0]!;
  it('goes from the id over set and number to the name', () => {
    expect(look({ sid: 'de-1' })).toMatchObject({ match: { set: 'aaa', cn: '10' }, problem: null, lang: 'de' });
    expect(look({ set: 'aaa', cn: '10', name: 'Donnerschlag' })).toMatchObject({ match: { name: 'Thunder Bolt' }, problem: null, lang: 'de' });
    expect(look({ name: 'den mother' })).toMatchObject({ match: { name: 'Den Mother' }, problem: null });
    expect(look({ name: 'Thunder Bolt', setName: 'second set' })).toMatchObject({ match: { set: 'bbb', cn: '11' } });
  });
  it('trusts set and number over a name with something behind it', () => {
    expect(look({ set: 'aaa', cn: '10', name: 'Thunder Bolt (Borderless)' })).toMatchObject({ match: { name: 'Thunder Bolt' }, problem: null });
    expect(look({ set: 'aaa', cn: '10', name: 'Something in Klingon' })).toMatchObject({ match: { cn: '10' }, problem: 'spelling' });
    expect(look({ name: 'Moss Fox Token' })).toMatchObject({ match: { name: 'Moss Fox' } });
    expect(look({ name: 'Den Mother – protects the board', short: 'Den Mother' })).toMatchObject({ match: { name: 'Den Mother' }, problem: null });
  });
  it('says when a name was only similar, even if several printings fit', () => {
    expect(look({ name: 'Thunder Blot' })).toMatchObject({ match: { name: 'Thunder Bolt' }, problem: 'several', guessed: true });
    expect(look({ name: 'Thunder Bolt' }).guessed).toBeUndefined();
  });
  it('asks when it is not sure', () => {
    expect(look({ name: 'Thunder Bolt' })).toMatchObject({ problem: 'several', options: { length: 3 } });
    expect(look({ name: 'Den Mothre' })).toMatchObject({ match: { name: 'Den Mother' }, problem: 'spelling' });
    expect(look({ set: 'aaa', cn: '10', name: 'Thunder Blot' })).toMatchObject({ match: { name: 'Thunder Bolt' }, problem: 'spelling' });
    expect(look({ set: 'aaa', cn: '10', name: 'Den Mother' }).match).toMatchObject({ name: 'Den Mother' });
    expect(look({ set: 'aaa', cn: '10', finish: 'foil' })).toMatchObject({ problem: 'finish' });
    expect(look({ name: 'Zzyzx Qwrt' })).toEqual({ match: null, problem: 'missing', options: [] });
  });
});

describe('facts for decks', () => {
  it('knows what the rules need, by exact name', () => {
    const [m, b] = c.facts(['Den Mother', 'Thunder Bolt', 'Nobody'], 'de');
    expect(m).toMatchObject({ name: 'Den Mother', local: 'Höhlenmutter', leads: true, partner: '', ci: 16, legal: expect.stringMatching(/^l/), limit: 1, tokens: [{ name: 'Moss Fox', pt: '1/1' }] });
    expect(b).toMatchObject({ mv: 1, eur: 2.5, localType: 'Spontanzauber' });
    // Asked in any order, twice, or for something that is only a token.
    const list = ['Thunder Bolt', 'Nobody', 'Moss Fox', 'Hidden Ace', 'Thunder Bolt'];
    expect(c.facts(list, 'en').map((x) => x.name)).toEqual(['Thunder Bolt', 'Moss Fox', 'Hidden Ace', 'Thunder Bolt']);
    expect(c.infos(list, 'en').map((x) => x.name)).toEqual(['Thunder Bolt', 'Moss Fox', 'Hidden Ace', 'Thunder Bolt']);
    expect(c.infos([], 'en')).toEqual([]);
    expect(c.facts(['Hidden Ace', 'Paper Crane'], 'en').map((x) => [x.legal[0], x.gc])).toEqual([['b', false], ['l', true]]);
  });
  it('lists all versions, those with the same picture first', () => {
    const v = c.versions('aaa', '10', 'de')!;
    expect([v.name, v.local, v.prints.length, v.prints[0]!.same]).toEqual(['Thunder Bolt', 'Donnerschlag', 3, true]);
    expect(c.versions('zzz', '1', 'de')).toBeNull();
  });
});

describe('browsing the catalogue', () => {
  const shown = (q: string, o: Parameters<Catalog['search']>[2]) => { const f = c.search(q, 'en', o); return c.rows(f.ids, f.prints, 'en').map((r, i) => `${r.name} ${r.set} ${(f.cns?.[i] ?? r.cn).split('/').at(-1)}`); };
  it('shows one tile per card, or every version', () => {
    expect(shown('thunder', {})).toHaveLength(1);
    expect(shown('thunder', { each: true, order: orderBy('new') })).toEqual(['Thunder Bolt ggg 1', 'Thunder Bolt bbb 11', 'Thunder Bolt aaa 10']);
    expect(shown('thunder', { each: true, order: { by: 'new', desc: false } })).toEqual(['Thunder Bolt aaa 10', 'Thunder Bolt bbb 11', 'Thunder Bolt ggg 1']);
  });
  it('orders a set by number and keeps tokens apart', () => {
    expect(shown('', { set: 'bbb', each: true })).toEqual(['Paper Crane bbb 7', 'Thunder Bolt bbb 11']);
    expect(shown('', { set: 'bbb', each: true, order: { by: 'number', desc: true } })).toEqual(['Thunder Bolt bbb 11', 'Paper Crane bbb 7']);
    expect(shown('crane', { set: 'bbb' })).toEqual(['Paper Crane bbb 7']);
    expect(c.search('', 'en', { set: 'bbb', each: true }).cns).toEqual(['bbb/7', 'bbb/11']);
    expect(c.search('', 'en', { set: 'bbb' }).cns).toEqual(['bbb/7', 'bbb/11']);
    expect(c.search('', 'en', { set: 'aaa', each: true }).ids).toHaveLength(3);
    expect(shown('', { set: 'aaa', tokens: true }).map((x) => x.split(' aaa')[0])).toEqual(['Moss Fox']);
  });
  it('sorts by price with the unpriced last, and by mana value', () => {
    const up = shown('', { order: { by: 'price', desc: false }, each: true }), down = shown('', { order: { by: 'price', desc: true }, each: true });
    expect(up[0]).toMatch(/^Thunder Bolt/);
    expect(down.slice(0, 1)[0]).toMatch(/^Thunder Bolt/);
    expect(shown('', { order: orderBy('mv') })[0]).toMatch(/^Thunder Bolt/);
  });
  it('finds the best offer for a wish', () => {
    const [any, exact] = c.offers([{ name: 'Thunder Bolt' }, { name: 'Thunder Bolt', set: 'ggg', cn: '1' }, { name: 'Nobody' }], 'en');
    expect([any!.eur, exact!.set]).toEqual([Math.min(...c.card(any!.o)!.prints.flatMap((p) => [p.eur ?? 1e9, p.eurFoil ?? 1e9])), 'ggg']);
  });
});
