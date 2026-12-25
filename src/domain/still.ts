/** Cells per side the picture is reduced to. */
const GRID = 24;
/** Measured in docs/DECISIONS.md: a trembling hand stays below, another card in the same place is far above. */
const MOVED = 0.18;

/**
 * Tells whether anything happened in front of the camera since the last picture that was looked at. That costs
 * next to nothing compared to a recognition, which would only repeat the previous answer.
 */
export class Still {
  private before: Float32Array<ArrayBuffer> | null = null;
  private now: Float32Array<ArrayBuffer> = new Float32Array(GRID * GRID);

  /** Compares this picture with the last one passed to `keep`. */
  moved(rgba: ArrayLike<number>, w: number, h: number): boolean {
    const { now, before } = this, count = new Uint16Array(GRID * GRID);
    now.fill(0);
    // Green alone is close enough to brightness, and every second pixel is plenty.
    for (let y = 0; y < h; y += 2) for (let x = 0, row = Math.floor((y * GRID) / h) * GRID; x < w; x += 2) {
      const c = row + Math.floor((x * GRID) / w);
      now[c]! += rgba[(y * w + x) * 4 + 1]!;
      count[c]!++;
    }
    let bright = 0;
    for (let i = 0; i < now.length; i++) bright += now[i]! /= Math.max(1, count[i]!);
    bright /= now.length;
    if (!before) return true;
    // The camera adjusting its exposure is no movement.
    let shift = 0;
    for (let i = 0; i < now.length; i++) shift += now[i]! - before[i]!;
    shift /= now.length;
    const off = now.map((v, i) => Math.abs(v - before[i]! - shift)).sort(), top = Math.round(off.length / 10);
    // Only the cells that changed most count, as a card fills just a part of the picture.
    let sum = 0;
    for (let i = off.length - top; i < off.length; i++) sum += off[i]!;
    return sum / top > MOVED * (bright + 10);
  }
  /** The picture last passed to `moved` is being recognised; the next ones are compared with it. */
  keep() { [this.before, this.now] = [this.now, this.before ?? new Float32Array(GRID * GRID)]; }
  forget() { this.before = null; }
}
