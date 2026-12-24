/** Small image operations on plain arrays, so the same code runs in the browser and in Node. */
export interface Gray { w: number; h: number; d: Float32Array }
export interface Point { x: number; y: number }
/** Corners in reading order of the card: top left, top right, bottom right, bottom left. */
export type Quad = [Point, Point, Point, Point];

export function toGray(rgba: ArrayLike<number>, w: number, h: number, channels = 4): Gray {
  const d = new Float32Array(w * h);
  for (let i = 0, p = 0; i < d.length; i++, p += channels) d[i] = 0.299 * rgba[p]! + 0.587 * rgba[p + 1]! + 0.114 * rgba[p + 2]!;
  return { w, h, d };
}

/** Mean over the covered area; the honest way to make pictures smaller. */
export function shrink(g: Gray, w: number, h: number, x0 = 0, y0 = 0, x1 = g.w, y1 = g.h): Gray {
  const tmp = new Float32Array(w * g.h);
  const out = new Float32Array(w * h);
  const span = (n: number, a: number, b: number, i: number) => [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n] as const;
  const top = Math.max(0, Math.floor(y0)), bottom = Math.min(g.h, Math.ceil(y1));
  for (let x = 0; x < w; x++) {
    const [a, b] = span(w, x0, x1, x);
    const i0 = Math.max(0, Math.floor(a)), i1 = Math.min(g.w, Math.ceil(b));
    for (let y = top; y < bottom; y++) {
      let s = 0;
      for (let i = i0; i < i1; i++) s += g.d[y * g.w + i]! * (Math.min(b, i + 1) - Math.max(a, i));
      tmp[y * w + x] = s / (b - a);
    }
  }
  for (let y = 0; y < h; y++) {
    const [a, b] = span(h, y0, y1, y);
    const i0 = Math.max(0, Math.floor(a)), i1 = Math.min(g.h, Math.ceil(b));
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = i0; i < i1; i++) s += tmp[i * w + x]! * (Math.min(b, i + 1) - Math.max(a, i));
      out[y * w + x] = s / (b - a);
    }
  }
  return { w, h, d: out };
}

/** 3x3 matrix that maps the rectangle (0,0)-(w,h) onto the quad. */
export function homography(w: number, h: number, q: Quad): number[] {
  const [a, b, c, d] = q;
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dx3 = a.x - b.x + c.x - d.x;
  const dy1 = b.y - c.y, dy2 = d.y - c.y, dy3 = a.y - b.y + c.y - d.y;
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (dx3 * dy2 - dx2 * dy3) / det, k = (dx1 * dy3 - dx3 * dy1) / det;
  return [(b.x - a.x + g * b.x) / w, (d.x - a.x + k * d.x) / h, a.x, (b.y - a.y + g * b.y) / w, (d.y - a.y + k * d.y) / h, a.y, g / w, k / h, 1];
}
export function project(m: number[], x: number, y: number): Point {
  const z = m[6]! * x + m[7]! * y + 1;
  return { x: (m[0]! * x + m[1]! * y + m[2]!) / z, y: (m[3]! * x + m[4]! * y + m[5]!) / z };
}

/** Straightens the quad into a w by h picture. */
export function warp(g: Gray, q: Quad, w: number, h: number): Gray {
  const m = homography(w, h, q);
  const d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = project(m, x + 0.5, y + 0.5);
    const fx = Math.min(g.w - 1.001, Math.max(0, p.x - 0.5)), fy = Math.min(g.h - 1.001, Math.max(0, p.y - 0.5));
    const ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy, i = iy * g.w + ix;
    d[y * w + x] = (g.d[i]! * (1 - ax) + g.d[i + 1]! * ax) * (1 - ay) + (g.d[i + g.w]! * (1 - ax) + g.d[i + g.w + 1]! * ax) * ay;
  }
  return { w, h, d };
}

export function blur(g: Gray, sigma: number): Gray {
  const r = Math.ceil(sigma * 3), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const sum = k.reduce((a, b) => a + b);
  const pass = (src: Float32Array, step: number, n: number, lines: number, jump: number) => {
    const out = new Float32Array(src.length);
    for (let l = 0; l < lines; l++) for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = -r; j <= r; j++) {
        // Mirrored at the edge.
        let t = i + j;
        if (t < 0) t = Math.min(n - 1, -t);
        if (t >= n) t = Math.max(0, 2 * n - 2 - t);
        s += src[l * jump + t * step]! * k[j + r]!;
      }
      out[l * jump + i * step] = s / sum;
    }
    return out;
  };
  return { w: g.w, h: g.h, d: pass(pass(g.d, 1, g.w, g.h, g.w), g.w, g.h, g.w, 1) };
}

/** How crisp a picture is: mean square of its second derivative. Falls with blur and shake. */
export function sharpness(g: Gray): number {
  let s = 0, n = 0;
  for (let y = 1; y < g.h - 1; y++) for (let x = 1; x < g.w - 1; x++) {
    const i = y * g.w + x;
    s += (4 * g.d[i]! - g.d[i - 1]! - g.d[i + 1]! - g.d[i - g.w]! - g.d[i + g.w]!) ** 2;
    n++;
  }
  return s / n;
}
