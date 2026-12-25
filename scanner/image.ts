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

/** Which pixels each of `n` equal parts of `a` to `b` covers, and how much of each. */
function parts(n: number, a: number, b: number, size: number) {
  const from = new Int32Array(n), to = new Int32Array(n), wide = new Float64Array(n), at = new Int32Array(n);
  const share: number[] = [];
  for (let i = 0; i < n; i++) {
    const l = a + ((b - a) * i) / n, r = a + ((b - a) * (i + 1)) / n;
    from[i] = Math.max(0, Math.floor(l)); to[i] = Math.min(size, Math.ceil(r)); wide[i] = r - l; at[i] = share.length;
    for (let k = from[i]!; k < to[i]!; k++) share.push(Math.min(r, k + 1) - Math.max(l, k));
  }
  return { from, to, wide, at, share: Float64Array.from(share) };
}

/** Mean over the covered area; the honest way to make pictures smaller. */
export function shrink(g: Gray, w: number, h: number, x0 = 0, y0 = 0, x1 = g.w, y1 = g.h): Gray {
  const top = Math.max(0, Math.floor(y0)), bottom = Math.min(g.h, Math.ceil(y1));
  const tmp = new Float32Array(w * g.h), out = new Float32Array(w * h), { d } = g;
  const across = parts(w, x0, x1, g.w), down = parts(h, y0, y1, g.h);
  for (let y = top; y < bottom; y++) for (let x = 0, row = y * g.w; x < w; x++) {
    let s = 0;
    for (let i = across.from[x]!, k = across.at[x]!, e = across.to[x]!; i < e; i++, k++) s += d[row + i]! * across.share[k]!;
    tmp[y * w + x] = s / across.wide[x]!;
  }
  const sums = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    sums.fill(0);
    for (let i = down.from[y]!, k = down.at[y]!, e = down.to[y]!; i < e; i++, k++) for (let x = 0, f = down.share[k]!, row = i * w; x < w; x++) sums[x]! += tmp[row + x]! * f;
    for (let x = 0; x < w; x++) out[y * w + x] = sums[x]! / down.wide[y]!;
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
    // Same as project(), without an object for each pixel.
    const u = x + 0.5, v = y + 0.5, z = m[6]! * u + m[7]! * v + 1;
    const fx = Math.min(g.w - 1.001, Math.max(0, (m[0]! * u + m[1]! * v + m[2]!) / z - 0.5)), fy = Math.min(g.h - 1.001, Math.max(0, (m[3]! * u + m[4]! * v + m[5]!) / z - 0.5));
    const ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy, i = iy * g.w + ix;
    d[y * w + x] = (g.d[i]! * (1 - ax) + g.d[i + 1]! * ax) * (1 - ay) + (g.d[i + g.w]! * (1 - ax) + g.d[i + g.w + 1]! * ax) * ay;
  }
  return { w, h, d };
}

export function blur(g: Gray, sigma: number): Gray {
  const { w, h } = g, r = Math.ceil(sigma * 3);
  const k = Float64Array.from({ length: r + 1 }, (_, i) => Math.exp(-(i ** 2) / (2 * sigma * sigma)));
  const sum = k.reduce((a, b) => a + 2 * b, -k[0]!);
  // Where to read beyond the edge: mirrored.
  const mirror = (n: number) => Int32Array.from({ length: n + 2 * r }, (_, i) => { const t = i - r; return t < 0 ? Math.min(n - 1, -t) : t >= n ? Math.max(0, 2 * n - 2 - t) : t; });
  const across = mirror(w), down = mirror(h);
  const mid = new Float32Array(w * h), out = new Float32Array(w * h);
  const line = new Float64Array(w + 2 * r), sums = new Float64Array(w);
  // The kernel is symmetric, so both sides share one multiplication.
  for (let y = 0; y < h; y++) {
    for (let i = 0; i < line.length; i++) line[i] = g.d[y * w + across[i]!]!;
    for (let x = 0, c = r; x < w; x++, c++) {
      let s = line[c]! * k[0]!;
      for (let j = 1; j <= r; j++) s += (line[c - j]! + line[c + j]!) * k[j]!;
      mid[y * w + x] = s / sum;
    }
  }
  // Whole rows at a time; walking down column by column would leave the processor's cache at every step.
  for (let y = 0; y < h; y++) {
    for (let x = 0, row = y * w; x < w; x++) sums[x] = mid[row + x]! * k[0]!;
    for (let j = 1; j <= r; j++) for (let x = 0, f = k[j]!, a = down[y + r - j]! * w, b = down[y + r + j]! * w; x < w; x++) sums[x]! += (mid[a + x]! + mid[b + x]!) * f;
    for (let x = 0; x < w; x++) out[y * w + x] = sums[x]! / sum;
  }
  return { w, h, d: out };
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
