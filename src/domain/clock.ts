/**
 * Hybrid logical clock: sorts like time, never runs backwards, and differs between devices.
 * As text, so it can be compared and indexed directly.
 */
export class Clock {
  private ms = 0;
  private n = 0;
  private device: string;
  private now: () => number;
  constructor(device: string, now: () => number = Date.now) { this.device = device; this.now = now; }
  /** Learns from what other devices or earlier sessions wrote. */
  see(at: string) {
    const [ms = '', n = ''] = at.split('-');
    const t = parseInt(ms, 36), k = parseInt(n, 36);
    if (Number.isNaN(t) || t < this.ms || (t === this.ms && k <= this.n)) return;
    this.ms = t;
    this.n = k || 0;
  }
  next(): string {
    const t = this.now();
    if (t > this.ms) { this.ms = t; this.n = 0; } else this.n++;
    return `${this.ms.toString(36).padStart(9, '0')}-${this.n.toString(36).padStart(4, '0')}-${this.device}`;
  }
}
export const timeOf = (at: string) => parseInt(at.split('-')[0] ?? '', 36) || 0;

/** cyrb53: short, even hash for names and files. Not for secrets. */
export function hash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
