/** Planes, poses and the few lines of linear algebra the turbo scanner needs. */
import type { Point, Quad } from '../image.ts';

/** A 3 x 3 matrix, row by row, that carries places of one plane to another. */
export type Mat = readonly number[];
/** A card in millimetres, and the raster it is straightened to. */
export const CARD_W = 63, CARD_H = 88, RASTER_W = 80, RASTER_H = 112;
export const UNIT: Mat = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function at(m: Mat, x: number, y: number): Point {
  const z = m[6]! * x + m[7]! * y + m[8]!;
  return { x: (m[0]! * x + m[1]! * y + m[2]!) / z, y: (m[3]! * x + m[4]! * y + m[5]!) / z };
}
/** First `b`, then `a`. */
export function mul(a: Mat, b: Mat): number[] {
  const o = new Array<number>(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3]! * b[j]! + a[i * 3 + 1]! * b[3 + j]! + a[i * 3 + 2]! * b[6 + j]!;
  return o;
}
export function inv(m: Mat): number[] {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const A = e * i - f * h, D = f * g - d * i, G = d * h - e * g, t = a * A + b * D + c * G;
  return [A, c * h - b * i, b * f - c * e, D, a * i - c * g, c * d - a * f, G, b * g - a * h, a * e - b * d].map((v) => v / t);
}
/** A card's millimetres on the table: its top left corner lies at x, y, its top side runs along c, s. */
export const lay = (x: number, y: number, c: number, s: number): Mat => [c, -s, x, s, c, y, 0, 0, 1];
/** The same, given its middle and its angle. */
export const pose = (cx: number, cy: number, a: number): Mat => {
  const c = Math.cos(a), s = Math.sin(a);
  return lay(cx - (c * CARD_W) / 2 + (s * CARD_H) / 2, cy - (s * CARD_W) / 2 - (c * CARD_H) / 2, c, s);
};
export const quadOf = (m: Mat): Quad => [at(m, 0, 0), at(m, CARD_W, 0), at(m, CARD_W, CARD_H), at(m, 0, CARD_H)];
/** Carries a rectangle of w x h onto four corners. */
export function onto(w: number, h: number, [a, b, c, d]: Quad): number[] {
  const x1 = b.x - c.x, x2 = d.x - c.x, x3 = a.x - b.x + c.x - d.x, y1 = b.y - c.y, y2 = d.y - c.y, y3 = a.y - b.y + c.y - d.y;
  const det = x1 * y2 - x2 * y1 || 1e-9, g = (x3 * y2 - x2 * y3) / det, k = (x1 * y3 - x3 * y1) / det;
  return [(b.x - a.x + g * b.x) / w, (d.x - a.x + k * d.x) / h, a.x, (b.y - a.y + g * b.y) / w, (d.y - a.y + k * d.y) / h, a.y, g / w, k / h, 1];
}
/** Solves A x = y in place; null if there is no answer. */
export function solve(A: number[][], y: number[]): number[] | null {
  const n = y.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(A[j]![i]!) > Math.abs(A[p]![i]!)) p = j;
    [A[i], A[p]] = [A[p]!, A[i]!];
    [y[i], y[p]] = [y[p]!, y[i]!];
    const r = A[i]!;
    for (let j = i + 1; j < n; j++) {
      const q = A[j]!, f = q[i]! / r[i]!;
      if (!f) continue;
      for (let t = i; t < n; t++) q[t]! -= f * r[t]!;
      y[j]! -= f * y[i]!;
    }
  }
  const out = new Array<number>(n);
  for (let i = n; i--;) { let s = y[i]!; for (let j = i + 1; j < n; j++) s -= A[i]![j]! * out[j]!; out[i] = s / A[i]![i]!; }
  return out.every(Number.isFinite) ? out : null;
}
