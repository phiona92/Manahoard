/**
 * Reads the two small lines at the bottom left of cards since 2014 ("R 0033 / FRC • DE", before 2023
 * "033/264 R / DTK • EN"). Nothing is recognised letter by letter: the lines each possible printing would
 * have are drawn and laid over the photo, and the one that fits best wins. Everything sits in fixed
 * columns, so number, set, foil mark and language can be judged one by one.
 */
import { GLYPHS, GLYPH_CAP, GLYPH_H, GLYPH_PAD } from './glyphs.ts';
import { shrink } from './image.ts';
import type { Gray } from './image.ts';

/** Measured on real photos and scans of all years: with this, no printing was read wrongly. See docs/DECISIONS.md. */
export const isRead = (r: Reading) => (r.score >= 0.8 && r.lead >= 0.33) || (r.score >= 0.7 && r.lead >= 0.5);

/** What one printing would say. `key` is handed back. */
export interface Imprint { key: string; /** Set code as printed. */ set: string; /** Digits only. */ num: string; /** C, U, R, M, L, S or P. */ rarity: string; /** Whether the rarity stands in front of the number, as since 2023, or behind it. Missing if either is possible. */ now?: boolean }
export interface Reading {
  /** Printings by how well they fit, best first; those with the same imprint share one entry. */
  ranked: { keys: string[]; score: number }[];
  score: number;
  /** How clearly the best beats every other: 1 is as clear as in a perfect picture, 0 not at all. */ lead: number;
  lang: string | null; foil: boolean | null;
  /** The planeswalker symbol of The List stands left of the text. */ list: boolean;
}

/** Codes as printed. */
export const PRINTED: Record<string, string> = { en: 'EN', de: 'DE', fr: 'FR', it: 'IT', es: 'SP', pt: 'PT', ja: 'JP', ko: 'KR', ru: 'RU', zhs: 'CS', zht: 'CT' };

/** The photo is brought to this many pixels per card width; capitals are then about 14 high. */
const WIDE = 880;
const CAP = 0.0163 * WIDE;
/** Columns and rows from the start of the first line, in capital heights. */
const COL = { num: 2.09, rarity: 7.75, lang: 4.86 }, ROW = 1.56, SECOND = 0.93, TRACK = 0.2;

interface Patch { w: number; h: number; d: Float32Array; /** Where it starts, from the origin of the lines. */ x: number; y: number }
export type Piece = [text: string, x: number, row: 0 | 1, track?: number];

const decoded = new Map<string, { adv: number; w: number; d: Float32Array }>();
function glyph(c: string) {
  let g = decoded.get(c);
  if (!g) {
    const [adv, w, data] = GLYPHS[c] ?? GLYPHS['0']!;
    const raw = atob(data), d = new Float32Array(w * GLYPH_H);
    for (let i = 0; i < d.length; i++) { const b = raw.charCodeAt(i >> 1); d[i] = (i & 1 ? b & 15 : b >> 4) / 15; }
    decoded.set(c, g = { adv, w, d });
  }
  return g;
}
const widthOf = (s: string, track = TRACK) => [...s].reduce((n, c) => n + glyph(c).adv + track, -track);
/**
 * Set codes are spaced so that all of them get about the same width: INR or FIN wide, WOE or WAR narrow. Not on all
 * cards, though, so this is only the likelier spacing. Measured on scans of 126 sets.
 */
const spaced = (set: string) => { const w = widthOf(set) * SECOND; return w < 3 && set.length === 3 ? TRACK + (3.12 - w) / SECOND / 2 : w > 3.2 ? 0.13 : TRACK; };
const setPieces = (set: string): Piece[] => { const t = spaced(set); return t > TRACK ? [[set, 0, 1, t], [set, 0, 1]] : [[set, 0, 1, t]]; };

