/**
 * Follows a flat table from picture to picture: how the current one came out of an earlier one. Works on tiny pictures
 * and takes about a millisecond or two, so outlines can stick to their cards while the next recognition is still busy.
 */
import type { Bytes } from './find.ts';
import { UNIT, inv, mul, solve } from './plane.ts';
import type { Mat } from './plane.ts';

/** Long side of the pictures it works on. */
export const TINY = 160;
interface Level { d: Float32Array; w: number; h: number; /** Pixels worth a look, their place in units of the picture and how each of the eight numbers changes them. */ at: Int32Array; x: Float32Array; y: Float32Array; j: Float32Array }

function level(d: Float32Array, w: number, h: number): Level {
  const at: number[] = [], j: number[] = [], xs: number[] = [], ys: number[] = [], s = 2 / w;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, gx = (d[i + 1]! - d[i - 1]!) / (2 * s), gy = (d[i + w]! - d[i - w]!) / (2 * s);
    if (gx * gx + gy * gy < (3 / s) ** 2) continue;
    // The middle of the picture is 0, 0, and it reaches from -1 to 1. That keeps all eight numbers of the same size.
    const u = (x + 0.5) * s - 1, v = (y + 0.5 - h / 2) * s, q = gx * u + gy * v;
    at.push(i); xs.push(u); ys.push(v);
    j.push(gx * u, gx * v, gx, gy * u, gy * v, gy, -q * u, -q * v);
  }
  return { d, w, h, at: Int32Array.from(at), x: Float32Array.from(xs), y: Float32Array.from(ys), j: Float32Array.from(j) };
}
function pyramid({ d, w, h }: { d: Float32Array; w: number; h: number }): { d: Float32Array; w: number; h: number }[] {
  const out = [{ d, w, h }];
  while (out.length < 3) {
    const p = out.at(-1)!, w2 = p.w >> 1, h2 = p.h >> 1, o = new Float32Array(w2 * h2);
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { const i = 2 * y * p.w + 2 * x; o[y * w2 + x] = (p.d[i]! + p.d[i + 1]! + p.d[i + p.w]! + p.d[i + p.w + 1]!) / 4; }
    out.push({ d: o, w: w2, h: h2 });
  }
  return out;
}
/** Noise would look like edges, so it is smoothed away first. */
function soft(g: Bytes): { d: Float32Array; w: number; h: number } {
  const { w, h } = g, a = new Float32Array(w * h), d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; a[i] = (g.d[x ? i - 1 : i]! + 2 * g.d[i]! + g.d[x < w - 1 ? i + 1 : i]!) / 4; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; d[i] = (a[y ? i - w : i]! + 2 * a[i]! + a[y < h - 1 ? i + w : i]!) / 4; }
  return { d, w, h };
}

export class Follow {
  private ref: Level[] | null = null;
  private last: ReturnType<typeof pyramid> | null = null;
  private m: Mat = UNIT;
  /** Later pictures are compared with the one last passed to `track`, or with this one. */
  keep(g?: Bytes) {
    if (g) this.last = pyramid(soft(g));
    this.ref = this.last && this.last.map((l) => level(l.d, l.w, l.h));
    this.m = UNIT;
  }
  /** Places in the kept picture -> places in this one, both in shares of the picture's width. Null if it got lost. */
  track(g: Bytes): Mat | null {
    const now = this.last = pyramid(soft(g)), ref = this.ref;
    if (!ref || ref[0]!.w !== g.w || ref[0]!.h !== g.h) return null;
    // The inner measure has its zero in the middle.
    let m = this.m, share = 0;
    for (let l = 2; l >= 0; l--) {
      const r = ref[l]!, n = now[l]!, k = n.w / 2;
      if (r.at.length < 40) continue;
      for (let round = 0; round < (l ? 12 : 5); round++) {
        const e = new Float32Array(r.at.length), ok = new Uint8Array(r.at.length);
        let sum = 0, count = 0;
        for (let i = 0; i < r.at.length; i++) {
          const u = r.x[i]!, v = r.y[i]!, z = 1 / (m[6]! * u + m[7]! * v + m[8]!);
          const x = ((m[0]! * u + m[1]! * v + m[2]!) * z + 1) * k - 0.5, y = (m[3]! * u + m[4]! * v + m[5]!) * z * k + n.h / 2 - 0.5;
          if (!(x >= 0 && y >= 0 && x < n.w - 1 && y < n.h - 1)) continue;
          const ix = x | 0, iy = y | 0, ax = x - ix, ay = y - iy, p = iy * n.w + ix;
          e[i] = (n.d[p]! * (1 - ax) + n.d[p + 1]! * ax) * (1 - ay) + (n.d[p + n.w]! * (1 - ax) + n.d[p + n.w + 1]! * ax) * ay - r.d[r.at[i]!]!;
          ok[i] = 1; sum += e[i]!; count++;
        }
        if (count < 40) return this.lost();
        // The camera adjusting its exposure is no movement. A hand in the picture is, but not of the table.
        const shift = sum / count, A = Array.from({ length: 8 }, () => new Array<number>(8).fill(0)), b = new Array<number>(8).fill(0), J = r.j;
        let good = 0;
        for (let i = 0; i < r.at.length; i++) {
          if (!ok[i]) continue;
          const d = e[i]! - shift, wt = 1 / (1 + (d / 12) ** 2), o = i * 8;
          if (Math.abs(d) < 14) good++;
          for (let p = 0; p < 8; p++) { const jp = J[o + p]! * wt; b[p]! += jp * d; const row = A[p]!; for (let q = p; q < 8; q++) row[q]! += jp * J[o + q]!; }
        }
        share = good / r.at.length;
        for (let p = 0; p < 8; p++) { for (let q = 0; q < p; q++) A[p]![q] = A[q]![p]!; A[p]![p]! *= 1.001; A[p]![p]! += 1e-3; }
        const s = solve(A, b);
        if (!s) return this.lost();
        // The step was measured in the kept picture, so it is undone there.
        const step = inv([1 + s[0]!, s[1]!, s[2]!, s[3]!, 1 + s[4]!, s[5]!, s[6]!, s[7]!, 1]);
        m = mul(m, step);
        m = m.map((v) => v / m[8]!);
        if (Math.max(...s.map(Math.abs)) < 0.0004) break;
      }
    }
    if (share < 0.55 || !m.every(Number.isFinite)) return this.lost();
    this.m = m;
    const half = g.h / g.w / 2;
    return mul([0.5, 0, 0.5, 0, 0.5, half, 0, 0, 1], mul(m, [2, 0, -1, 0, 2, -2 * half, 0, 0, 1]));
  }
  private lost() { this.m = UNIT; return null; }
}
/** How far the corners and the middle of the picture have moved, in shares of its width. */
export function travel(m: Mat, tall: number): number {
  let far = 0;
  for (const [x, y] of [[0, 0], [1, 0], [1, tall], [0, tall], [0.5, tall / 2]] as const) { const z = m[6]! * x + m[7]! * y + m[8]!; far = Math.max(far, Math.hypot((m[0]! * x + m[1]! * y + m[2]!) / z - x, (m[3]! * x + m[4]! * y + m[5]!) / z - y)); }
  return far;
}
