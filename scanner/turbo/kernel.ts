/** The part of the turbo scanner that has to be fast, compiled from kernel.c, and the memory it works on. */
import { RASTER_H, RASTER_W } from './plane.ts';

/** Raise this when the tiles of the same picture come out differently; stored ones are then made anew. */
export const TILE_RECIPE = 1;
/** Every look is cut into 32 tiles, 20 over the illustration and 12 over the text, with 32 bits each. */
export const TILES = 32, TILE_BYTES = TILES * 4;

interface Exports {
  memory: WebAssembly.Memory;
  init(): void; alloc(n: number): number;
  integral(g: number): void;
  tiles(bits: number, mask: number, dx: number, dy: number, scale: number, keep: number): void;
  search(index: number, size: number, q: number, m: number, lut: number, k: number, look: number, val: number): number;
  rescore(index: number, look: number, n: number, q: number, m: number, lut: number, best: number): void;
  warp(g: number, w: number, h: number, m: number, out: number): void;
  edges(g: number, w: number, h: number, blurred: number, gx: number, gy: number, mag: number): void;
  segments(w: number, h: number, gx: number, gy: number, mag: number, least: number, minLen: number, out: number, max: number): number;
  support(w: number, h: number, gx: number, gy: number, mag: number, ax: number, ay: number, bx: number, by: number, reach: number): number;
  lines(w: number, h: number, gx: number, gy: number, mag: number, hidden: number, m: number, out: number): number;
  paint(hidden: number, w: number, h: number, q: number): void;
  apart(look: number, q: number, m: number, out: number): void;
}

/**
 * How much a tile speaks for a look, by the number of its 24 strongest bits that differ: the logarithm of how much more
 * often that happens with the right look than with a wrong one. A covered tile is expected, so it hardly counts against.
 * Measured on artificial scenes; first the illustration, then the text.
 */
const WEIGHTS = [93, 84, 72, 56, 38, 23, 7, -6, -10, -13, -13, -14, -14, -14, -14, -14, 38, 28, 23, 19, 16, 12, 6, 2, -1, -2, -5, -6, -7, -7, -8, -9];

export class Kernel {
  readonly x: Exports;
  readonly size: number;
  readonly index: number; readonly raster: number; readonly q: number; readonly m: number; readonly lut: number; readonly look: number; readonly val: number; readonly pose: number;

  /** `tiles` holds 128 bytes per look; looks without a picture are all zero. */
  constructor(module: WebAssembly.Module, tiles: Uint8Array) {
    const x = this.x = new WebAssembly.Instance(module, {}).exports as unknown as Exports;
    this.size = tiles.length / TILE_BYTES;
    x.init();
    this.index = x.alloc(tiles.length);
    this.raster = x.alloc(RASTER_W * RASTER_H);
    this.q = x.alloc(TILE_BYTES);
    this.m = x.alloc(TILE_BYTES);
    this.lut = x.alloc(32);
    this.look = x.alloc(1024);
    this.val = x.alloc(1024);
    this.pose = x.alloc(36);
    this.u8(this.index, tiles.length).set(tiles);
    new Int8Array(x.memory.buffer, this.lut, 32).set(WEIGHTS);
  }
  // The memory may move whenever it grows, so views are made on the spot.
  u8(p: number, n: number) { return new Uint8Array(this.x.memory.buffer, p, n); }
  i16(p: number, n: number) { return new Int16Array(this.x.memory.buffer, p, n); }
  i32(p: number, n: number) { return new Int32Array(this.x.memory.buffer, p, n); }
  f32(p: number, n: number) { return new Float32Array(this.x.memory.buffer, p, n); }

  /** The tiles of a card's picture, reduced to the raster. */
  tilesOf(raster: ArrayLike<number>): Uint8Array {
    this.u8(this.raster, RASTER_W * RASTER_H).set(raster);
    this.x.integral(this.raster);
    this.x.tiles(this.q, 0, 0, 0, 1, 32);
    return this.u8(this.q, TILE_BYTES).slice();
  }
}
