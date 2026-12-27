import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blur } from '../scanner/image.ts';
import type { Quad } from '../scanner/image.ts';
import { Finder } from '../scanner/turbo/find.ts';
import type { Bytes, Find, Shot } from '../scanner/turbo/find.ts';
import { Follow, TINY } from '../scanner/turbo/follow.ts';
import { Kernel, TILE_BYTES } from '../scanner/turbo/kernel.ts';
import { CARD_H, CARD_W, RASTER_H, RASTER_W, UNIT, at, inv, mul, onto, pose, quadOf } from '../scanner/turbo/plane.ts';
import type { Mat } from '../scanner/turbo/plane.ts';
import { Tables } from '../scanner/turbo/table.ts';
import { unsettled } from '../src/domain/scans.ts';

/** Brightness of a made-up card at a place in millimetres: border, frame, an illustration of blobs, and text. */
function card(seed: number) {
  let s = seed * 7919 + 1;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, blobs = Array.from({ length: 34 }, () => [4 + rnd() * 55, 9 + rnd() * 42, 1.5 + rnd() * 6, rnd() * 260 - 130] as const), ink = Array.from({ length: 40 }, () => [6 + rnd() * 48, 57 + rnd() * 24, 2 + rnd() * 6] as const);
  return (x: number, y: number) => {
    let g = 18;
    if (x > 2.5 && x < 60.5 && y > 2.6 && y < 84.8) g = 165;
    if (x > 4.5 && x < 58.5 && y > 9.2 && y < 49.5) g = 125 + blobs.reduce((a, [bx, by, r, z]) => a + z * Math.exp(-((x - bx) ** 2 + (y - by) ** 2) / (2 * r * r)), 0);
    if (x > 4.5 && x < 58.5 && y > 55.5 && y < 81.5) g = ink.some(([a, b, l]) => x > a && x < a + l && Math.abs(y - b) < 0.8) ? 60 : 205;
    return Math.max(0, Math.min(255, g));
  };
}
type Laid = { seed: number; x: number; y: number; a: number };
const W = 960, H = 720;
/** A camera that looks at the table almost from above. */
const camera = (dx = 0, dy = 0, turn = 0, zoom = 1): Mat => { const c = Math.cos(turn) * 3 * zoom, s = Math.sin(turn) * 3 * zoom; return mul([1, 0, W / 2, 0, 1, H / 2, 0, 0, 1], [c, -s, dx, s, c, dy, 0.00012, 0.00008, 1]); };
/** What it sees; later cards lie on top. */
function photo(cards: Laid[], view: Mat, w = W, h = H, back = 95): Bytes {
  const g = { w, h, d: new Float32Array(w * h).map((_, i) => back + ((i * 7919) % 11)) }, k = W / w;
  for (const c of cards) {
    const m = mul(view, pose(c.x, c.y, c.a)), to = inv(m), look = card(c.seed), q = quadOf(m).map((p) => ({ x: p.x / k, y: p.y / k }));
    for (let y = Math.max(0, Math.floor(Math.min(...q.map((p) => p.y)))); y < Math.min(h, Math.max(...q.map((p) => p.y))); y++) for (let x = Math.max(0, Math.floor(Math.min(...q.map((p) => p.x)))); x < Math.min(w, Math.max(...q.map((p) => p.x))); x++) {
      const p = at(to, (x + 0.5) * k, (y + 0.5) * k);
      if (p.x > 0 && p.y > 0 && p.x < CARD_W && p.y < CARD_H) g.d[y * w + x] = look(p.x, p.y);
    }
  }
  return { w, h, d: Uint8Array.from(blur(g, 0.7).d) };
}

const COUNT = 60, UNKNOWN = 200;
const module = new WebAssembly.Module(readFileSync(new URL('../scanner/turbo/kernel.wasm', import.meta.url)));
const maker = new Kernel(module, new Uint8Array(0)), tiles = new Uint8Array(COUNT * TILE_BYTES);
for (let i = 0; i < COUNT; i++) {
  const look = card(i), raster = new Uint8Array(RASTER_W * RASTER_H);
  for (let y = 0; y < RASTER_H; y++) for (let x = 0; x < RASTER_W; x++) raster[y * RASTER_W + x] = look(((x + 0.5) * CARD_W) / RASTER_W, ((y + 0.5) * CARD_H) / RASTER_H);
  tiles.set(maker.tilesOf(raster), i * TILE_BYTES);
}
const ids = Int32Array.from({ length: COUNT }, (_, i) => i + 1), finder = new Finder(new Kernel(module, tiles), ids);
const names = (l: { look: number }[]) => l.map((x) => x.look).sort((a, b) => a - b);
const row: Laid[] = [[3, -100, -50, 0.03], [8, -28, -48, -0.05], [21, 45, -50, 0.4], [34, -95, 52, 1.6], [40, 5, 55, -0.02]].map(([seed, x, y, a]) => ({ seed, x, y, a }) as Laid);

