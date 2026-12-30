/** One day's worth of the collection. `prices` is per tile, in cents, and only kept for recent days. */
export interface Day { day: string; value: number; cards: number; prices?: Record<string, number> }
export const KEEP_PRICES = 35, KEEP_DAYS = 1100;

/** The day to compare with: the latest that is at least `back` days old, or else the oldest there is. */
export function before(days: Day[], back: number): Day | null {
  const last = days.at(-1);
  if (!last) return null;
  const limit = new Date(Date.parse(last.day) - back * 864e5).toISOString().slice(0, 10), old = days.filter((d) => d.day < last.day && d.prices);
  return old.filter((d) => d.day <= limit).at(-1) ?? old[0] ?? null;
}
/** Price of one tile in euro, on the days it is known for. */
export const pricesOf = (days: Day[], id: string): { day: string; value: number }[] => days.flatMap((d) => (d.prices?.[id] ? [{ day: d.day, value: d.prices[id] / 100 }] : []));
export interface Move { id: string; then: number; now: number; /** For all copies owned today. */ sum: number }
/** What prices alone did to the cards owned today, without what was bought or sold. */
export function movers(now: Record<string, number>, then: Record<string, number>, qty: Map<string, number>): { total: number; moves: Move[] } {
  const moves = Object.entries(now).flatMap(([id, p]): Move[] => { const old = then[id], n = qty.get(id) ?? 0; return old && n > 0 && old !== p ? [{ id, then: old, now: p, sum: (p - old) * n }] : []; });
  return { total: moves.reduce((n, m) => n + m.sum, 0), moves: moves.sort((a, b) => Math.abs(b.sum) - Math.abs(a.sum)) };
}
/** Round steps for an axis that covers the values. */
export function ticks(min: number, max: number, count = 3): number[] {
  const span = Math.max(max - min, Math.abs(max) * 0.02, 1), raw = span / count, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const from = Math.floor(min / step) * step, out: number[] = [];
  for (let v = from; out.length < 2 || v < max + step * 0.999; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}