/** Draws pieces of text at a size of `cap` pixels, softened by `soft` pixels, with even brightness taken out. */
function draw(pieces: Piece[], cap: number, soft: number): Patch {
  const m = Math.ceil(cap * 0.3);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const [t, x, row, track] of pieces) { const k = row ? SECOND : 1; x0 = Math.min(x0, x); x1 = Math.max(x1, x + widthOf(t, track) * k); y0 = Math.min(y0, row * ROW); y1 = Math.max(y1, row * ROW + k); }
  const ox = Math.floor(x0 * cap) - m, oy = Math.floor(y0 * cap) - m, w = Math.ceil(x1 * cap) + m - ox, h = Math.ceil(y1 * cap) + m - oy;
  const d = new Float32Array(w * h);
  for (const [t, start, row, track = TRACK] of pieces) {
    const k = ((row ? SECOND : 1) * cap) / GLYPH_CAP;
    let x = start * cap - ox;
    for (const c of t) {
      const g = glyph(c), left = x - k, top = row * ROW * cap - oy - GLYPH_PAD * k;
      for (let v = Math.max(0, Math.floor(top)); v < Math.min(h, top + GLYPH_H * k); v++) for (let u = Math.max(0, Math.floor(left)); u < Math.min(w, left + g.w * k); u++) {
        // Mean of the glyph's pixels that this pixel covers.
        const a = Math.max(0, Math.floor((u - left) / k)), b = Math.min(g.w, Math.ceil((u + 1 - left) / k)), e = Math.max(0, Math.floor((v - top) / k)), f = Math.min(GLYPH_H, Math.ceil((v + 1 - top) / k));
        let s = 0, n = 0;
        for (let j = e; j < f; j++) for (let i = a; i < b; i++) { s += g.d[j * g.w + i]!; n++; }
        if (n) d[v * w + u] = Math.max(d[v * w + u]!, s / n);
      }
      x += (g.adv + track) * cap * (row ? SECOND : 1);
    }
  }
  const out = soften(d, w, h, soft);
  let sum = 0;
  for (const v of out) sum += v;
  let sq = 0;
  for (let i = 0; i < out.length; i++) { out[i]! -= sum / out.length; sq += out[i]! ** 2; }
  const n = Math.sqrt(sq) || 1;
  for (let i = 0; i < out.length; i++) out[i]! /= n;
  return { w, h, d: out, x: ox, y: oy };
}
function soften(d: Float32Array, w: number, h: number, s: number): Float32Array {
  const r = Math.ceil(s * 2.5);
  if (!r) return d;
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s))), sum = k.reduce((a, b) => a + b);
  const pass = (src: Float32Array, step: number, n: number, lines: number, jump: number) => {
    const out = new Float32Array(src.length);
    for (let l = 0; l < lines; l++) for (let i = 0; i < n; i++) { let t = 0; for (let j = Math.max(-r, -i); j <= r && i + j < n; j++) t += src[l * jump + (i + j) * step]! * k[j + r]!; out[l * jump + i * step] = t / sum; }
    return out;
  };
  return pass(pass(d, 1, w, h, w), w, h, w, 1);
}

/** Sums of brightness and of its square over everything above and left of a pixel, so those of any box take four looks. */
const sums = new WeakMap<Float32Array, { s: Float64Array; q: Float64Array }>();
function sumsOf(g: Gray) {
  let t = sums.get(g.d as Float32Array);
  if (!t) {
    const W = g.w + 1, s = new Float64Array(W * (g.h + 1)), q = new Float64Array(s.length);
    for (let y = 0; y < g.h; y++) { let a = 0, b = 0; for (let x = 0; x < g.w; x++) { const v = g.d[y * g.w + x]!; a += v; b += v * v; const i = (y + 1) * W + x + 1; s[i] = s[i - W]! + a; q[i] = q[i - W]! + b; } }
    sums.set(g.d as Float32Array, t = { s, q });
  }
  return t;
}
/** How well a patch fits with its origin at x, y: 1 is perfect, 0 is chance. */
function fit(g: Gray, p: Patch, x: number, y: number): number {
  const gx = x + p.x, gy = y + p.y;
  if (gx < 0 || gy < 0 || gx + p.w > g.w || gy + p.h > g.h) return -1;
  const t = sumsOf(g), W = g.w + 1, i0 = gy * W + gx, i1 = i0 + p.h * W, box = (a: Float64Array) => a[i1 + p.w]! - a[i1]! - a[i0 + p.w]! + a[i0]!;
  const n = p.w * p.h, s = box(t.s), sd = box(t.q) - (s * s) / n;
  // Flat areas would turn noise into a match.
  if (sd < n * 16) return -1;
  let c = 0;
  for (let j = 0; j < p.h; j++) { let a = (gy + j) * g.w + gx, b = j * p.w; for (let i = 0; i < p.w; i++, a++, b++) c += g.d[a]! * p.d[b]!; }
  return c / Math.sqrt(sd);
}
function near(g: Gray, p: Patch, x: number, y: number, r: number, aside = r): number {
  let best = -1;
  for (let j = -r; j <= r; j++) for (let i = -aside; i <= aside; i++) { const v = fit(g, p, x + i, y + j); if (v > best) best = v; }
  return best;
}