describe('many cards in one picture', () => {
  it('names all of them, whatever way they lie', () => {
    const s = finder.run(photo(row, camera()));
    expect(names(s.cards)).toEqual([3, 8, 21, 34, 40]);
    // The outline is that of the card, not of the frame inside it.
    for (const c of row) {
      const q = quadOf(mul(camera(), pose(c.x, c.y, c.a))), f = s.cards.find((x) => x.look === c.seed)!;
      expect(Math.max(...f.q.map((p, i) => Math.hypot(p.x - q[i]!.x, p.y - q[i]!.y)))).toBeLessThan(4);
    }
  });
  it('names a card that is partly covered', () => {
    const s = finder.run(photo([...row, { seed: 50, x: 5, y: 82, a: 0.05 }], camera()));
    expect(names(s.cards)).toEqual([3, 8, 21, 34, 40, 50]);
    expect(s.cards.find((c) => c.look === 40)!.seen).toBeLessThan(1);
  });
  it('tells when another printing looks much the same', () => {
    // Look 59 becomes a printing of card 3 with the same picture and another lower half.
    const twin = tiles.slice(), cardOf = ids.slice();
    twin.copyWithin(59 * TILE_BYTES, 3 * TILE_BYTES, 3 * TILE_BYTES + 80);
    cardOf[59] = cardOf[3]!;
    const s = new Finder(new Kernel(module, twin), cardOf).run(photo(row, camera()));
    expect(names(s.cards)).toEqual([3, 8, 21, 34, 40]);
    expect(names(s.cards.filter((c) => c.rival))).toEqual([3]);
  });
  it('knows whether the number at the bottom can be read', () => {
    const s = finder.run(photo([...row, { seed: 50, x: 5, y: 82, a: 0.05 }], camera()));
    // Card 50 lies on the line of card 40, and its own is outside the picture.
    expect(names(s.cards.filter((c) => !c.foot))).toEqual([40, 50]);
  });
  it('leaves places alone that were read in vain', () => {
    const f = new Finder(new Kernel(module, tiles), ids), g = photo(row, camera()), first = f.run(g), known = first.cards.map((c, i) => ({ key: i, m: c.m, look: c.look }));
    const again = [1, 2, 3].map(() => f.run(g, { known, moved: UNIT }));
    expect(names(again[2]!.cards)).toEqual([3, 8, 21, 34, 40]);
    expect(again[2]!.reads).toBeLessThanOrEqual(again[0]!.reads);
  });
  it('reports a card nobody knows instead of guessing', () => {
    const s = finder.run(photo([...row, { seed: UNKNOWN, x: 95, y: 55, a: 0 }], camera()), { doubts: true });
    expect(names(s.cards)).toEqual([3, 8, 21, 34, 40]);
    expect(s.doubts).toHaveLength(1);
    expect(s.doubts[0]!.looks.length).toBeGreaterThan(1);
    const m = mul(camera(), pose(95, 55, 0)), mid = at(m, CARD_W / 2, CARD_H / 2), q = s.doubts[0]!.q;
    expect(Math.hypot((q[0].x + q[2].x) / 2 - mid.x, (q[0].y + q[2].y) / 2 - mid.y)).toBeLessThan(6);
  });
  it('sees nothing on an empty table', () => {
    const s = finder.run(photo([], camera()), { doubts: true });
    expect([s.cards, s.doubts, s.plane]).toEqual([[], [], null]);
  });
});

