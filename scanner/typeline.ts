/**
 * Tells the language of a card by its type line ("Kreatur — Zombie"). What the card is, is already known, so only the
 * words that this type has in each language are laid over the picture. The line starts at the same place on all cards.
 */
import { fit, level, soften } from './copyright.ts';
import { shrink } from './image.ts';
import type { Gray } from './image.ts';
import { FACES } from './typeglyphs.ts';
import { TYPE_LANGS, TYPE_WORDS } from './typewords.ts';

/** The part of the straightened card that holds the line. */
export const TYPE_BOX: [number, number, number, number] = [-0.02, 0.53, 0.66, 0.66];
/** Pixels per card width. */
export const TYPE_WIDE = 560;
const HIGH = 30, CAPS = 16;

export interface Tongue { /** Best first; languages that say the same share an entry. */ ranked: { langs: string[]; score: number }[]; score: number; lead: number }
/** Measured on scans in six languages and on photos, see docs/DECISIONS.md. More languages mean more words that look alike. */
export const isClear = (t: Tongue, langs = 2) => t.score >= 0.6 && t.lead >= (langs > 2 ? 0.09 : 0.06);

const kept = new Map<string, { adv: number; w: number; d: Float32Array }>();
function letter(face: number, c: string) {
  const id = face + c;
  let g = kept.get(id);
  if (!g) {
    const [adv, w, data] = FACES[face]!.letters[c]!, raw = atob(data), d = new Float32Array(w * HIGH);
    for (let i = 0; i < d.length; i++) { const b = raw.charCodeAt(i >> 1); d[i] = (i & 1 ? b & 15 : b >> 4) / 15; }
    kept.set(id, g = { adv, w, d });
  }
  return g;
}
/** Free space that belongs to the picture: before the first letter, and after the last unless more words follow. */
const BEFORE = 0.45, AFTER = 0.5;
const drawn = new Map<string, Gray>();
function write(face: number, text: string): Gray {
  const id = face + text;
  let g = drawn.get(id);
  if (g) return g;
  const more = text.endsWith('*'), chars = [...text.replace('*', '')], x0 = BEFORE * CAPS;
  const w = Math.ceil(x0 + (chars.reduce((n, c) => n + letter(face, c).adv, 0) + (more ? 0 : AFTER)) * CAPS), h = HIGH, d = new Float32Array(w * h);
  let x = x0;
  for (const c of chars) {
    const l = letter(face, c), a = Math.floor(x - 1), f = x - 1 - a;
    for (let v = 0; v < h; v++) for (let u = 0; u <= l.w; u++) {
      const p = (u < l.w ? l.d[v * l.w + u]! * (1 - f) : 0) + (u ? l.d[v * l.w + u - 1]! * f : 0), o = v * w + a + u;
      if (a + u >= 0 && a + u < w && p > d[o]!) d[o] = p;
    }
    x += l.adv * CAPS;
  }
  drawn.set(id, g = soften({ w, h, d }, 0.9));
  return g;
}

/** `g` shows TYPE_BOX of the card, `type` is the card's English type, `langs` the languages in question. */
export function readTongue(g: Gray, perCard: number, type: string, langs: string[]): Tongue | null {
  const words = TYPE_WORDS[type.split(' — ')[0]!.split(' // ')[0]!];
  if (!words) return null;
  const said = new Map<string, string[]>();
  TYPE_LANGS.forEach((l, i) => { if (langs.includes(l)) for (const w of words[i]!.split('|')) said.set(w, [...(said.get(w) ?? []), l]); });
  // Nothing to tell apart if all of them say the same.
  if (said.size < 2) return null;
  const best = new Map<string, number>(), x0 = -TYPE_BOX[0];
  FACES.forEach((face, i) => {
    for (const size of [0.86, 0.93, 1, 1.07]) {
      // Everything is brought to the size of the letters, and to half of it for a first look.
      const k = CAPS / (face.cap * size * perCard), full = shrink(g, Math.round(g.w * k), Math.round(g.h * k)), half = shrink(g, full.w >> 1, full.h >> 1);
      const card = perCard * k, from = Math.max(0, (x0 + 0.03) * card - BEFORE * CAPS), to = (x0 + 0.135) * card - BEFORE * CAPS;
      for (const text of said.keys()) {
        const p = write(i, text);
        if (p.w > full.w - from) continue;
        const small = level(shrink(p, p.w >> 1, p.h >> 1)), sharp = level(p);
        let top = { v: 0, x: 0, y: 0 };
        for (let y = 0; y + small.h <= half.h; y++) for (let x = Math.floor(from / 2); x <= to / 2; x++) { const v = fit(half, small, x, y); if (Math.abs(v) > Math.abs(top.v)) top = { v, x, y }; }
        const s = Math.sign(top.v);
        for (let y = -1; y <= 2; y++) for (let x = -1; x <= 2; x++) { const v = s * fit(full, sharp, top.x * 2 + x, top.y * 2 + y); if (v > (best.get(text) ?? 0)) best.set(text, v); }
      }
    }
  });
  const by = new Map(langs.map((l) => [l, Math.max(0, ...[...said].flatMap(([w, ls]) => (ls.includes(l) ? [best.get(w) ?? 0] : [])))]));
  const ranked: Tongue['ranked'] = [];
  for (const [l, score] of [...by].sort((a, b) => b[1] - a[1])) { const same = ranked.find((r) => r.score === score); if (same) same.langs.push(l); else ranked.push({ langs: [l], score }); }
  return { ranked, score: ranked[0]!.score, lead: ranked[0]!.score - (ranked[1]?.score ?? 0) };
}

/** The line alone, as if photographed perfectly, for tests. `x` is in card widths, `y` in pixels. */
export function writeType(text: string, face: 0 | 1, o: { w: number; h: number; x: number; y: number }): Gray {
  const p = write(face, text), k = (FACES[face]!.cap * TYPE_WIDE) / CAPS, d = new Float32Array(o.w * o.h), x0 = (o.x - TYPE_BOX[0]) * TYPE_WIDE - BEFORE * CAPS * k;
  for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) { const u = Math.floor((x + 0.5 - x0) / k), v = Math.floor((y + 0.5 - o.y) / k); if (u >= 0 && v >= 0 && u < p.w && v < p.h) d[y * o.w + x] = p.d[v * p.w + u]! * 255; }
  return { w: o.w, h: o.h, d };
}
