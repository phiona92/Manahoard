import type { Condition, Finish } from './stock.ts';

/** A scanned card waiting in the pile. The pile survives closing the app. */
export interface ScanItem {
  id?: number; at: number;
  name: string; local: string | null; set: string; cn: string; sid: string; eur: number | null; eurFoil: number | null;
  lang: string; finish: Finish; cond: Condition; qty: number;
  /** Several printings share this picture and nobody has chosen yet. */ open: boolean;
  /** The bottom line of the photo, to compare the number. */ line?: ArrayBuffer;
  /** Kept test photo, whose answer follows from what becomes of this entry. */ shot?: number;
}
export interface Candidate { set: string; cn: string; sid: string; eur: number | null; eurFoil: number | null; flags: number }

/**
 * Picks a printing among those that look alike. A fixed set decides for good; otherwise the set most
 * cards of this pile come from is the best bet, and the entry stays open.
 */
export function choose<T extends Candidate>(prints: T[], fixed: string | null, pile: Pick<ScanItem, 'set' | 'open'>[]): { print: T; open: boolean } {
  const only = fixed ? prints.filter((p) => p.set === fixed) : [];
  if (only.length) return { print: only[0]!, open: only.length > 1 };
  const seen = new Map<string, number>();
  for (const x of pile) if (!x.open) seen.set(x.set, (seen.get(x.set) ?? 0) + 1);
  const best = [...prints].sort((a, b) => (seen.get(b.set) ?? 0) - (seen.get(a.set) ?? 0))[0]!;
  return { print: best, open: prints.length > 1 };
}

/** Version to start with: foil only if wanted and printed, or if there is nothing else. */
export function startFinish(flags: number, wantFoil: boolean): Finish {
  const has = { nonfoil: !!(flags & 1), foil: !!(flags & 2), etched: !!(flags & 4) };
  return wantFoil && has.foil ? 'foil' : has.nonfoil ? 'nonfoil' : has.foil ? 'foil' : has.etched ? 'etched' : 'nonfoil';
}
export const priceOf = (x: Pick<ScanItem, 'finish' | 'eur' | 'eurFoil'>) => (x.finish === 'nonfoil' ? x.eur : x.finish === 'foil' ? x.eurFoil : null);
export function sumUp(pile: ScanItem[]) {
  return { cards: pile.reduce((n, x) => n + x.qty, 0), open: pile.filter((x) => x.open).length, value: pile.reduce((n, x) => n + x.qty * (priceOf(x) ?? 0), 0) };
}