describe('the table', () => {
  /** Lets the camera look several times and returns which cards were counted. */
  const watch = (t: Tables, views: { cards: Laid[]; view: Mat; moved?: Mat | null }[]) => views.flatMap(({ cards, view, moved }) => names(t.see(finder.run(photo(cards, view), { known: t.known(moved ?? null), doubts: true }), W, H).cards));
  it('counts every card once while the camera moves', () => {
    const t = new Tables(), a = camera(), b = camera(-60, 20, 0.2, 1.1), c = camera(30, -20, -0.15);
    expect(watch(t, [{ cards: row, view: a }])).toEqual([]);
    expect(watch(t, [{ cards: row, view: b, moved: mul(b, inv(a)) }]).sort((x, y) => x - y)).toEqual([3, 8, 21, 34, 40]);
    // Once with and once without knowing how it moved.
    expect(watch(t, [{ cards: row, view: c, moved: mul(c, inv(b)) }, { cards: row, view: a }])).toEqual([]);
    expect(t.count).toBe(5);
    expect(t.cards).toHaveLength(5);
  });
  it('counts a second copy but not a card that was moved', () => {
    const t = new Tables(), v = camera(), one = { cards: row, view: v, moved: UNIT };
    watch(t, [one, one]);
    const copy = { cards: [...row, { seed: 8, x: 95, y: 55, a: 0 }], view: v, moved: UNIT };
    expect(watch(t, [copy, copy])).toEqual([8]);
    const elsewhere = { cards: row.map((c) => (c.seed === 3 ? { ...c, x: -110, y: -40, a: 0.5 } : c)).concat({ seed: 8, x: 95, y: 55, a: 0 }), view: v, moved: UNIT };
    expect(watch(t, [elsewhere, elsewhere])).toEqual([]);
    expect(t.count).toBe(6);
  });
  it('starts anew with other cards, and knows the old ones again', () => {
    const t = new Tables(), v = camera(), next = row.map((c, i) => ({ ...c, seed: 10 + i })), first = { cards: row, view: v }, second = { cards: next, view: v };
    watch(t, [first, first]);
    expect(watch(t, [second, second]).sort((a, b) => a - b)).toEqual([10, 11, 12, 13, 14]);
    expect(t.count).toBe(5);
    expect(watch(t, [first, first])).toEqual([]);
  });
  it('joins two tables that turn out to be one', () => {
    const t = new Tables(), q: Quad = quadOf(UNIT);
    // The camera sees cards 1 to 9 in a row, but only those from `a` to `b`, and never knows how it has moved.
    const look = (a: number, b: number) => t.see({ cards: Array.from({ length: b - a + 1 }, (_, i): Find => ({ m: UNIT, q, look: a + i, card: a + i, v: 900, t: [(i - (b - a) / 2) * 70, 0, 0], seen: 1, foot: true, rival: false, key: null })), doubts: [], plane: mul(camera(), [0.5, 0, 0, 0, 0.5, 0, 0, 0, 1]), missing: [], ms: 0, reads: 0 }, W, H);
    const all = [[1, 4], [1, 4], [6, 9], [6, 9], [3, 8], [3, 8], [1, 6], [1, 6], [4, 9]].map(([a, b]) => look(a!, b!));
    const counted = all.flatMap((n) => n.cards.map((c) => c.key)), gone = all.flatMap((n) => n.twins.map((x) => x.gone));
    expect(counted.length - gone.length).toBe(9);
    expect(new Set(gone).size).toBe(gone.length);
    expect(t.count).toBe(9);
  });
  it('asks about an unknown card once, and takes it back when it gets a name', () => {
    const t = new Tables(), q: Quad = quadOf(UNIT), find = (look: number, x: number): Find => ({ m: UNIT, q, look, card: look, v: 900, t: [x, 0, 0], seen: 1, foot: true, rival: false, key: null });
    const shot = (cards: Find[], doubt: boolean): Shot => ({ cards, doubts: doubt ? [{ q, t: [140, 0, 0], looks: [5, 6], edge: 3.5 }] : [], plane: camera(), missing: [], ms: 0, reads: 0 });
    const asked = [1, 2, 3, 4, 5].map(() => t.see(shot([find(1, 0), find(2, 70)], true), W, H).doubts.length);
    expect(asked.reduce((a, b) => a + b, 0)).toBe(1);
    const key = t.doubts[0]!.key, named = [1, 2].map(() => t.see(shot([find(1, 0), find(2, 70), find(9, 140)], false), W, H));
    expect(named.flatMap((n) => n.solved.map((s) => s.doubt))).toEqual([key]);
    expect(t.doubts).toEqual([]);
  });
});

describe('following the picture', () => {
  it('tells how it moved, to a fraction of a pixel', () => {
    const w = TINY, h = (TINY * H) / W, a = camera(), f = new Follow();
    f.keep(photo(row, a, w, h));
    for (let i = 1; i <= 8; i++) {
      const b = camera(-6 * i, 4 * i, 0.012 * i, 1 + 0.01 * i), m = f.track(photo(row, b, w, h))!, truth = mul(b, inv(a));
      for (const [x, y] of [[100, 100], [860, 620]] as const) { const p = at(m, x / W, y / W), q = at(truth, x, y); expect(Math.hypot(p.x * W - q.x, p.y * W - q.y)).toBeLessThan(2.5); }
    }
  });
  it('admits that it is lost', () => {
    const w = TINY, h = (TINY * H) / W, f = new Follow();
    f.keep(photo(row, camera(), w, h));
    expect(f.track(photo(row.map((c, i) => ({ ...c, seed: 20 + i, x: c.y, y: c.x })), camera(), w, h))).toBeNull();
  });
});

it('solves for the plane between two outlines', () => {
  const q: Quad = [{ x: 10, y: 12 }, { x: 90, y: 20 }, { x: 84, y: 130 }, { x: 5, y: 120 }], m = onto(CARD_W, CARD_H, q);
  quadOf(m).forEach((p, i) => { expect(p.x).toBeCloseTo(q[i]!.x, 6); expect(p.y).toBeCloseTo(q[i]!.y, 6); });
});
it('puts cards without a name before those without a printing', () => {
  expect(unsettled([{ open: false }, { open: true }, { open: false, doubt: [] }])).toEqual([{ open: false, doubt: [] }, { open: true }]);
});
