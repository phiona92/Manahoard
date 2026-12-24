/**
 * Reads the copyright line of cards from 1998 to 2014 ("™ & © 1993–2003 Wizards of the Coast, Inc. 60/306").
 * The words are the same on all of them and stand out well, so they are found first. Number and year keep a fixed
 * distance to them. As with newer cards, nothing is recognised letter by letter: what each possible printing would
 * say is laid over the photo, and the one that fits best wins.
 */
import { shrink } from './image.ts';
import type { Gray } from './image.ts';
import type { Reading } from './line.ts';
import { DIGITS, SERIF_H as H, WORDS } from './serif.ts';

/** What one printing would say. */
export interface OldImprint { key: string; num: string; /** Cards in the set as printed, 0 if not known. */ of: number; /** yyyy-mm-dd */ released: string }

/** Measured on 327 scans and 36 photos: with this, no printing was read wrongly. See docs/DECISIONS.md. */
export const isOldRead = (r: Reading) => (r.score >= 0.6 && r.lead >= 0.3) || (r.score >= 0.5 && r.lead >= 0.5);

/** Card width at which the pictures in serif.ts have their size. */
const WIDE = 1532;
/** Where the number begins, from the start of the words, and how far digits are apart. */
const START = { inc: 411.5, llc: 419, none: 336.2 }, STEP = 19.1, SLASH = 9.6, BRACKET = 9, YEAR = -80;
const LEFT = 100, RIGHT = 260, TOP = 6;

const unpack = (w: number, data: string) => { const raw = atob(data), d = new Float32Array(w * H); for (let i = 0; i < d.length; i++) { const b = raw.charCodeAt(i >> 1); d[i] = (i & 1 ? b & 15 : b >> 4) / 15; } return d; };
let kept: { words: Gray; digits: Map<string, Gray> } | null = null;
const pictures = () => (kept ??= { words: { w: WORDS[0], h: H, d: unpack(...WORDS) }, digits: new Map(Object.entries(DIGITS).map(([c, [w, data]]) => [c, { w, h: H, d: unpack(w, data) }])) });

/** Even brightness taken out, length one. */
export function level(g: Gray): Gray {
  let sum = 0, sq = 0;
  for (const v of g.d) sum += v;
  const d = g.d.map((v) => v - sum / g.d.length);
  for (const v of d) sq += v * v;
  const n = Math.sqrt(sq) || 1;
  return { ...g, d: d.map((v) => v / n) };
}
export function soften(g: Gray, s: number): Gray {
  const r = Math.ceil(s * 2.5), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s))), sum = k.reduce((a, b) => a + b);
  const pass = (src: Float32Array, step: number, n: number, lines: number, jump: number) => { const out = new Float32Array(src.length); for (let l = 0; l < lines; l++) for (let i = 0; i < n; i++) { let t = 0; for (let j = Math.max(-r, -i); j <= r && i + j < n; j++) t += src[l * jump + (i + j) * step]! * k[j + r]!; out[l * jump + i * step] = t / sum; } return out; };
  return { ...g, d: pass(pass(g.d, 1, g.w, g.h, g.w), g.w, g.h, g.w, 1) };
}
/** How well a levelled picture fits with its corner at x, y: 1 is perfect, 0 is chance, below 0 is the opposite of light and dark. */
export function fit(g: Gray, p: Gray, x: number, y: number): number {
  if (x < 0 || y < 0 || x + p.w > g.w || y + p.h > g.h) return 0;
  let s = 0, q = 0, c = 0;
  for (let j = 0; j < p.h; j++) { let a = (y + j) * g.w + x, b = j * p.w; for (let i = 0; i < p.w; i++, a++, b++) { const v = g.d[a]!; s += v; q += v * v; c += v * p.d[b]!; } }
  const n = p.w * p.h, sd = q - (s * s) / n;
  // Flat areas would turn noise into a match.
  return sd < n * 9 ? 0 : c / Math.sqrt(sd);
}
/** Text in the size of the pictures, `soft` pixels softened. */
function write(text: string, soft: number): Gray {
  const { digits } = pictures(), M = 3;
  let end = 0;
  const at = [...text].map((c) => { const x = end; end += c === '/' ? SLASH : STEP; return x; });
  const w = Math.ceil(end) + 2 * M, d = new Float32Array(w * H);
  [...text].forEach((c, i) => {
    const g = digits.get(c)!, x0 = at[i]! + M, a = Math.floor(x0), f = x0 - a;
    for (let y = 0; y < H; y++) for (let x = 0; x <= g.w; x++) {
      const v = (x < g.w ? g.d[y * g.w + x]! * (1 - f) : 0) + (x ? g.d[y * g.w + x - 1]! * f : 0), o = y * w + a + x;
      if (a + x < w && v > d[o]!) d[o] = v;
    }
  });
  return level(soften({ w, h: H, d }, soft));
}

