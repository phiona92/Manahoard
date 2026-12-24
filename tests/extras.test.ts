import { describe, expect, it } from 'vitest';
import { WISH, allocate, slot } from '../src/domain/decks.ts';
import { before, movers, ticks } from '../src/domain/history.ts';
import { UNSORTED, stockOf } from '../src/domain/stock.ts';
import { decodeWants, encodeWants, wantsIn } from '../src/domain/trade.ts';
import { styleOf } from '../pipeline/convert.ts';
import type { SfCard } from '../pipeline/convert.ts';
import { stylesOf } from '../src/data/schema.ts';

describe('trading', () => {
  it('brings the wishes across, each once', async () => {
    const code = await encodeWants({ name: 'Kim', want: ['Sol Ring', 'Lim-Dûl’s Vault', 'Fire // Ice', 'Sol Ring'] });
    expect(await decodeWants(wantsIn(`https://x.y/Manahoard/#trade=${code}`)!)).toEqual({ name: 'Kim', want: ['Fire // Ice', 'Lim-Dûl’s Vault', 'Sol Ring'] });
  });
  it('refuses anything else', async () => {
    expect(wantsIn('https://x.y/#deck=abc')).toBeNull();
    await expect(decodeWants('garbage')).rejects.toThrow();
  });
});

describe('the value over time', () => {
  const day = (d: string, prices = true) => ({ day: `2026-12-${d}`, value: 1, cards: 1, ...(prices ? { prices: {} } : {}) });
  it('compares with a week ago, or as far back as there are prices', () => {
    expect(before([day('01'), day('10'), day('15'), day('20')], 7)?.day).toBe('2026-12-10');
    expect(before([day('18'), day('20')], 7)?.day).toBe('2026-12-18');
    expect(before([day('01', false), day('20')], 7)).toBeNull();
    expect(before([], 7)).toBeNull();
  });
  it('tells what prices did, whatever was bought in between', () => {
    const r = movers({ a: 300, b: 50, c: 900 }, { a: 100, b: 60 }, new Map([['a', 2], ['b', 1], ['c', 1]]));
    expect(r).toEqual({ total: 390, moves: [{ id: 'a', then: 100, now: 300, sum: 400 }, { id: 'b', then: 60, now: 50, sum: -10 }] });
  });
  it('picks round steps that cover the values', () => {
    for (const [a, b] of [[1155.9, 1160.2], [0, 7], [3, 3], [980, 2400]] as const) { const t = ticks(a, b); expect(t[0]!).toBeLessThanOrEqual(a); expect(t.at(-1)!).toBeGreaterThanOrEqual(b); expect(t.length).toBeLessThanOrEqual(6); expect(t.length).toBeGreaterThan(1); }
    expect(ticks(980, 2400)).toEqual([500, 1000, 1500, 2000, 2500]);
  });
});

it('keeps wishes out of the way of decks', () => {
  const stock = stockOf([{ id: '1', batch: '', at: '1', qty: 1, from: null, to: 'aaa|1|en|nonfoil|NM||unsorted', name: 'Ring' }]);
  const a = allocate([{ ...slot(WISH, 'main', 'Ring', 1), at: '' }], stock.values(), new Map([[UNSORTED.id, UNSORTED]]), { basics: true });
  expect([a.decks.size, a.planned.size, a.short.size]).toEqual([0, 0, 0]);
});

it('knows what makes a version special', () => {
  const c = (x: Partial<SfCard>) => stylesOf(styleOf({ border_color: 'black', frame: '2015', released_at: '2026-01-01', ...x } as SfCard));
  expect(c({})).toEqual([]);
  expect(c({ frame_effects: ['legendary', 'inverted'] })).toEqual([]);
  expect(c({ border_color: 'borderless', promo_types: ['boosterfun', 'surgefoil'] })).toEqual(['specialFoil', 'borderless']);
  expect(c({ frame: '1997' })).toEqual(['retro']);
  expect(c({ frame: '1997', released_at: '1999-01-01' })).toEqual([]);
  expect(c({ promo_types: ['serialized', 'doublerainbow'] })).toEqual(['serialized', 'specialFoil']);
  expect(c({ promo_types: ['boosterfun'] })).toEqual(['other']);
});