const pad = (n: string, k: number) => n.padStart(k, '0');
/** The first line as printed since 2023, and before. */
const newLine = (p: Imprint): Piece[] => [[p.rarity, 0, 0], [pad(p.num, 4), COL.num, 0]], oldLine = (p: Imprint): Piece[] => [[pad(p.num, 3), 0, 0], [p.rarity, COL.rarity, 0]];
const firstLines = (p: Imprint): Piece[][] => (p.now === undefined ? [newLine(p), oldLine(p)] : [p.now ? newLine(p) : oldLine(p)]);
const lang = (s: string): Piece => [s, COL.lang, 1];
const mark = (set: string, c: string): Piece => { const end = widthOf(set, spaced(set)) * SECOND; return [c, (end + COL.lang) / 2 - (GLYPHS[c]![1] / GLYPH_CAP / 2) * SECOND, 1]; };

/**
 * `g` shows the bottom of the straightened card over at least the left half, `perCard` pixels to a full card width.
 * It may begin `margin` card widths left of the card, in case the edge was found too far in.
 * Returns null if there is no such line, for example on older cards.
 */
export function readLine(g: Gray, perCard: number, options: Imprint[], margin = 0): Reading | null {
  if (!options.length) return null;
  const k = WIDE / perCard, wide = Math.min(g.w, Math.round(perCard * (0.36 + margin)));
  const half = shrink(g, Math.round((wide * k) / 2), Math.round((g.h * k) / 2), 0, 0, wide, g.h);
  const full = shrink(g, Math.round(wide * k), Math.round(g.h * k), 0, 0, wide, g.h);

  // Where are the lines, and how large? The letters of any set will do to find out, best the likely ones.
  const sample = options.slice(0, 6);
  const places: { x: number; y: number; cap: number; soft: number; v: number }[] = [];
  const probes = sample.flatMap((p) => firstLines(p).map((l): Piece[] => [...l, setPieces(p.set)[0]!, mark(p.set, '•'), lang('DE')]));
  for (const size of [0.9, 0.96, 1.02, 1.08]) for (const pieces of probes) {
    const cap = (CAP / 2) * size, t = draw(pieces, cap, 0.6);
    for (let y = 2; y + t.h < half.h + 4; y++) for (let x = margin ? 2 : Math.round(0.01 * WIDE); x < ((0.13 + margin) * WIDE) / 2; x++) {
      const v = fit(half, t, x, y);
      if (v > 0.35) places.push({ x: x * 2, y: y * 2, cap: cap * 2, soft: 1, v });
    }
  }
  places.sort((a, b) => b.v - a.v);
  const spots = places.filter((p, i) => !places.slice(0, i).some((q) => Math.abs(p.x - q.x) < 7 && Math.abs(p.y - q.y) < 7)).slice(0, 4);
  if (!spots.length) return null;

  const texts = new Map<string, { p: Imprint; keys: string[] }>();
  for (const p of options) { const id = `${p.set} ${p.num} ${p.rarity}`, t = texts.get(id); if (t) { t.keys.push(p.key); t.p.now ??= p.now; } else texts.set(id, { p: { ...p }, keys: [p.key] }); }
  const sets = [...new Set(options.map((p) => p.set))];

  let best: { spot: (typeof spots)[0]; ranked: { id: string; keys: string[]; score: number }[]; top: Imprint; score: number } | null = null;
  for (const at of spots) {
    // Pin down size and sharpness with the most promising text, then compare all at the same place.
    let spot = at, v0 = -1;
    for (const size of [0.97, 1, 1.03]) for (const soft of [0.8, 1.7]) for (const pieces of probes.slice(0, 4)) {
      const t = draw(pieces, at.cap * size, soft);
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const v = fit(full, t, at.x + i, at.y + j); if (v > v0) { v0 = v; spot = { x: at.x + i, y: at.y + j, cap: at.cap * size, soft, v }; } }
    }
    const bySet = new Map(sets.map((s) => [s, seeSet(full, s, spot, 2)]));
    const ranked = [...texts].map(([id, { p, keys }]) => ({ id, keys, p, score: FIRST * bestLine(full, p, spot, 2).v + (1 - FIRST) * bySet.get(p.set)! })).sort((a, b) => b.score - a.score);
    if (!best || ranked[0]!.score > best.score) best = { spot, ranked, top: ranked[0]!.p, score: ranked[0]!.score };
  }
  const { spot, ranked, top } = best!;
  // 0282 and 0283 look alike even when they are sharp, so what counts is the lead compared to a perfect picture of the winner.
  let lead = 1;
  if (ranked.length > 1) {
    const ideal = picture([...bestLine(full, top, spot, 2).l, setPieces(top.set)[0]!], spot, full.w, full.h);
    for (const x of ranked.slice(1, 8)) { const other = texts.get(x.id)!.p, most = rate(ideal, top, spot, 1) - rate(ideal, other, spot, 1); lead = Math.min(lead, (ranked[0]!.score - x.score) / Math.max(0.004, most)); }
  }
  // The mark does not stand in the middle on all cards.
  const see = (p: Piece, aside = 2) => near(full, draw([p], spot.cap, spot.soft), spot.x, spot.y, 2, aside);
  const langs = Object.entries(PRINTED).map(([l, c]) => ({ l, v: see(lang(c)) })).sort((a, b) => b.v - a.v);
  const dot = see(mark(top.set, '•'), 8), star = see(mark(top.set, '★'), 8);
  return {
    ranked: ranked.map(({ keys, score }) => ({ keys, score })), score: ranked[0]!.score, lead,
    lang: langs[0]!.v > 0.7 && langs[0]!.v - langs[1]!.v > 0.05 ? langs[0]!.l : null,
    // A blurred dot looks a little like a star, so a star has to be clear.
    foil: star > 0.72 && star - dot > 0.04 ? true : dot > 0.6 && dot - star > 0.02 ? false : null,
    list: symbol(full, spot),
  };
}