/** The words lie at x, y (pixels of the strip), `size` strip pixels per picture pixel, rising or falling by `slope`. */
interface Pose { x: number; y: number; size: number; slope: number }
function straighten(g: Gray, p: Pose, sign: number, x0: number, x1: number, y0: number, y1: number, step = 1): Gray {
  const w = Math.floor((x1 - x0) / step), h = Math.floor((y1 - y0) / step), d = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = x0 + (i + 0.5) * step, v = y0 + (j + 0.5) * step;
    const fx = Math.min(g.w - 1.001, Math.max(0, p.x + u * p.size - 0.5)), fy = Math.min(g.h - 1.001, Math.max(0, p.y + (v + u * p.slope) * p.size - 0.5));
    const ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy, k = iy * g.w + ix;
    d[j * w + i] = sign * ((g.d[k]! * (1 - ax) + g.d[k + 1]! * ax) * (1 - ay) + (g.d[k + g.w]! * (1 - ax) + g.d[k + g.w + 1]! * ax) * ay);
  }
  return { w, h, d };
}

function findWords(g: Gray, perCard: number, margin: number): { pose: Pose; sign: number; v: number; soft: number } | null {
  const { words } = pictures(), k = 0.32, base = perCard / WIDE;
  // A third of the size is enough to find them.
  const small = shrink(g, Math.round((g.w / base) * k), Math.round((g.h / base) * k));
  const places: { x: number; y: number; size: number; v: number }[] = [];
  const line = soften(words, 1.2);
  for (const size of [0.94, 0.98, 1.02, 1.06]) {
    const t = level(shrink(line, Math.round(words.w * k * size), Math.round(H * k * size)));
    for (let y = 0; y + t.h <= small.h; y++) for (let x = Math.round((margin + 0.13) * WIDE * k); x < (margin + 0.52) * WIDE * k && x + t.w <= small.w; x++) {
      const v = fit(small, t, x, y);
      if (Math.abs(v) > 0.4) places.push({ x, y, size, v });
    }
  }
  places.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  const spots = places.filter((p, i) => !places.slice(0, i).some((q) => Math.abs(p.x - q.x) < 8 && Math.abs(p.y - q.y) < 4)).slice(0, 4);
  let best: ReturnType<typeof findWords> = null;
  for (const s of spots) {
    const sign = Math.sign(s.v);
    let pose: Pose = { x: (s.x / k) * base, y: (s.y / k) * base, size: s.size * base, slope: 0 }, v = -1, soft = 1;
    const half = [0.8, 1.6].map((q) => ({ q, t: level(shrink(soften(words, q), Math.floor(words.w / 2), Math.floor(H / 2))) }));
    const rate = (p: Pose) => { const a = straighten(g, p, sign, 0, words.w - 1, 0, H - 1, 2); return Math.max(...half.map(({ q, t }) => { const r = fit(a, t, 0, 0); if (r > v) soft = q; return r; })); };
    v = rate(pose);
    // Downhill in ever smaller steps.
    for (let f = 4; f >= 0.5; f /= 2) for (let again = true, n = 0; again && n < 12; n++) {
      again = false;
      for (const [dx, dy, ds, dr] of [[f, 0, 0, 0], [0, f, 0, 0], [0, 0, f * 0.004, 0], [0, 0, 0, f * 0.005]] as const) for (const q of [1, -1]) {
        // Size and slope turn around the middle of the words.
        const m = words.w / 2, size = pose.size * (1 + q * ds), slope = pose.slope + q * dr;
        const p = { x: pose.x + q * dx * base + m * (pose.size - size), y: pose.y + q * dy * base + m * (pose.slope * pose.size - slope * size), size, slope }, r = rate(p);
        if (r > v + 1e-4) { v = r; pose = p; again = true; }
      }
    }
    if (!best || v > best.v) best = { pose, sign, v, soft };
  }
  return best;
}

type Tail = keyof typeof START;
/** The company changed its name on cards in the summers of 2009 and 2012. */
function tails(released: string): Tail[] {
  return [...(released < '2009-12' ? ['inc' as const] : []), ...(released > '2009-04' && released < '2012-12' ? ['llc' as const] : []), ...(released > '2012-05' ? ['none' as const] : [])];
}

