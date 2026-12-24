import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import init from '@sqlite.org/sqlite-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { CoreBuilder, LangBuilder, kindOf } from '../pipeline/convert.ts';
import type { SfCard } from '../pipeline/convert.ts';
import { Catalog } from '../src/data/catalog.ts';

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
