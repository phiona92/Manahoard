import { describe, expect, it } from 'vitest';
import { isOldRead, readCopyright, writeLine } from '../scanner/copyright.ts';
import { imprint, oldImprint } from '../scanner/imprint.ts';
import { isRead, picture, readLine } from '../scanner/line.ts';
import type { Imprint, Piece } from '../scanner/line.ts';
import { TYPE_BOX, TYPE_WIDE, isClear, readTongue, writeType } from '../scanner/typeline.ts';
import { TYPE_LANGS, TYPE_WORDS } from '../scanner/typewords.ts';
import { settle } from '../src/domain/scans.ts';

const p = (set: string, cn: string, rarity = 2) => imprint({ set, cn, rarity, basic: false })!;
/** A drawn strip as the camera would deliver it, slightly off in size and place, with some noise. */
function strip(first: Piece[], set: string, mark: string, lang: string) {
  const g = picture([...first, [set, 0, 1], [mark, mark === '★' ? 3.3 : 3.6, 1], [lang, 4.86, 1]], { x: 63, y: 60, cap: 14.7, soft: 1.1 }, 380, 190);
  let s = 7;
  return { ...g, d: g.d.map((v) => 25 + v * 0.7 + ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 24) };
}
const modern = (rarity: string, n: string): Piece[] => [[rarity, 0, 0], [n, 2.09, 0]];
const read = (g: ReturnType<typeof strip>, ...o: Imprint[]) => readLine(g, 880, o);

describe('reading the collector line', () => {
  it('finds number, set and language', () => {
    const r = read(strip(modern('R', '0033'), 'FRC', '•', 'DE'), p('one', '30'), p('frc', '33'), p('frc', '38'), p('brc', '83'))!;
    expect(r.ranked[0]!.keys).toEqual(['frc/33']);
    expect([isRead(r), r.lang, r.foil, r.list]).toEqual([true, 'de', false, false]);
  });
  it('knows the way it was printed before 2023, and the star of foils', () => {
    const r = read(strip([['179/264', 0, 0], ['C', 7.75, 0]], 'DTK', '★', 'EN'), p('dtk', '179', 0), p('dtk', '119', 0), p('m15', '179', 0), p('ktk', '19', 0))!;
    expect(r.ranked[0]!.keys).toEqual(['dtk/179']);
    expect([isRead(r), r.lang, r.foil]).toEqual([true, 'en', true]);
  });
  it('reads narrow set codes, which are printed with wide gaps', () => {
    const wide: Piece[] = [['I', 0, 1], ['N', 0.8, 1], ['R', 2.2, 1]];
    const g = picture([...modern('U', '0043'), ...wide, ['•', 3.75, 1], ['DE', 4.86, 1]], { x: 63, y: 60, cap: 14.7, soft: 1.1 }, 380, 190);
    const of = (set: string, cn: string, released: string) => imprint({ set, cn, released, rarity: 1, basic: false })!;
    const r = read({ ...g, d: g.d.map((v) => 25 + v * 0.7) }, of('emn', '45', '2016-07-22'), of('inr', '43', '2025-01-24'), of('inr', '350', '2025-01-24'), of('plst', 'INR-43', '2026-10-19'))!;
    expect(r.ranked[0]!.keys).toEqual(['inr/43', 'plst/INR-43']);
    expect([isRead(r), r.lang]).toEqual([true, 'de']);
  });
  it('is not sure if the printing is none of those it knows, or there is nothing to read', () => {
    const r = read(strip(modern('R', '0033'), 'FRC', '•', 'DE'), p('one', '30'), p('mom', '121'), p('ltr', '456'));
    expect(!!r && isRead(r)).toBe(false);
    const empty = read({ w: 380, h: 190, d: new Float32Array(380 * 190).fill(30) }, p('frc', '33'));
    expect(!!empty && isRead(empty)).toBe(false);
  });
});

describe('what a printing says', () => {
  it('follows The List and promos back to their set', () => {
    expect(p('plst', 'MH2-222')).toMatchObject({ key: 'plst/MH2-222', set: 'MH2', num: '222' });
    expect(p('pemn', '200s')).toMatchObject({ set: 'EMN', num: '200' });
    expect(imprint({ set: 'fra', cn: '282', rarity: 0, basic: true })).toMatchObject({ rarity: 'L' });
    expect([['2016-07-22', false], ['2023-02-10', undefined], ['2025-01-24', true]].map(([d]) => imprint({ set: 'emn', cn: '1', released: d as string, rarity: 0, basic: false })!.now)).toEqual([false, undefined, true]);
    expect(imprint({ set: 'xyz', cn: 'A', rarity: 0, basic: false })).toBeNull();
  });
  it('settles printings with the same line', () => {
    const prints = [{ set: 'plst', cn: 'MH2-222' }, { set: 'pmh2', cn: '222p' }, { set: 'mh2', cn: '222' }];
    const ranked = [{ keys: prints.map((x) => `${x.set}/${x.cn}`), score: 1 }];
    expect(settle(prints, { ranked, list: false })).toEqual({ print: prints[2], open: false });
    expect(settle(prints, { ranked, list: true })).toEqual({ print: prints[0], open: false });
    expect(settle(prints, { ranked: [{ keys: ['aaa/1'], score: 1 }], list: false })).toBeNull();
  });
});