/** `g` shows the bottom of the straightened card, `perCard` pixels to a full card width, beginning `margin` card widths left of it. */
export function readCopyright(g: Gray, perCard: number, options: OldImprint[], margin = 0): Reading | null {
  if (!options.length) return null;
  const at = findWords(g, perCard, margin);
  if (!at || at.v < 0.55) return null;
  const { words } = pictures(), row = straighten(g, at.pose, at.sign, -LEFT, words.w + RIGHT, -TOP, H + TOP);
  const drawn = new Map<string, Gray>(), pic = (text: string) => { let p = drawn.get(text); if (!p) drawn.set(text, p = write(text, at.soft)); return p; };
  const near = (r: Gray, text: string, x: number, dx: number, dy = 2) => { const p = pic(text); let best = { v: -1, x: 0 }; for (let j = -dy; j <= dy; j++) for (let i = -dx; i <= dx; i++) { const u = LEFT + Math.round(x) - 3 + i, v = fit(r, p, u, TOP + j); if (v > best.v) best = { v, x: u }; } return best; };
  const texts = new Map<string, Said>();
  for (const o of options) { const text = o.of ? `${o.num}/${o.of}` : o.num, id = `${text} ${o.released.slice(0, 4)} ${tails(o.released)}`, t = texts.get(id); if (t) t.keys.push(o.key); else texts.set(id, { text, tails: tails(o.released), year: Number(o.released.slice(0, 4)), keys: [o.key] }); }
  const judge = (r: Gray, dx = 4) => {
    const years = new Map<number, number>(), of = (y: number) => { let v = years.get(y); if (v === undefined) years.set(y, v = near(r, String(y), YEAR, 3).v); return v; };
    return (s: Said) => {
      const places = s.tails.flatMap((t) => [near(r, s.text, START[t], dx), near(r, s.text, START[t] + BRACKET, 3)]), top = places.reduce((a, b) => (b.v > a.v ? b : a));
      // Cards that came out in winter often carry the year before.
      return { x: top.x, score: 0.75 * top.v + 0.25 * Math.max(of(s.year), of(s.year - 1) - 0.05) };
    };
  };
  const real = judge(row), ranked = [...texts.values()].map((s) => ({ s, ...real(s) })).sort((a, b) => b.score - a.score), first = ranked[0]!;
  // 295 and 296 look alike even when they are sharp, so what counts is the lead compared to a perfect picture of the winner.
  // Alone, a number still has to beat what chance would give.
  let lead = Math.min(1, (first.score - 0.3) / 0.4);
  if (ranked.length > 1) {
    const ideal: Gray = { ...row, d: new Float32Array(row.d.length) };
    const put = (text: string, x: number) => { const p = pic(text), low = p.d.reduce((a, b) => Math.min(a, b)); for (let v = 0; v < p.h; v++) for (let u = 0; u < p.w; u++) if (x + u >= 0 && x + u < ideal.w) ideal.d[(v + TOP) * ideal.w + x + u] = (p.d[v * p.w + u]! - low) * 2000; };
    put(String(first.s.year), LEFT + YEAR - 3);
    put(first.s.text, first.x);
    const best = judge(ideal), top = best(first.s).score;
    for (const x of ranked.slice(1, 12)) lead = Math.min(lead, (first.score - x.score) / Math.max(0.004, top - best(x.s).score));
  }
  return { ranked: ranked.map(({ s, score }) => ({ keys: s.keys, score })), score: first.score, lead, lang: null, foil: null, list: false };
}
interface Said { text: string; tails: Tail[]; year: number; keys: string[] }

/** The line alone, as if photographed perfectly, for tests. */
export function writeLine(text: string, year: number, after: Tail, o: Pose & { w: number; h: number }): Gray {
  const { words } = pictures(), row: Gray = { w: LEFT + words.w + RIGHT, h: H + 2 * TOP, d: new Float32Array((LEFT + words.w + RIGHT) * (H + 2 * TOP)) };
  const put = (p: Gray, x: number) => { const low = p.d.reduce((a, b) => Math.min(a, b)), high = p.d.reduce((a, b) => Math.max(a, b)); for (let v = 0; v < p.h; v++) for (let u = 0; u < p.w; u++) row.d[(v + TOP) * row.w + x + u] = ((p.d[v * p.w + u]! - low) / (high - low)) * 255; };
  put(words, LEFT); put(write(String(year), 0.8), LEFT + YEAR - 3); put(write(text, 0.8), Math.round(LEFT + START[after]) - 3);
  const d = new Float32Array(o.w * o.h);
  for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) {
    const u = (x + 0.5 - o.x) / o.size, v = (y + 0.5 - o.y) / o.size - u * o.slope, i = Math.floor(u + LEFT), j = Math.floor(v + TOP);
    if (i >= 0 && j >= 0 && i < row.w && j < row.h) d[y * o.w + x] = row.d[j * row.w + i]!;
  }
  return { w: o.w, h: o.h, d };
}
