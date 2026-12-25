/**
 * Finds a card in a small grey picture: strong straight edges, combined into rectangles with the shape
 * of a card. Several proposals are returned, because the frame inside a card looks much like its outline;
 * which one is right shows when the picture is recognised.
 */
import { blur, homography, project } from './image.ts';
import type { Gray, Point, Quad } from './image.ts';

interface Line { a: number; c: number; s: number; r: number; votes: number }
export interface Found { quad: Quad; score: number }

const ANGLES = 180;
const COSINE = Float32Array.from({ length: ANGLES }, (_, i) => Math.cos((i * Math.PI) / ANGLES));
const SINE = Float32Array.from({ length: ANGLES }, (_, i) => Math.sin((i * Math.PI) / ANGLES));
const RATIO = 63 / 88;

const cross = (a: Line, b: Line): Point | null => {
  const d = a.c * b.s - a.s * b.c;
  return Math.abs(d) < 0.2 ? null : { x: (a.r * b.s - b.r * a.s) / d, y: (b.r * a.c - a.r * b.c) / d };
};
const apart = (a: number, b: number) => { const d = Math.abs(a - b) % ANGLES; return Math.min(d, ANGLES - d); };
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function findCards(photo: Gray, count = 4): Found[] {
  const g = blur(photo, 1.1);
  const { w, h, d } = g;
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h), mag = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const a = d[i - w - 1]!, b = d[i - w + 1]!, e = d[i + w - 1]!, f = d[i + w + 1]!;
    gx[i] = b + 2 * d[i + 1]! + f - a - 2 * d[i - 1]! - e;
    gy[i] = e + 2 * d[i + w]! + f - a - 2 * d[i - w]! - b;
    // Math.hypot is many times slower and guards against sizes that do not occur here.
    mag[i] = Math.sqrt(gx[i]! * gx[i]! + gy[i]! * gy[i]!);
  }
  // Edges count relative to their surroundings, so a dark card on a dark table still has some.
  const near = blur({ w, h, d: mag }, 7).d;
  const diag = Math.ceil(Math.hypot(w, h));
  const acc = new Float32Array(ANGLES * (2 * diag + 1));
  const strength = new Float32Array(w * h);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x, m = mag[i]!;
    if (m < 10) continue;
    // Only the ridge of an edge, across its direction.
    const ax = Math.abs(gx[i]!) > Math.abs(gy[i]!) ? 1 : w;
    if (m < mag[i - ax]! || m < mag[i + ax]!) continue;
    const s = Math.min(1.6, m / (near[i]! + 14));
    if (s < 0.75) continue;
    strength[i] = s;
    const t = ((Math.atan2(gy[i]!, gx[i]!) * ANGLES) / Math.PI + 2 * ANGLES) % ANGLES;
    for (let k = -4; k <= 4; k++) {
      const a = (Math.round(t) + k + ANGLES) % ANGLES;
      acc[a * (2 * diag + 1) + Math.round(x * COSINE[a]! + y * SINE[a]!) + diag]! += s * (1 - Math.abs(k) / 6);
    }
  }

  const row = 2 * diag + 1;
  const peaks: Line[] = [];
  const least = Math.min(w, h) * 0.16;
  for (let a = 0; a < ANGLES; a++) for (let r = 2; r < row - 2; r++) {
    const v = acc[a * row + r]! + 0.6 * (acc[a * row + r - 1]! + acc[a * row + r + 1]!);
    if (v > least) peaks.push({ a, c: COSINE[a]!, s: SINE[a]!, r: r - diag, votes: v });
  }
  peaks.sort((x, y) => y.votes - x.votes);
  const lines: Line[] = [];
  for (const p of peaks) {
    if (lines.length >= 34) break;
    const twin = lines.some((l) => {
      const da = Math.abs(l.a - p.a);
      return da > ANGLES / 2 ? ANGLES - da <= 4 && Math.abs(l.r + p.r) <= 4 : da <= 4 && Math.abs(l.r - p.r) <= 4;
    });
    if (!twin) lines.push(p);
  }

  /** Share of a side that really lies on an edge running along it. */
  const support = (p: Point, q: Point): number => {
    const len = dist(p, q), n = Math.max(8, Math.round(len / 2)), nx = -(q.y - p.y) / len, ny = (q.x - p.x) / len;
    let hit = 0, all = 0;
    for (let i = 1; i < n; i++) {
      const t = 0.06 + (0.88 * i) / n;
      const x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t;
      all++;
      let best = 0;
      for (let o = -2; o <= 2; o++) {
        const xi = Math.round(x + nx * o), yi = Math.round(y + ny * o);
        if (xi < 1 || yi < 1 || xi >= w - 1 || yi >= h - 1) continue;
        const j = yi * w + xi;
        if (mag[j]! > 8 && Math.abs(gx[j]! * nx + gy[j]! * ny) > 0.86 * mag[j]!) best = Math.max(best, Math.min(1, mag[j]! / (near[j]! + 10)));
      }
      hit += best;
    }
    return hit / all;
  };

  const pairs: [Line, Line, number][] = [];
  const small = Math.min(w, h) * 0.3;
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const a = lines[i]!, b = lines[j]!;
    if (apart(a.a, b.a) > 20) continue;
    const gap = Math.abs(Math.abs(a.a - b.a) > ANGLES / 2 ? a.r + b.r : a.r - b.r);
    if (gap > small) pairs.push([a, b, gap]);
  }
  const quads: Found[] = [];
  const sides = new Map<string, number>();
  for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
    const [a, b, gapA] = pairs[i]!, [c, e, gapB] = pairs[j]!;
    if (apart(a.a, c.a) < 60) continue;
    const rough = Math.min(gapA, gapB) / Math.max(gapA, gapB);
    if (rough < RATIO * 0.78 || rough > RATIO * 1.25) continue;
    const p = [cross(a, c), cross(a, e), cross(b, e), cross(b, c)];
    if (p.some((x) => !x || x.x < -0.04 * w || x.y < -0.04 * h || x.x > 1.04 * w || x.y > 1.04 * h)) continue;
    const quad = order(p as Point[]);
    const wide = (dist(quad[0], quad[1]) + dist(quad[3], quad[2])) / 2, tall = (dist(quad[0], quad[3]) + dist(quad[1], quad[2])) / 2;
    const off = Math.abs(Math.log(wide / tall / RATIO));
    if (off > 0.24) continue;
    let sum = 0, worst = 1;
    for (let k = 0; k < 4; k++) {
      const x = quad[k]!, y = quad[(k + 1) % 4]!;
      const id = [x.x, x.y, y.x, y.y].map((v) => Math.round(v)).join();
      let s = sides.get(id);
      if (s === undefined) sides.set(id, s = support(x, y));
      sum += s;
      worst = Math.min(worst, s);
    }
    if (worst < 0.22) continue;
    // Larger is better at equal support: the outline lies outside the frame.
    quads.push({ quad, score: sum / 4 + 0.35 * worst - 0.8 * off + 0.35 * Math.sqrt((wide * tall) / (w * h)) });
  }
  quads.sort((x, y) => y.score - x.score);
  const out: Found[] = [];
  for (const q of quads) {
    if (out.length >= count) break;
    const size = dist(q.quad[0], q.quad[2]);
    if (!out.some((o) => o.quad.every((p, k) => dist(p, q.quad[k]!) < size * 0.03))) out.push({ ...q, quad: refine(q.quad, g, gx, gy) });
  }
  return out;
}