describe('reading the copyright line of older cards', () => {
  const o = (key: string, of: number, released: string) => { const [set, cn] = key.split('/') as [string, string]; return oldImprint({ set, cn, released }, of)!; };
  const options = [o('mrd/75', 306, '2003-10-02'), o('mrd/76', 306, '2003-10-02'), o('m10/75', 249, '2009-07-17'), o('rtr/75', 274, '2012-10-05')];
  /** Light text on dark or the other way round, at an angle, with noise. */
  const photo = (key: string, year: number, after: 'inc' | 'llc' | 'none', dark = false) => {
    const g = writeLine(key, year, after, { w: 1000, h: 170, x: 230, y: 60, size: 0.64, slope: 0.006 });
    let s = 7;
    return { ...g, d: g.d.map((v) => (dark ? 190 - v * 0.5 : 40 + v * 0.5) + ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 20) };
  };
  it('finds number, size of the set and year', () => {
    for (const [text, year, after, want, dark] of [['75/306', 2003, 'inc', 'mrd/75', false], ['75/249', 2009, 'llc', 'm10/75', true], ['75/274', 2012, 'none', 'rtr/75', false], ['76/306', 2003, 'inc', 'mrd/76', true]] as const) {
      const r = readCopyright(photo(text, year, after, dark), 1000, options)!;
      expect([r.ranked[0]!.keys, isOldRead(r)]).toEqual([[want], true]);
    }
  });
  it('is not sure without a line, or if the number is none of those it knows', () => {
    expect(readCopyright({ w: 1000, h: 170, d: new Float32Array(170_000).fill(40) }, 1000, options)).toBeNull();
    const r = readCopyright(photo('212/350', 2001, 'inc'), 1000, options);
    expect(!!r && isOldRead(r)).toBe(false);
  });
  it('asks only printings that carry such a line', () => {
    expect(oldImprint({ set: '8ed', cn: '163★', released: '2003-07-28' }, 350)).toMatchObject({ num: '163', of: 350 });
    for (const p of [{ set: '5ed', cn: '12', released: '1997-03-24' }, { set: 'm15', cn: '12', released: '2014-07-18' }, { set: 'wc01', cn: '12', released: '2001-08-08' }, { set: 'unh', cn: 'A', released: '2004-11-19' }]) expect(oldImprint(p, 100)).toBeNull();
  });
});

describe('telling the language by the type line', () => {
  const box = (text: string, face: 0 | 1, dark = false) => {
    const g = writeType(text, face, { w: Math.round((TYPE_BOX[2] - TYPE_BOX[0]) * TYPE_WIDE), h: Math.round(((TYPE_BOX[3] - TYPE_BOX[1]) * TYPE_WIDE * 88) / 63), x: 0.09, y: 40 });
    let s = 7;
    return { ...g, d: g.d.map((v) => (dark ? 200 - v * 0.6 : 40 + v * 0.6) + ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 20) };
  };
  it('knows German from English in both frames', () => {
    for (const [text, face, dark, type, want] of [['Kreatur', 0, false, 'Creature — Zombie', 'de'], ['Creature', 0, false, 'Creature — Zombie', 'en'], ['Artefaktkreatur', 1, true, 'Artifact Creature — Golem', 'de'], ['Summon Elf', 0, false, 'Creature — Zombie', 'en'], ['Basic Land', 1, true, 'Basic Land — Swamp', 'en']] as const) {
      const r = readTongue(box(text, face, dark), TYPE_WIDE, type, ['en', 'de'])!;
      expect([text, r.ranked[0]!.langs, isClear(r)]).toEqual([text, [want], true]);
    }
  });
  it('does not guess where languages say the same, or nothing is to be seen', () => {
    const r = readTongue(box('Land', 1, true), TYPE_WIDE, 'Land', ['en', 'de']);
    expect(r).toBeNull();
    const none = readTongue({ w: 381, h: 102, d: new Float32Array(381 * 102).fill(90) }, TYPE_WIDE, 'Creature — Elf', ['en', 'de']);
    expect(!!none && isClear(none)).toBe(false);
  });
  it('has words for every type in every language, and letters for all of them', () => {
    for (const w of Object.values(TYPE_WORDS)) { expect(w).toHaveLength(TYPE_LANGS.length); for (const x of w.flatMap((y) => y.split('|'))) { expect(x).not.toBe(''); for (const f of [0, 1] as const) expect(() => box(x.replace('*', ''), f)).not.toThrow(); } }
  });
});
