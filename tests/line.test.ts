import { describe, expect, it } from 'vitest';
import { imprint } from '../scanner/imprint.ts';
import { isRead, picture, readLine } from '../scanner/line.ts';
import type { Imprint, Piece } from '../scanner/line.ts';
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
