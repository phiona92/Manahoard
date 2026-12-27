/**
 * Finds and names all cards in one picture, also partly covered ones. The first card that can be named gives away how the
 * table lies: on that plane all cards have the same size, so from then on a single corner is enough to know where a card
 * must be. What a named card shows is explained and not searched again.
 */
import type { Point, Quad } from '../image.ts';
import type { Kernel } from './kernel.ts';
import { TILE_BYTES } from './kernel.ts';
import { CARD_H as H, CARD_W as W, RASTER_H, RASTER_W, UNIT, at, inv, lay, mul, onto, pose, quadOf, solve } from './plane.ts';
import type { Mat } from './plane.ts';

/** Brightness, one byte per pixel. */
export interface Bytes { d: Uint8Array; w: number; h: number }
/** How many of a tile's bits count, the strongest ones. */
const KEEP = 24;
/** A card is named if it fits this well, and this much better than any other. */
const FIT = 150, LEAD = 100, SHARE = 0.45;
/** Another printing that comes closer than this share may be the right one: often only the frame differs. */
const RIVAL = 0.45;
const sure = (r: Named) => r.v >= FIT && r.lead >= LEAD && r.lead >= SHARE * r.v;
const RASTER: Mat = [W / RASTER_W, 0, 0, 0, H / RASTER_H, 0, 0, 0, 1];
/** Where the tiles lie, in shares of 1/160 of the card's width. */
const TX = [13, 39, 64, 90, 115, 13, 39, 64, 90, 115, 13, 39, 64, 90, 115, 13, 39, 64, 90, 115, 13, 47, 81, 115, 13, 47, 81, 115, 13, 47, 81, 115];
const TY = [26, 26, 26, 26, 26, 48, 48, 48, 48, 48, 70, 70, 70, 70, 70, 92, 92, 92, 92, 92, 128, 128, 128, 128, 152, 152, 152, 152, 180, 180, 180, 180];
/** Pictures for which a place is left alone at most, after nothing could be named there. */
const VAIN = 6;
const MAX_LINES = 6000;
const { hypot, abs } = Math;

interface Named { v: number; lead: number; look: number; card: number }
/** A card found in the picture. */
export interface Find {
  /** Millimetres of the card -> picture. */ m: Mat; q: Quad; look: number; card: number;
  /** How well it fits. About 150 is just enough, 1500 is a card without a scratch. */ v: number;
  /** Middle in millimetres and angle on the table, see `Shot.plane`. */ t: [number, number, number];
  /** Share of the illustration that can be seen, and whether nothing lies on its lowest line. */ seen: number; foot: boolean;
  /** Another printing with the same illustration looks much the same. */ rival: boolean;
  /** Given by the caller, see `Known`. */ key: number | null;
}
interface Draft extends Find { /** Its outline is exact enough to tell how the table lies. */ exact: boolean; told: boolean }
/** Something that looks like a card but cannot be named. */
export interface Doubt { q: Quad; t: [number, number, number]; /** The likeliest ones, best first. */ looks: number[]; /** Share of the four sides that is clear, together. */ edge: number }
/** A card seen before and where it should be now. */
export interface Known { key: number; m: Mat; look: number }
export interface Shot { cards: Find[]; doubts: Doubt[]; /** Millimetres of the table -> picture. */ plane: Mat | null; /** Known cards that should be in the picture but are not. */ missing: number[]; ms: number; reads: number }

interface Line { x1: number; y1: number; x2: number; y2: number; len: number }
interface End { i: number; x: number; y: number; ux: number; uy: number; len: number }
interface Corner { x: number; y: number; a: End; b: End }
/** A place where nothing could be named: two corners, how often, and for how many pictures it is left alone. */
interface Vain { p: [number, number, number, number]; n: number; wait: number }
interface Spot { cx: number; cy: number; a: number; w: number; pre: number; sum: number; m: Mat }

export class Finder {
  private w = 0; private h = 0; /** Pixels there is memory for. */ private room = 0;
  private g = 0; private b = 0; private gx = 0; private gy = 0; private mag = 0; private seg = 0; private xy = 0; private hidden = 0; private poly = 0;
  private GX = new Int16Array(); private GY = new Int16Array();
  private plane: Mat = UNIT;
  private tried: [number, number, number, number][] = [];
  private doubts: Doubt[] = [];
  private vain: Vain[] = []; private vainNow: Vain[] = [];
  private half: Finder | null = null;
  private reads = 0;
  private looks: Map<number, number[]> | null = null;
  private k: Kernel; private cardOf: ArrayLike<number>;
  /** `cardOf` tells which card each look belongs to. */
  constructor(k: Kernel, cardOf: ArrayLike<number>) { this.k = k; this.cardOf = cardOf; }

  private setup(g: Bytes) {
    const { k } = this, n = g.w * g.h, get = (v: number) => k.x.alloc(v);
    this.w = g.w; this.h = g.h;
    if (n > this.room) {
      this.room = n;
      [this.g, this.b, this.gx, this.gy, this.mag, this.seg, this.xy, this.hidden, this.poly] = [get(n), get(n), get(2 * n), get(2 * n), get(2 * n), get(28 * MAX_LINES), get(16), get(n), get(32)];
    }
    k.u8(this.g, n).set(g.d);
    k.u8(this.hidden, n).fill(0);
    // Asked for once, so the memory does not grow while views are in use.
    k.x.segments(8, 8, this.gx, this.gy, this.mag, 1e6, 1e6, this.seg, 0);
  }

  // ---- reading ----

