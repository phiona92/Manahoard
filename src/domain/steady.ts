import type { Seen } from '../data/scanWorker.ts';

/** Pictures without the last card before it may count once more. */
const GONE = 4;

export type Phase = 'looking' | 'reading' | 'locked';
/**
 * Decides when a card counts as recognised: the same answer twice in a row, at least once with
 * confidence. Then it stays locked until the card is confirmed or gone, so one that keeps lying
 * there is never counted twice.
 */
export class Steady {
  phase: Phase = 'looking';
  look: number | null = null;
  frames = 0;
  private last: number | null = null;
  private empty = 0;
  private done: number | null = null;
  /** The card before this one was the same; whoever counts should ask. */
  repeat = false;
  private before: number | null = null;

  /** Returns true at the moment a card is recognised. */
  see(s: Pick<Seen, 'look' | 'sure' | 'quad'>, cardOf: (look: number) => number): boolean {
    if (this.phase === 'locked') return false;
    this.frames++;
    if (!s.sure || s.look === null) {
      // The last card has to leave the picture before it can count again.
      if (++this.empty >= GONE) { this.done = null; if (!s.quad) this.frames = 0; }
      this.phase = s.quad ? 'reading' : 'looking';
      if (this.empty >= 3) this.last = null;
      return false;
    }
    this.empty = 0;
    const same = this.last !== null && cardOf(this.last) === cardOf(s.look);
    this.last = s.look;
    this.phase = 'reading';
    if (this.done !== null && cardOf(this.done) === cardOf(s.look)) return false;
    this.done = null;
    if (!same) return false;
    this.phase = 'locked';
    this.look = s.look;
    this.repeat = this.before !== null && cardOf(this.before) === cardOf(s.look);
    this.before = s.look;
    return true;
  }
  /** Goes on with the next card. `again` also accepts the same one, for a second copy or a second try. */
  next(again = false) {
    this.done = again ? null : this.look;
    if (again) this.before = null;
    this.phase = 'looking';
    this.look = this.last = null;
    this.frames = this.empty = 0;
  }
}
