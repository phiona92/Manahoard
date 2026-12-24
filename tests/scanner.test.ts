import { describe, expect, it } from 'vitest';
import { findCards } from '../scanner/corners.ts';
import { HashIndex, WORDS, hashCard } from '../scanner/hash.ts';
import { blur, homography, project } from '../scanner/image.ts';
import type { Gray, Quad } from '../scanner/image.ts';
import { isSure, recognise } from '../scanner/recognise.ts';
import { packScan, unpackScan } from '../src/data/schema.ts';
import { Steady } from '../src/domain/steady.ts';
import { crc32, zip } from '../src/domain/zip.ts';

/** A made-up card: black border, frame, and an illustration of soft blobs that depends on the seed. */
function card(seed: number, w = 252, h = 352): Gray {
  let s = seed * 7919 + 1;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const blobs = Array.from({ length: 14 }, () => [0.1 + rnd() * 0.8, 0.1 + rnd() * 0.46, 0.05 + rnd() * 0.12, rnd() * 220 - 110] as const);
  const d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    let g = 18;
    if (u > 0.05 && u < 0.95 && v > 0.036 && v < 0.955) g = 165;
    if (u > 0.08 && u < 0.92 && v > 0.1 && v < 0.56) g = 120 + blobs.reduce((a, [bx, by, r, z]) => a + z * Math.exp(-((u - bx) ** 2 + (v - by) ** 2) / (2 * r * r)), 0);
    if (v > 0.64 && v < 0.9 && u > 0.1 && u < 0.9) g = 150 + 14 * Math.sin(u * 90 + v * 300) * Math.sin(v * 170);
    d[y * w + x] = Math.max(0, Math.min(255, g));
  }
  return { w, h, d };
}
function scene(c: Gray, q: Quad, back = 150, w = 360, h = 480): Gray {
  const d = new Float32Array(w * h).map((_, i) => back + ((i * 7919) % 13));
  const m = homography(1, 1, q);
  // Forward mapping with enough samples to leave no holes.
  for (let y = 0; y < c.h * 2; y++) for (let x = 0; x < c.w * 2; x++) {
    const p = project(m, (x + 0.5) / (c.w * 2), (y + 0.5) / (c.h * 2));
    const i = Math.floor(p.y) * w + Math.floor(p.x);
    if (p.x >= 0 && p.x < w && p.y >= 0 && p.y < h) d[i] = c.d[(y >> 1) * c.w + (x >> 1)]!;
  }
  // No lens is perfectly sharp.
  return blur({ w, h, d }, 0.9);
}
const tilted: Quad = [{ x: 70, y: 60 }, { x: 290, y: 78 }, { x: 278, y: 398 }, { x: 52, y: 374 }];
const all = Array.from({ length: 60 }, (_, i) => card(i + 1));
const hashes = new Uint32Array(all.length * WORDS);
all.forEach((c, i) => hashes.set(hashCard(c), i * WORDS));
const index = new HashIndex(hashes);
const ids = all.map((_, i) => i);

describe('recognition', () => {
  it('finds the corners of a tilted card', () => {
    const best = Math.min(...findCards(scene(all[3]!, tilted)).map((f) => Math.max(...f.quad.map((p, i) => Math.hypot(p.x - tilted[i]!.x, p.y - tilted[i]!.y)))));
    expect(best).toBeLessThan(5);
  });
  it('names the right card, on a light and a dark table', () => {
    for (const n of [0, 17, 42]) for (const back of [150, 60]) {
      const r = recognise(scene(all[n]!, tilted, back), index, ids)!;
      expect([r.hits[0]!.look, isSure(r), r.upsideDown]).toEqual([n, true, false]);
    }
  });
  it('knows a card that lies upside down', () => {
    const [a, b, c, d] = tilted;
    const r = recognise(scene(all[5]!, [c, d, a, b]), index, ids)!;
    expect([r.hits[0]!.look, r.upsideDown]).toEqual([5, true]);
  });
  it('stays unsure about a card it has never seen, and about an empty table', () => {
    const r = recognise(scene(card(999), tilted), index, ids);
    expect(!!r && isSure(r)).toBe(false);
    const none = recognise({ w: 360, h: 480, d: new Float32Array(360 * 480).fill(140) }, index, ids);
    expect(none).toBeNull();
  });
  it('is stored and read back unchanged', () => {
    const sid = '4cbc6901-6a4a-4d0a-83ea-7eefa3b35021';
    const x = unpackScan(packScan([sid, sid], hashes.slice(0, 2 * WORDS)));
    expect(x.sids()).toEqual([sid, sid]);
    expect([...x.hashes]).toEqual([...hashes.slice(0, 2 * WORDS)]);
    // Node hands out pieces of a larger buffer; the build once read those from the wrong place.
    const packed = packScan([sid, sid], hashes.slice(0, 2 * WORDS));
    const piece = Buffer.concat([Buffer.from('xyz'), packed]).subarray(3);
    expect([...unpackScan(piece).hashes]).toEqual([...hashes.slice(0, 2 * WORDS)]);
    expect(unpackScan(piece).sids()).toEqual([sid, sid]);
  });
});

describe('counting cards', () => {
  const quad = tilted, card1 = { look: 1, sure: true, quad }, card2 = { look: 2, sure: true, quad }, none = { look: null, sure: false, quad: null };
  const same = (l: number) => l;
  it('needs the same answer twice', () => {
    const s = new Steady();
    expect([card1, card2, card1, card1].map((x) => s.see(x, same))).toEqual([false, false, false, true]);
  });
  it('does not count a card twice while it lies there', () => {
    const s = new Steady();
    s.see(card1, same); s.see(card1, same);
    s.next();
    expect([card1, card1, card1, none, card1, card1].map((x) => s.see(x, same))).not.toContain(true);
    for (let i = 0; i < 4; i++) s.see(none, same);
    expect([card1, card1].map((x) => s.see(x, same))).toEqual([false, true]);
  });
  it('takes another card at once, and the same one on request', () => {
    const s = new Steady();
    s.see(card1, same); s.see(card1, same);
    s.next();
    expect([card2, card2].map((x) => s.see(x, same))).toEqual([false, true]);
    s.next(true);
    expect([card2, card2].map((x) => s.see(x, same))).toEqual([false, true]);
  });
});

describe('zip', () => {
  it('has the structure other programs expect', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const b = Buffer.concat(zip([{ name: 'ä.txt', data: new TextEncoder().encode('hi') }, { name: 'b', data: new Uint8Array() }]));
    expect(b.readUInt32LE(0)).toBe(0x04034b50);
    const end = b.length - 22;
    expect(b.readUInt32LE(end)).toBe(0x06054b50);
    expect(b.readUInt16LE(end + 10)).toBe(2);
    expect(b.readUInt32LE(b.readUInt32LE(end + 16))).toBe(0x02014b50);
    expect(b.readUInt32LE(end + 12) + b.readUInt32LE(end + 16)).toBe(end);
  });
});