  private straighten(m: Mat) {
    const { k } = this, { x } = k;
    k.f32(k.pose, 9).set(mul(m, RASTER));
    x.warp(this.b, this.w, this.h, k.pose, k.raster);
    x.integral(k.raster);
    x.tiles(k.q, k.m, 0, 0, 1, KEEP);
  }
  /** Reads the card lying at `m`. */
  private read(m: Mat, fine = false): Named | null {
    const { k } = this, { x } = k;
    this.straighten(m);
    this.reads++;
    const c = x.search(k.index, k.size, k.q, k.m, k.lut, fine ? 64 : 24, k.look, k.val);
    if (!c) return null;
    // The place is never exact, so the best looks are compared in slightly shifted positions.
    for (const s of [1, 0.97, 1.03]) for (const dx of [0, -4, 4]) for (const dy of [0, -4, 4]) {
      if (s === 1 && !dx && !dy) continue;
      x.tiles(k.q, k.m, dx, dy, s, KEEP);
      x.rescore(k.index, k.look, c, k.q, k.m, k.lut, k.val);
    }
    const val = k.i32(k.val, c), look = k.i32(k.look, c);
    let t = 0, next = 0;
    for (let i = 1; i < c; i++) if (val[i]! > val[t]!) t = i;
    const card = this.cardOf[look[t]!]!;
    for (let i = 0; i < c; i++) if (this.cardOf[look[i]!] !== card && val[i]! > next) next = val[i]!;
    return { v: val[t]!, lead: val[t]! - next, look: look[t]!, card };
  }
  /** How well a certain look fits at `m`. */
  private rate(m: Mat, look: number): number {
    const { k } = this;
    this.straighten(m);
    k.i32(k.look, 1)[0] = look;
    k.i32(k.val, 1)[0] = -9999;
    k.x.rescore(k.index, k.look, 1, k.q, k.m, k.lut, k.val);
    return k.i32(k.val, 1)[0]!;
  }
  /** Whether another picture of the same card fits nearly as well. */
  private rival(c: Draft): boolean {
    const { k } = this, { x } = k;
    if (!this.looks) {
      this.looks = new Map();
      for (let i = 0; i < this.cardOf.length; i++) { const l = this.looks.get(this.cardOf[i]!); if (l) l.push(i); else this.looks.set(this.cardOf[i]!, [i]); }
    }
    const all = this.looks.get(c.card)!;
    if (all.length < 2) return false;
    let own = 0, next = 0;
    this.straighten(c.m);
    for (const dx of [0, -4, 4]) for (const dy of [0, -4, 4]) {
      x.tiles(k.q, k.m, dx, dy, 1, KEEP);
      for (let i = 0; i < all.length; i += 64) {
        const some = all.slice(i, i + 64), n = some.length, val = k.i32(k.val, n);
        k.i32(k.look, n).set(some);
        val.fill(-9999);
        x.rescore(k.index, k.look, n, k.q, k.m, k.lut, k.val);
        some.forEach((l, j) => { if (l === c.look) own = Math.max(own, val[j]!); else next = Math.max(next, val[j]!); });
      }
    }
    return own - next < RIVAL * own;
  }
  /** The best different cards at `m`, for a person to choose from. */
  private guesses(m: Mat, n: number): number[] {
    const { k } = this, cards = new Set<number>(), out: number[] = [];
    this.straighten(m);
    const c = k.x.search(k.index, k.size, k.q, k.m, k.lut, 48, k.look, k.val), look = k.i32(k.look, c);
    for (let i = 0; i < c && out.length < n; i++) { const o = this.cardOf[look[i]!]!; if (!cards.has(o)) { cards.add(o); out.push(look[i]!); } }
    return out;
  }
  /** Downhill to the place where a known picture fits best; `free` also changes size and proportions. */
  private polish(m: Mat, look: number, free: boolean, from = 2): { m: Mat; v: number } {
    let v = this.rate(m, look);
    const step = (dx: number, dy: number, sx: number, sy: number, r: number): Mat => {
      const c = Math.cos(r), s = Math.sin(r), A = sx * c, B = -sy * s, C = sx * s, D = sy * c;
      return [A, B, W / 2 + dx - (A * W) / 2 - (B * H) / 2, C, D, H / 2 + dy - (C * W) / 2 - (D * H) / 2, 0, 0, 1];
    };
    for (let f = from; f >= 0.25; f /= 2) for (let n = 0, again = true; again && n < 4; n++) {
      again = false;
      for (const q of [f, -f]) {
        const steps: [number, number, number, number, number][] = [[q, 0, 1, 1, 0], [0, q, 1, 1, 0], [0, 0, 1, 1, q * 0.012]];
        if (free) steps.push([0, 0, 1 + q * 0.02, 1 + q * 0.02, 0], [0, 0, 1 + q * 0.012, 1, 0], [0, 0, 1, 1 + q * 0.012, 0]);
        for (const s of steps) { const t = mul(m, step(...s)), r = this.rate(t, look); if (r > v) { v = r; m = t; again = true; } }
      }
    }
    return { m, v };
  }
  /** The best place of a card whose picture is known but whose outline may have been mistaken for an inner frame. */
  private settle(m: Mat, look: number): { m: Mat; v: number; look: number } {
    let best: { m: Mat; v: number } | null = null;
    const sized = [1, 0.93, 1.07, 1.13].map((s) => { const t = mul(m, [s, 0, (W / 2) * (1 - s), 0, s, (H / 2) * (1 - s), 0, 0, 1]); return { t, v: this.rate(t, look) }; }).sort((a, b) => b.v - a.v);
    for (const o of sized.slice(0, 2)) {
      const r = this.polish(o.t, look, true, 4);
      if (!best || r.v > best.v) best = r;
      if (best.v > 1500) break;
    }
    const s = this.snap(best!.m, 2);
    if (s.good >= 3) { const t = onto(W, H, s.q), v = this.rate(t, look); if (v > best!.v * 0.97) best = { m: t, v }; }
    return this.again(best!, look, true);
  }
  /** Other printings show the same picture in another crop. Now that the place is right, the right one stands out. */
  private again(b: { m: Mat; v: number }, look: number, free: boolean): { m: Mat; v: number; look: number } {
    const r = this.read(b.m, true);
    if (r && r.look !== look && r.card === this.cardOf[look]) { const z = this.polish(b.m, r.look, free, 2); if (z.v > b.v) return { ...z, look: r.look }; }
    return { ...b, look };
  }

