/**
 * Recognises a card by its picture, without any training. Three regions are reduced to the signs of
 * their lowest frequencies, 128 bits each. Slightly wrong corners would ruin that, so the photo is
 * compared in several slightly shifted positions and the best one counts.
 */
import { blur, shrink, warp } from './image.ts';
import type { Gray, Quad } from './image.ts';

/** Raise this when fingerprints of the same picture come out differently; stored ones are then made anew. */
export const RECIPE = 2;
export const CARD_W = 160, CARD_H = 224;
const N = 32, LOW = 12;
export const WORDS = 12;
/** Illustration; illustration with even contrast; whole card with even contrast. In units of 320 x 448. */
const REGIONS: [number, number, number, number, boolean][] = [[25, 45, 295, 250, false], [25, 45, 295, 250, true], [12, 12, 308, 436, true]];
const COS = Float32Array.from({ length: LOW * N }, (_, i) => Math.cos((Math.PI * (2 * (i % N) + 1) * Math.floor(i / N)) / (2 * N)) * (i < N ? Math.SQRT1_2 : 1));

function even(g: Gray): Gray {
  const m = blur(g, 9);
  const sq = blur({ ...g, d: g.d.map((v, i) => (v - m.d[i]!) ** 2) }, 9);
  return { ...g, d: g.d.map((v, i) => (v - m.d[i]!) / (Math.sqrt(sq.d[i]!) + 12)) };
}

/** Bits of one 32 x 32 region, written into four words. */
function bits(g: Gray, out: Uint32Array, at: number) {
  const t = new Float32Array(LOW * N), f = new Float32Array(LOW * LOW);
  for (let k = 0; k < LOW; k++) for (let y = 0; y < N; y++) { let s = 0; for (let x = 0; x < N; x++) s += g.d[y * N + x]! * COS[k * N + x]!; t[k * N + y] = s; }
  for (let k = 0; k < LOW; k++) for (let j = 0; j < LOW; j++) { let s = 0; for (let y = 0; y < N; y++) s += t[k * N + y]! * COS[j * N + y]!; f[j * LOW + k] = s; }
  const low = f.subarray(1, 129);
  const median = Float32Array.from(low).sort()[64]!;
  for (let i = 0; i < 128; i++) if (low[i]! > median) out[at + (i >> 5)]! |= 1 << (i & 31);
}

/** `card` shows nothing but the straightened card, in any size. */
export function hashCard(card: Gray, dx = 0, dy = 0, scale = 1): Uint32Array {
  const out = new Uint32Array(WORDS);
  const sx = card.w / 320, sy = card.h / 448;
  REGIONS.forEach(([x0, y0, x1, y1, flat], i) => {
    // Shifting and scaling the window is the same as moving the card, only cheaper.
    const at = (v: number, mid: number, d: number, s: number) => ((v - mid) / scale + mid - d) * s;
    const r = shrink(card, N, N, at(x0, 160, dx, sx), at(y0, 224, dy, sy), at(x1, 160, dx, sx), at(y1, 224, dy, sy));
    bits(flat ? even(r) : r, out, i * 4);
  });
  return out;
}

const SHIFTS: [number, number, number][] = [[0, 0, 1]];
for (const x of [-6, 0, 6]) for (const y of [-8, 0, 8]) for (const s of [0.965, 1, 1.035]) if (x || y || s !== 1) SHIFTS.push([x, y, s]);

/** All positions of a photographed card, as one list of hashes. */
export function hashPhoto(photo: Gray, q: Quad, poses = SHIFTS.length): Uint32Array {
  const card = warp(photo, q, CARD_W, CARD_H);
  const out = new Uint32Array(poses * WORDS);
  SHIFTS.slice(0, poses).forEach(([x, y, s], i) => out.set(hashCard(card, x, y, s), i * WORDS));
  return out;
}

/** Number of set bits. */
export function ones(v: number) {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

export interface Hit { look: number; /** 1 is identical, 0 is chance. */ score: number }

export class HashIndex {
  readonly size: number;
  private h: Uint32Array;
  private best: Uint16Array;
  /** `h` holds twelve words per look; looks without a picture are all zero. */
  constructor(h: Uint32Array) { this.h = h; this.size = h.length / WORDS; this.best = new Uint16Array(this.size); }

  /** The most similar looks, best first. */
  find(query: Uint32Array, count = 12): Hit[] {
    const { h, size, best } = this;
    const poses = query.length / WORDS;
    best.fill(999);
    // Most looks differ clearly in the illustration alone, so the rest is only compared where it can matter.
    for (let p = 0; p < poses; p++) {
      const q = p * WORDS;
      const a = query[q]!, b = query[q + 1]!, c = query[q + 2]!, d = query[q + 3]!;
      for (let i = 0, k = 0; i < size; i++, k += WORDS) {
        let n = ones(h[k]! ^ a) + ones(h[k + 1]! ^ b);
        if (n > 26) continue;
        n += ones(h[k + 2]! ^ c) + ones(h[k + 3]! ^ d);
        if (n > 50) continue;
        for (let w = 4; w < WORDS; w++) n += ones(h[k + w]! ^ query[q + w]!);
        if (n < best[i]!) best[i] = n;
      }
    }
    const hits: Hit[] = [];
    for (let i = 0; i < size; i++) {
      const n = best[i]!;
      if (n === 999 || (hits.length === count && 1 - n / 192 <= hits[count - 1]!.score)) continue;
      hits.push({ look: i, score: 1 - n / 192 });
      hits.sort((x, y) => y.score - x.score);
      if (hits.length > count) hits.pop();
    }
    return hits;
  }
}