/** Reading order for a card standing roughly upright; the longer sides are the vertical ones. */
export function order(p: Point[]): Quad {
  const cx = p.reduce((s, q) => s + q.x, 0) / 4, cy = p.reduce((s, q) => s + q.y, 0) / 4;
  const round = [...p].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  // Clockwise from somewhere; start so that the first side is a short one on top.
  const long = dist(round[0]!, round[1]!) + dist(round[2]!, round[3]!) > dist(round[1]!, round[2]!) + dist(round[3]!, round[0]!);
  const a = long ? [round[1]!, round[2]!, round[3]!, round[0]!] : round;
  const b = [a[2]!, a[3]!, a[0]!, a[1]!];
  return ((a[0]!.y + a[1]!.y <= b[0]!.y + b[1]!.y ? a : b) as Quad);
}

/** Moves every side onto the steepest point of its edge and fits a line through these points. */
function refine(q: Quad, g: Gray, gx: Float32Array, gy: Float32Array): Quad {
  const { w, h } = g;
  const fits = q.map((p, k) => {
    const r = q[(k + 1) % 4]!, len = dist(p, r), nx = -(r.y - p.y) / len, ny = (r.x - p.x) / len;
    const pts: [number, number, number][] = [];
    for (let i = 0; i < 40; i++) {
      const t = 0.08 + (0.84 * i) / 39, x = p.x + (r.x - p.x) * t, y = p.y + (r.y - p.y) * t;
      let best = 0, at = 0;
      const v = (o: number) => {
        const xi = Math.round(x + nx * o), yi = Math.round(y + ny * o);
        return xi < 1 || yi < 1 || xi >= w - 1 || yi >= h - 1 ? 0 : Math.abs(gx[yi * w + xi]! * nx + gy[yi * w + xi]! * ny);
      };
      for (let o = -2.5; o <= 2.5; o += 0.5) { const s = v(o); if (s > best) { best = s; at = o; } }
      if (best > 10) pts.push([t * len, at, best]);
    }
    if (pts.length < 12) return { p, dx: r.x - p.x, dy: r.y - p.y };
    let a = 0, b = 0;
    // Twice, the second time without the points far off the line.
    for (let round = 0; round < 2; round++) {
      let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (const [x, y, weight] of pts) {
        if (round && Math.abs(y - a - b * x) > 1) continue;
        sw += weight; sx += weight * x; sy += weight * y; sxx += weight * x * x; sxy += weight * x * y;
      }
      const det = sw * sxx - sx * sx;
      if (Math.abs(det) < 1e-6) break;
      a = (sxx * sy - sx * sxy) / det;
      b = (sw * sxy - sx * sy) / det;
    }
    const ux = (r.x - p.x) / len, uy = (r.y - p.y) / len;
    return { p: { x: p.x + nx * a, y: p.y + ny * a }, dx: ux + nx * b, dy: uy + ny * b };
  });
  const meet = (a: (typeof fits)[0], b: (typeof fits)[0], old: Point): Point => {
    const det = a.dx * b.dy - a.dy * b.dx;
    if (Math.abs(det) < 1e-6) return old;
    const t = ((b.p.x - a.p.x) * b.dy - (b.p.y - a.p.y) * b.dx) / det;
    const p = { x: a.p.x + a.dx * t, y: a.p.y + a.dy * t };
    return dist(p, old) < 0.05 * w ? p : old;
  };
  return [meet(fits[3]!, fits[0]!, q[0]), meet(fits[0]!, fits[1]!, q[1]), meet(fits[1]!, fits[2]!, q[2]), meet(fits[2]!, fits[3]!, q[3])];
}

/**
 * What a found rectangle can be, in shares of the card: the card itself, the coloured frame of cards since
 * 2015 with their wide black foot, that of older cards, a sleeve, or a mix where one side was mistaken.
 */
export const RECTS: [number, number, number, number][] = [[0, 0, 1, 1], [0.035, 0.03, 0.963, 0.927], [0.047, 0.034, 0.953, 0.957], [-0.042, -0.029, 1.042, 1.029], [0, 0.03, 1, 1], [0, 0, 1, 0.927]];

/** The card's corners if `q` shows the part `r` of it. */
export function outline(q: Quad, [x0, y0, x1, y1]: [number, number, number, number]): Quad {
  const m = homography(1, 1, q);
  const at = (u: number, v: number) => project(m, (u - x0) / (x1 - x0), (v - y0) / (y1 - y0));
  return [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
}
export const turned = (q: Quad): Quad => [q[2], q[3], q[0], q[1]];