  // ---- edges ----

  /** Share of each side that lies on an edge. */
  private sides(m: Mat, reach: number): number[] {
    const q = quadOf(m);
    return q.map((a, i) => { const b = q[(i + 1) % 4]!; return this.k.x.support(this.w, this.h, this.gx, this.gy, this.mag, a.x, a.y, b.x, b.y, reach); });
  }
  /** The outline at `m`, moved onto the edges, if all four sides are clear. Nothing lies on such a card. */
  private whole(m: Mat): { m: Mat; edge: number } | null {
    const near = this.snap(m, 4), n = near.good >= 3 ? onto(W, H, near.q) : m, s = this.sides(n, 2), edge = s.reduce((a, b) => a + b, 0);
    return edge < 2.8 || Math.min(...s) < 0.55 ? null : { m: n, edge };
  }
  /** Moves the four sides onto the edges nearby. Sides without a clear edge stay; `good` counts the others. */
  private snap(m: Mat, reach: number): { q: Quad; good: number } {
    const corners = quadOf(m), { w, h, GX, GY } = this, sides: { x: number; y: number; dx: number; dy: number }[] = [];
    let good = 0;
    for (let i = 0; i < 4; i++) {
      const a = corners[i]!, b = corners[(i + 1) % 4]!, len = hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / len, uy = (b.y - a.y) / len, nx = -uy, ny = ux, p: [number, number][] = [];
      for (let j = 0; j < 32; j++) {
        const t = 0.08 + (0.84 * j) / 31, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
        let top = 60, where: number | null = null;
        for (let o = -reach; o <= reach; o++) {
          const u = Math.trunc(x + nx * o), v = Math.trunc(y + ny * o);
          if (u < 1 || v < 1 || u >= w - 1 || v >= h - 1) continue;
          const l = v * w + u, s = abs(GX[l]! * nx + GY[l]! * ny) * (1 - (0.5 * abs(o)) / reach);
          if (s > top) { top = s; where = o; }
        }
        if (where !== null) p.push([t * len, where]);
      }
      // The line most of these points agree on, tried with pairs of them.
      let A = 0, B = 0, best = 0;
      for (let r = 0; r < 40 && p.length > 5; r++) {
        const u = p[(r * 7) % p.length]!, v = p[(r * 13 + 5) % p.length]!;
        if (abs(u[0] - v[0]) < len * 0.25) continue;
        const slope = (v[1] - u[1]) / (v[0] - u[0]);
        if (abs(slope) > 0.06) continue;
        const from = u[1] - slope * u[0], c = p.reduce((n, z) => n + Number(abs(z[1] - from - slope * z[0]) <= 1), 0);
        if (c > best) { best = c; A = from; B = slope; }
      }
      const clear = best >= 14;
      if (clear) {
        let s = 0, sx = 0, sy = 0, xx = 0, xy = 0;
        for (const [x, y] of p) if (abs(y - A - B * x) <= 1) { s++; sx += x; sy += y; xx += x * x; xy += x * y; }
        const d = s * xx - sx * sx;
        A = (xx * sy - sx * xy) / d;
        B = (s * xy - sx * sy) / d;
        good++;
      } else A = B = 0;
      const off = A + (clear ? 0.5 : 0);
      sides.push({ x: a.x + nx * off, y: a.y + ny * off, dx: ux + nx * B, dy: uy + ny * B });
    }
    const meet = (i: number, j: number): Point => { const a = sides[i]!, b = sides[j]!, t = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / (a.dx * b.dy - a.dy * b.dx); return { x: a.x + a.dx * t, y: a.y + a.dy * t }; };
    return { q: [meet(3, 0), meet(0, 1), meet(1, 2), meet(2, 3)], good };
  }
  /** Pieces of one line become one. */
  private join(seg: Line[]): Line[] {
    seg.sort((a, b) => b.len - a.len);
    const out: Line[] = [], used = new Uint8Array(seg.length), cell = 64, grid = new Map<number, number[]>(), key = (x: number, y: number) => Math.trunc(x / cell) * 1000 + Math.trunc(y / cell);
    seg.forEach((s, i) => { for (const q of [key(s.x1, s.y1), key(s.x2, s.y2)]) { const l = grid.get(q); if (l) l.push(i); else grid.set(q, [i]); } });
    seg.forEach((first, i) => {
      if (used[i]) return;
      used[i] = 1;
      const s = { ...first };
      for (let again = true; again;) {
        again = false;
        const ux = (s.x2 - s.x1) / s.len, uy = (s.y2 - s.y1) / s.len;
        for (const end of [false, true]) {
          const x = end ? s.x2 : s.x1, y = end ? s.y2 : s.y1;
          let best: { j: number; x: number; y: number } | null = null, gap = Math.min(26, 6 + s.len * 0.3);
          for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of grid.get(key(x + a * cell, y + b * cell)) ?? []) {
            if (used[j]) continue;
            const r = seg[j]!;
            if (abs((r.x2 - r.x1) * ux + (r.y2 - r.y1) * uy) < r.len * (r.len < 30 ? 0.99 : 0.9975)) continue;
            const near = hypot(r.x1 - x, r.y1 - y) < hypot(r.x2 - x, r.y2 - y), [px, py, qx, qy] = near ? [r.x1, r.y1, r.x2, r.y2] : [r.x2, r.y2, r.x1, r.y1];
            const d = ((px - x) * ux + (py - y) * uy) * (end ? 1 : -1), off = abs(-(px - x) * uy + (py - y) * ux), far = abs(-(qx - x) * uy + (qy - y) * ux);
            if (d > -4 && d < gap && off < 1.6 && far < 2 + r.len * 0.01) { gap = d; best = { j, x: qx, y: qy }; }
          }
          if (!best) continue;
          used[best.j] = 1;
          if (end) { s.x2 = best.x; s.y2 = best.y; } else { s.x1 = best.x; s.y1 = best.y; }
          s.len = hypot(s.x2 - s.x1, s.y2 - s.y1);
          again = true;
          break;
        }
      }
      out.push(s);
    });
    return out;
  }
  /** Pairs of lines that could meet in the corner of a card; rounded corners leave a gap. From `a` to `b` it turns clockwise. */
  private corners(seg: Line[], gap: number, cos: number): Corner[] {
    const cell = Math.max(8, gap), grid = new Map<number, number[]>(), key = (x: number, y: number) => Math.floor(x / cell) * 4096 + Math.floor(y / cell), out: Corner[] = [];
    const ends = seg.flatMap((s, i): End[] => { const ux = (s.x2 - s.x1) / s.len, uy = (s.y2 - s.y1) / s.len; return [{ i, x: s.x1, y: s.y1, ux, uy, len: s.len }, { i, x: s.x2, y: s.y2, ux: -ux, uy: -uy, len: s.len }]; });
    ends.forEach((e, i) => { const q = key(e.x, e.y), l = grid.get(q); if (l) l.push(i); else grid.set(q, [i]); });
    ends.forEach((a, i) => {
      for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const j of grid.get(key(a.x + u * cell, a.y + v * cell)) ?? []) {
        if (j <= i) continue;
        const b = ends[j]!;
        if (a.i === b.i || abs(a.ux * b.ux + a.uy * b.uy) > cos) continue;
        const d = a.ux * b.uy - a.uy * b.ux, t = ((b.x - a.x) * b.uy - (b.y - a.y) * b.ux) / d, x = a.x + a.ux * t, y = a.y + a.uy * t;
        const ga = (a.x - x) * a.ux + (a.y - y) * a.uy, gb = (b.x - x) * b.ux + (b.y - y) * b.uy;
        if (ga < -gap * 0.35 || gb < -gap * 0.35 || ga > gap || gb > gap) continue;
        out.push(d > 0 ? { x, y, a, b } : { x, y, a: b, b: a });
      }
    });
    return out;
  }

  // ---- the picture as a whole ----

  /**
   * `known` are cards of the last picture and where they should be by now. If enough of them are, the table needs no
   * search of its own. `budget` limits how many places are read, `doubts` whether to report cards that stay unnamed.
   */
  run(g: Bytes, o: { known?: Known[]; budget?: number; doubts?: boolean; /** How the picture has moved since the last one, in pixels, if known. Places that were read in vain are then left alone for a while. */ moved?: Mat | null; /** For the picture in half size. */ half?: boolean } = {}): Shot {
    const began = performance.now(), { k } = this, n = g.w * g.h, long = Math.max(g.w, g.h);
    this.tried = [];
    this.doubts = [];
    this.vain = o.moved ? this.vainNow.map((s) => { const a = at(o.moved!, s.p[0], s.p[1]), b = at(o.moved!, s.p[2], s.p[3]); return { ...s, p: [a.x, a.y, b.x, b.y] }; }) : [];
    this.vainNow = [];
    this.reads = 0;
    this.setup(g);
    k.x.edges(this.g, g.w, g.h, this.b, this.gx, this.gy, this.mag);
    const count = k.x.segments(g.w, g.h, this.gx, this.gy, this.mag, 24, long * 0.014, this.seg, MAX_LINES), f = k.f32(this.seg, count * 7).slice();
    this.GX = k.i16(this.gx, n);
    this.GY = k.i16(this.gy, n);
    const seg = this.join(Array.from({ length: count }, (_, i) => { const [x1, y1, x2, y2] = f.subarray(i * 7, i * 7 + 4) as unknown as [number, number, number, number]; return { x1, y1, x2, y2, len: hypot(x2 - x1, y2 - y1) }; }));
    const found: Draft[] = [], missing = o.known?.length ? this.recall(o.known, found) : [];
    if (!found.length) { missing.length = 0; this.boot(seg, found); }
    if (!found.length && !o.half) this.smaller(g, found);
    if (found.length) {
      let left = o.budget ?? 250;
      for (let news = 2, all = false; left > 0; news *= 2) {
        const was = found.length;
        left -= this.fill(seg, found, all || news > 8 ? left : Math.min(left, 40), all || news > 8 ? 99 : news, !!o.doubts);
        // Without a new card, the next round would look at the same places. So it gets all that is left, and is the last one.
        if (found.length === was) { if (all || news > 8) break; all = true; }
        else if (news > 16) break;
      }
      for (const c of found) { this.place(c); c.rival = this.rival(c); }
      for (const c of found) c.foot = this.bare(c, found);
    }
    const doubts = this.doubts.filter((d) => !found.some((c) => hypot(c.t[0] - d.t[0], c.t[1] - d.t[1]) < 30));
    return { cards: found, doubts, plane: found.length ? this.plane : null, missing, ms: performance.now() - began, reads: this.reads };
  }

  /** Looks for the known cards where they should be. Returns those that are gone or covered. */
  private recall(known: Known[], found: Draft[]): number[] {
    const inside = (m: Mat) => { const p = at(m, W / 2, H * 0.35); return p.x > 0 && p.y > 0 && p.x < this.w && p.y < this.h; };
    const all = known.filter((c) => inside(c.m)).map((c) => ({ ...c, v: this.rate(c.m, c.look) })).sort((a, b) => b.v - a.v);
    let shift: Mat = UNIT, first: Mat | null = null;
    const add = (c: Known, r: { m: Mat; v: number }) => { const e = this.draft(r.m, c.look, r.v); e.key = c.key; found.push(e); return e; };
    // The best few tell how far the guess is off, the others follow them.
    const lead = all.slice(0, 6), late: typeof all = [];
    for (const c of lead) {
      const r = this.polish(c.m, c.look, found.length < 4, 4);
      if (r.v < 300) { late.push(c); continue; }
      const e = add(c, r);
      e.exact = r.v > 900;
      first ??= mul(r.m, inv(c.m));
    }
    if (!found.length) return [];
    // One card alone may be a coincidence; the boot is the safer way then.
    if (found.length === 1 && all.length > 3) { found.length = 0; return []; }
    shift = first!;
    this.fit(found);
    const missing: number[] = [];
    for (const c of [...late, ...all.slice(6)]) {
      const r = this.polish(mul(shift, c.m), c.look, false, 2);
      if (r.v >= FIT) add(c, r); else missing.push(c.key);
    }
    return missing;
  }

  /** Without a known plane: a corner whose two lines run as far as the sides of a card do. */
  private boot(seg: Line[], found: Draft[]) {
    const L = Math.max(this.w, this.h), list: { m: Mat; sum: number; q: Quad }[] = [];
    for (const c of this.corners(seg.filter((s) => s.len > L * 0.05), L * 0.022, 0.34)) {
      const { a, b } = c, la = a.len * 1.05, lb = b.len * 1.05;
      // `turned`: a runs along the long side, so the corner is the top right one.
      for (const turned of [false, true]) {
        const [across, down] = turned ? [lb, la] : [la, lb];
        for (const w of new Set([across, (down * W) / H])) {
          const h = (w * H) / W;
          if (w < L * 0.045 || h > L * 0.95 || across > w * 1.12 || down > h * 1.12) continue;
          const ea = turned ? b : a, eb = turned ? a : b, p = { x: c.x, y: c.y };
          const p1 = { x: p.x + ea.ux * w, y: p.y + ea.uy * w }, p3 = { x: p.x + eb.ux * h, y: p.y + eb.uy * h }, p2 = { x: p1.x + p3.x - p.x, y: p1.y + p3.y - p.y };
          const q: Quad = turned ? [p1, p, p3, p2] : [p, p1, p2, p3];
          if (q.some((s) => s.x < -0.03 * L || s.y < -0.03 * L || s.x > this.w + 0.03 * L || s.y > this.h + 0.03 * L)) continue;
          const m = onto(W, H, q), s = this.sides(m, 3).map((v) => Math.max(0, v)), sum = s.reduce((x, y) => x + y, 0);
          if (sum < 1.7 || s.filter((v) => v > 0.35).length < 3) continue;
          list.push({ m, sum: sum + 0.6 * Math.min(...s) + (1.2 * w) / L, q });
        }
      }
    }
    list.sort((a, b) => b.sum - a.sum);
    const tried: Quad[] = [], half = lay(W, H, -1, 0);
    let left = 90;
    for (const c of list) {
      if (left <= 0) break;
      if (tried.some((t) => t.every((p, i) => hypot(p.x - c.q[i]!.x, p.y - c.q[i]!.y) < L * 0.006))) continue;
      tried.push(c.q);
      const s = this.snap(c.m, Math.round(L * 0.008)), whole = s.good >= 3 ? onto(W, H, s.q) : c.m;
      // The lines may also be those of the frame inside a black border.
      const inner = onto(W, H, quadOf(mul(whole, [W / 58, 0, (-2.5 * W) / 58, 0, H / 82.9, (-2.6 * H) / 82.9, 0, 0, 1])));
      for (const m of [whole, mul(whole, half), inner, mul(inner, half)]) {
        if (found.length > 1 && m === inner) break;
        left--;
        const r = this.read(m);
        if (!r || !sure(r)) continue;
        const mid = (q: Quad) => ({ x: (q[0].x + q[2].x) / 2, y: (q[0].y + q[2].y) / 2 });
        if (found.some((f) => hypot(mid(f.q).x - mid(c.q).x, mid(f.q).y - mid(c.q).y) < hypot(f.q[0].x - f.q[1].x, f.q[0].y - f.q[1].y) * 0.5)) break;
        const z = this.settle(m, r.look);
        if (z.v < 300) continue;
        const e = this.draft(z.m, z.look, z.v);
        e.exact = z.v > 1000;
        found.push(e);
        if (found.length >= 4) left = 0;
        break;
      }
    }
    if (!found.length) return;
    found.sort((a, b) => b.v - a.v);
    let keep = found.filter((f) => f.v >= found[0]!.v * 0.5);
    if (keep.length > 1) {
      // The plane most of them agree on: seen from there, the others have the size of a card, too.
      let top = -1, most = keep;
      for (const c of keep) {
        const back = inv(c.m), l = keep.filter((f) => {
          const [a, b, d, e] = f.q.map((p) => at(back, p.x, p.y)) as unknown as Quad, w = (hypot(a.x - b.x, a.y - b.y) + hypot(d.x - e.x, d.y - e.y)) / 2 / W, h = (hypot(a.x - e.x, a.y - e.y) + hypot(d.x - b.x, d.y - b.y)) / 2 / H;
          return abs(w - 1) < 0.11 && abs(h - 1) < 0.11 && abs(w - h) < 0.07;
        }), s = l.length + c.v / 3000;
        if (s > top) { top = s; most = l; }
      }
      keep = most;
    }
    found.splice(0, found.length, ...keep);
    this.fit(found);
  }
  /** Large cards break into too many pieces in full size. */
  private smaller(g: Bytes, found: Draft[]) {
    const w = g.w >> 1, h = g.h >> 1, d = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = 2 * y * g.w + 2 * x; d[y * w + x] = (g.d[o]! + g.d[o + 1]! + g.d[o + g.w]! + g.d[o + g.w + 1]! + 2) >> 2; }
    const r = (this.half ??= new Finder(this.k, this.cardOf)).run({ d, w, h }, { half: true }), n = this.w * this.h;
    // The memory may have moved.
    this.GX = this.k.i16(this.gx, n);
    this.GY = this.k.i16(this.gy, n);
    this.reads += r.reads;
    for (const c of r.cards.slice(0, 4)) {
      const z = this.settle(mul([2, 0, 0, 0, 2, 0, 0, 0, 1], c.m), c.look);
      if (z.v <= 300) continue;
      const e = this.draft(z.m, z.look, z.v);
      e.exact = z.v > 1000;
      found.push(e);
    }
    if (found.length) this.fit(found);
  }
  private draft(m: Mat, look: number, v: number): Draft { return { m, q: quadOf(m), look, card: this.cardOf[look]!, v, t: [0, 0, 0], seen: 1, foot: true, rival: false, key: null, exact: false, told: false }; }

  /** The plane that explains all exact cards at once: least squares over the plane and the places of the cards. */
  private fit(found: Draft[]) {
    const best = found.reduce((a, b) => (b.v > a.v ? b : a)), P = best.m.map((v) => v / best.m[8]!), corners = quadOf(UNIT);
    const use = found.filter((c) => c.exact).sort((a, b) => b.v - a.v).slice(0, 14);
    this.plane = P;
    if (use.length < 2) return;
    const back = inv(P), poses = use.map((c): [number, number, number] => {
      const t = c.q.map((p) => at(back, p.x, p.y)) as unknown as Quad;
      return [t.reduce((s, p) => s + p.x, 0) / 4, t.reduce((s, p) => s + p.y, 0) / 4, Math.atan2(t[1].y - t[0].y + t[2].y - t[3].y, t[1].x - t[0].x + t[2].x - t[3].x)];
    });
    const ref = use.indexOf(best), size = 8 + 3 * use.length, v = [...P.slice(0, 8), ...poses.flat()];
    const off = (x: number[]) => {
      const m = [...x.slice(0, 8), 1], o: number[] = [];
      use.forEach((c, i) => {
        const t = mul(m, pose(x[8 + 3 * i]!, x[9 + 3 * i]!, x[10 + 3 * i]!));
        corners.forEach((p, j) => { const s = at(t, p.x, p.y), dx = s.x - c.q[j]!.x, dy = s.y - c.q[j]!.y, w = 1 / Math.sqrt(1 + (dx * dx + dy * dy) / 9); o.push(dx * w, dy * w); });
      });
      return o;
    };
    const step = [1e-4, 1e-4, 1e-2, 1e-4, 1e-4, 1e-2, 1e-7, 1e-7];
    for (let round = 0; round < 5; round++) {
      const r = off(v), J = v.map((_, i) => { const x = [...v], h = i < 8 ? step[i]! : (i - 8) % 3 === 2 ? 1e-4 : 1e-2; x[i]! += h; return off(x).map((s, j) => (s - r[j]!) / h); });
      const dot = (a: number[], b: number[]) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; };
      const A = J.map((a, i) => J.map((b, j) => dot(a, b) * (i === j ? 1.0001 : 1) + (i === j ? 1e-9 : 0)));
      // One card stays where it is, or the whole table could wander.
      if (ref >= 0) for (let i = 0; i < 3; i++) A[8 + 3 * ref + i]![8 + 3 * ref + i]! *= 1e6;
      const d = solve(A, J.map((a) => -dot(a, r)));
      if (!d) return;
      for (let i = 0; i < size; i++) v[i]! += d[i]!;
    }
    this.plane = [...v.slice(0, 8), 1];
  }
  /** Takes the outline from the edges, if they are clear, and tells where on the table that is. */
  private place(f: Draft) {
    const s = this.snap(f.m, 3);
    if (s.good >= 4) { if (s.q.every((p, i) => hypot(p.x - f.q[i]!.x, p.y - f.q[i]!.y) < 7)) { f.q = s.q; f.exact = true; } } else if (f.v > 1100) f.exact = true;
    const back = inv(this.plane), t = f.q.map((p) => at(back, p.x, p.y)) as unknown as Quad;
    f.t = [t.reduce((x, p) => x + p.x, 0) / 4, t.reduce((x, p) => x + p.y, 0) / 4, Math.atan2(t[1].y - t[0].y, t[1].x - t[0].x)];
  }
  /** What a named card shows needs no other explanation. */
  private explain(f: Draft) {
    const { k } = this;
    const hide = (x0: number, y0: number, x1: number, y1: number) => { k.f32(this.poly, 8).set([[x0, y0], [x1, y0], [x1, y1], [x0, y1]].flatMap(([x, y]) => { const p = at(f.m, x!, y!); return [p.x, p.y]; })); k.x.paint(this.hidden, this.w, this.h, this.poly); };
    this.straighten(f.m);
    k.x.apart(k.index + TILE_BYTES * f.look, k.q, k.m, this.poly);
    const d = k.u8(this.poly, 32).slice(), fits = (i: number) => d[i]! <= 7, S = W / 160, e = 0.8;
    let art = 0;
    for (let i = 0; i < 20; i++) art += Number(fits(i));
    f.seen = art / 20;
    // Text differs between languages, so the lowest row only has to look roughly like it.
    f.foot = [28, 29, 30].filter((i) => d[i]! <= 9).length >= 2;
    const rows = [0, 1, 2, 3].every((r) => [0, 1, 2, 3, 4].filter((c) => fits(r * 5 + c)).length >= 4);
    if (art >= 19 || (rows && art >= 17)) return hide(-e, -e, W + e, H + e);
    for (let i = 0; i < 32; i++) if (d[i]! <= 6) hide(TX[i]! * S, TY[i]! * S, (TX[i]! + 32) * S, (TY[i]! + 32) * S);
    if (art < 5) return;
    // The frame round the picture goes with it.
    if ([0, 1, 2, 3, 4].every(fits)) hide(-e, -e, W + e, 14);
    for (const [y0, y1, a, b] of [[8, 28, 0, 5], [20, 40, 5, 10], [30, 48, 10, 15]] as const) {
      if (fits(a) && fits(b)) hide(-e, y0, 8, y1);
      if (fits(a + 4) && fits(b + 4)) hide(55, y0, W + e, y1);
    }
  }

  /** Whether the lowest line can be read: it is in the picture, and no other card lies there, or it looks as it should. */
  private bare(c: Draft, found: Draft[]): boolean {
    const line = [3, 12, 21, 30].flatMap((x) => [81, 86].map((y) => ({ x, y })));
    if (line.some((p) => { const q = at(c.m, p.x, p.y); return q.x < 0 || q.y < 0 || q.x >= this.w || q.y >= this.h; })) return false;
    if (c.foot) return true;
    const here = pose(...c.t);
    return !found.some((o) => { if (o === c) return false; const back = inv(pose(...o.t)); return line.some((p) => { const a = at(here, p.x, p.y), q = at(back, a.x, a.y); return q.x > 0 && q.y > 0 && q.x < W && q.y < H; }); });
  }

  /** With a known plane: every corner on the table fixes a card. Stops after `news` new ones and returns the number of places read. */
  private fill(seg: Line[], found: Draft[], budget: number, news: number, doubts: boolean): number {
    const P = this.plane, back = inv(P), { k, w, h } = this;
    for (const f of found) { this.place(f); if (!f.told) { f.told = true; this.explain(f); } }
    const mask = k.u8(this.hidden, w * h), hid = (s: Line, t: number) => { const x = Math.trunc(s.x1 + (s.x2 - s.x1) * t), y = Math.trunc(s.y1 + (s.y2 - s.y1) * t); return x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x]; };
    // The lines nobody has explained yet, in millimetres on the table.
    const open = seg.filter((s) => !(hid(s, 0.5) && hid(s, 0.15) && hid(s, 0.85))).map((s) => { const a = at(back, s.x1, s.y1), b = at(back, s.x2, s.y2); return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, len: hypot(a.x - b.x, a.y - b.y) }; }).filter((s) => s.len > 7 && s.len < 130);
    const list: Spot[] = [], grid = new Map<number, Spot>(), key = (x: number, y: number, a: number) => (x + 500) * 4_000_000 + (y + 500) * 2000 + a + 100;
    /** One vote for a card with this top left corner and this direction of the top side. */
    const vote = (x: number, y: number, c: number, s: number, weight: number) => {
      const cx = x + (c * W) / 2 - (s * H) / 2, cy = y + (s * W) / 2 + (c * H) / 2, a = Math.atan2(s, c), kx = Math.round(cx / 2.4), ky = Math.round(cy / 2.4), ka = Math.round(a / 0.08);
      let e: Spot | null = null, near = 9;
      for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (let q = -1; q <= 1; q++) {
        const o = grid.get(key(kx + u, ky + v, ka + q));
        if (!o) continue;
        const d = hypot(o.cx - cx, o.cy - cy) + 20 * abs(o.a - a);
        if (d < 2.4 && d < near) { near = d; e = o; }
      }
      if (e) { const t = e.w + weight; e.cx += ((cx - e.cx) * weight) / t; e.cy += ((cy - e.cy) * weight) / t; e.a += ((a - e.a) * weight) / t; e.w = t; return; }
      e = { cx, cy, a, w: weight, pre: 0, sum: 0, m: UNIT };
      grid.set(key(kx, ky, ka), e);
      list.push(e);
    };
    for (const { x, y, a, b } of this.corners(open, 7, 0.06)) {
      // The direction of the longer line counts for more.
      const share = a.len / (a.len + b.len), ta = Math.atan2(a.uy, a.ux), tb = Math.atan2(b.uy, b.ux) - Math.PI / 2;
      const turn = Math.atan2(Math.sin(ta) * share + Math.sin(tb) * (1 - share), Math.cos(ta) * share + Math.cos(tb) * (1 - share)), C = Math.cos(turn), S = Math.sin(turn);
      const go = (u: number, v: number): [number, number] => [x + C * u - S * v, y + S * u + C * v];
      // The corner itself, or that of a box inside the card: distances from the left, top, right and bottom.
      for (const [l, t, r, d, weight] of [[0, 0, 0, 0, 1], [4.5, 9.2, 4.5, 38.5, 0.6], [2.5, 2.6, 2.5, 3.2, 0.6], [4.5, 55.5, 4.5, 6.5, 0.4]] as const) {
        if (a.len <= W + 3 && b.len <= H + 3) { vote(...go(-l, -t), C, S, weight); vote(...go(W - r, H - d), -C, -S, weight); }
        // Turned by a quarter: a runs along the long side.
        if (a.len <= H + 3 && b.len <= W + 3) { vote(...go(-t, W - l), S, -C, weight); vote(...go(H - d, -l), -S, C, weight); }
      }
    }
    const taken = (c: Spot) => found.some((f) => hypot(f.t[0] - c.cx, f.t[1] - c.cy) < 5 && abs(Math.sin(f.t[2] - c.a)) < 0.12);
    let pick = list.filter((c) => { const p = at(P, c.cx, c.cy); return p.x >= 0 && p.y >= 0 && p.x < w && p.y < h && !taken(c); });
    // Many corners agree on a real card. It lies near others, often in the same direction.
    for (const c of pick) c.pre = Math.min(2.5, c.w) + (found.some((f) => Math.cos(f.t[2] - c.a) > 0.998) ? 0.6 : 0) - (1.2 * Math.max(0, Math.min(...found.map((f) => hypot(f.t[0] - c.cx, f.t[1] - c.cy))) - 90)) / 100;
    pick = pick.sort((a, b) => b.pre - a.pre).slice(0, 900);
    for (const c of pick) {
      c.m = mul(P, pose(c.cx, c.cy, c.a));
      k.f32(k.pose, 9).set(c.m);
      const lines = k.x.lines(w, h, this.gx, this.gy, this.mag, this.hidden, k.pose, this.xy), [dx, dy] = k.f32(this.xy, 2) as unknown as [number, number];
      if (dx || dy) { const co = Math.cos(c.a), si = Math.sin(c.a); c.cx += co * dx - si * dy; c.cy += si * dx + co * dy; c.m = mul(P, pose(c.cx, c.cy, c.a)); }
      c.sum = lines + c.pre * 0.35;
    }
    pick.sort((a, b) => b.sum - a.sum);
    const near: Spot[] = [];
    let left = budget, fresh = 0;
    for (const c of pick) {
      if (left <= 0 || fresh >= news) break;
      if (taken(c) || near.some((p) => hypot(p.cx - c.cx, p.cy - c.cy) < 1.1 && Math.cos(p.a - c.a) > 0.998)) continue;
      near.push(c);
      const p = at(c.m, 0, 0), q = at(c.m, W, H);
      if (this.tried.some((t) => abs(t[0] - p.x) + abs(t[1] - p.y) + abs(t[2] - q.x) + abs(t[3] - q.y) < w * 0.0025)) continue;
      this.tried.push([p.x, p.y, q.x, q.y]);
      const old = this.vain.find((t) => abs(t.p[0] - p.x) + abs(t.p[1] - p.y) + abs(t.p[2] - q.x) + abs(t.p[3] - q.y) < w * 0.005);
      left--;
      if (old?.wait) { this.vainNow.push({ ...old, wait: old.wait - 1 }); continue; }
      const r = this.read(c.m);
      if (!r || !sure(r)) {
        // A nameless card has to be confirmed in every picture, all else may rest.
        if (!doubts || !this.doubt(c, found)) { const n = (old?.n ?? 0) + 1; this.vainNow.push({ p: [p.x, p.y, q.x, q.y], n, wait: Math.min(VAIN, 2 ** (n - 1)) }); }
        continue;
      }
      let z: { m: Mat; v: number; look: number } = { ...this.polish(c.m, r.look, r.v > 700), look: r.look };
      if (z.v > 900) z = this.again(z, z.look, true);
      const e = this.draft(z.m, z.look, Math.max(r.v, z.v));
      this.place(e);
      // The same card in nearly the same place is that card.
      if (found.some((f) => f.card === e.card && hypot(f.t[0] - e.t[0], f.t[1] - e.t[1]) < 16)) continue;
      found.push(e);
      fresh++;
    }
    if (found.length > 1) this.fit(found);
    return budget - left;
  }
  /** Four clear sides around something that is not explained yet: a card, but nobody can say which one. */
  private doubt(c: Spot, found: Draft[]): boolean {
    const w = this.whole(c.m);
    if (!w) return false;
    const { m, edge } = w;
    let covered = 0;
    const back = found.map((f) => inv(pose(...f.t))), here = pose(c.cx, c.cy, c.a);
    for (let i = 0; i < 35; i++) { const p = at(here, (((i % 5) + 0.5) * W) / 5, ((Math.trunc(i / 5) + 0.5) * H) / 7); covered += Number(back.some((m) => { const q = at(m, p.x, p.y); return q.x > 0 && q.y > 0 && q.x < W && q.y < H; })); }
    if (covered > 5) return false;
    const twin = this.doubts.findIndex((d) => hypot(d.t[0] - c.cx, d.t[1] - c.cy) < 40);
    if (twin >= 0 && this.doubts[twin]!.edge >= edge) return true;
    if (twin >= 0) this.doubts.splice(twin, 1);
    this.doubts.push({ q: quadOf(m), t: [c.cx, c.cy, c.a], looks: this.guesses(m, 4), edge });
    return true;
  }
}