/** Share of the first line in the score; the rest is the set. */
const FIRST = 0.6;
export interface Spot { x: number; y: number; cap: number; soft: number }
function bestLine(g: Gray, p: Imprint, at: Spot, r: number): { l: Piece[]; v: number } {
  const see = (l: Piece[]) => near(g, draw(l, at.cap, at.soft), at.x, at.y, r);
  const now = newLine(p), before = oldLine(p), a = p.now === false ? -1 : see(now);
  if (p.now) return { l: now, v: a };
  // Before 2023 the size of the set stands between number and rarity. It is not known, so the two are judged apart.
  const b = 0.8 * see([before[0]!]) + 0.2 * see([before[1]!]);
  return a >= b ? { l: now, v: a } : { l: before, v: b };
}
const rate = (g: Gray, p: Imprint, at: Spot, r: number) => FIRST * bestLine(g, p, at, r).v + (1 - FIRST) * seeSet(g, p.set, at, r);
const seeSet = (g: Gray, set: string, at: Spot, r: number) => Math.max(...setPieces(set).map((p) => near(g, draw([p], at.cap, at.soft), at.x, at.y, r)));
/** The text alone, as if photographed perfectly. */
export function picture(pieces: Piece[], at: Spot, w: number, h: number): Gray {
  const t = draw(pieces, at.cap, at.soft), d = new Float32Array(w * h);
  const low = t.d.reduce((a, b) => Math.min(a, b), 1), high = t.d.reduce((a, b) => Math.max(a, b), -1);
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) { const u = at.x + t.x + x, v = at.y + t.y + y; if (u >= 0 && v >= 0 && u < w && v < h) d[v * w + u] = ((t.d[y * t.w + x]! - low) / (high - low)) * 200; }
  return { w, h, d };
}

/** A white mark left of the text, where all other cards are black. */
function symbol(g: Gray, at: { x: number; y: number; cap: number }): boolean {
  const mean = (x0: number, x1: number, y0: number, y1: number) => { let s = 0, n = 0; for (let y = Math.max(0, Math.round(at.y + y0 * at.cap)); y < Math.min(g.h, at.y + y1 * at.cap); y++) for (let x = Math.max(0, Math.round(at.x + x0 * at.cap)); x < at.x + x1 * at.cap; x++) { s += g.d[y * g.w + x]!; n++; } return n ? s / n : 0; };
  const text = mean(0, 3, 0, 1), dark = mean(0, 6, 2.9, 3.3);
  return mean(-1.6, -0.5, 0.4, 1.9) - dark > 0.8 * (text - dark);
}
