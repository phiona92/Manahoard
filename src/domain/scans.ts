import type { Reading } from '../../scanner/line.ts';
import type { Condition, Finish } from './stock.ts';

/** A scanned card waiting in the pile. The pile survives closing the app. */
export interface ScanItem {
  id?: number; at: number;
  name: string; local: string | null; set: string; cn: string; sid: string; eur: number | null; eurFoil: number | null;
  lang: string; finish: Finish; cond: Condition; qty: number;
  /** Several printings share this picture and nobody has chosen yet. */ open: boolean;
  /** The bottom line of the photo, to compare the number. */ line?: ArrayBuffer;
  /** Place chosen by hand while sorting. */ to?: string;
  /** Belongs to the check of this deck, not to the pile of new cards. */ check?: string;
  /** Seen, but not recognised: the likeliest cards. Such an entry counts for nothing until somebody names it, and `line` shows the whole card. */ doubt?: Guess[];
  /** Recorded with this step, so no longer in the pile, but kept for a while in case it is undone. */ step?: string; used?: boolean;
  /** Kept test photo, whose answer follows from what becomes of this entry. */ shot?: number;
}
/** A card somebody may choose for a place nobody could name. */
export interface Guess { name: string; local: string | null; set: string; cn: string; sid: string }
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

/**
 * What the reading of the collector line settles. Several printings can carry the same line: The List shows by
 * its symbol, and promos by a stamp nobody reads here, so the regular one is assumed.
 */
export function settle<T extends Pick<Candidate, 'set' | 'cn'>>(prints: T[], r: Pick<Reading, 'ranked' | 'list'>): { print: T; open: boolean } | null {
  const keys = new Set(r.ranked[0]?.keys);
  const all = prints.filter((p) => keys.has(`${p.set}/${p.cn}`)), listed = all.filter((p) => p.set === 'plst');
  if (r.list && listed.length) return { print: listed[0]!, open: listed.length > 1 };
  const rest = all.filter((p) => p.set !== 'plst'), plain = rest.filter((p) => /^\d+$/.test(p.cn) && !/^p[a-z0-9]{3}$/.test(p.set));
  const left = plain.length ? plain : rest.length ? rest : listed;
  return left.length ? { print: left[0]!, open: left.length > 1 } : null;
}

/** Version to start with: foil only if wanted and printed, or if there is nothing else. */
export function startFinish(flags: number, wantFoil: boolean): Finish {
  const has = { nonfoil: !!(flags & 1), foil: !!(flags & 2), etched: !!(flags & 4) };
  return wantFoil && has.foil ? 'foil' : has.nonfoil ? 'nonfoil' : has.foil ? 'foil' : has.etched ? 'etched' : 'nonfoil';
}
/** The version of another printing: the same if it exists there, or the closest that does. */
export const fitFinish = (flags: number, now: Finish): Finish => (flags & { nonfoil: 1, foil: 2, etched: 4 }[now] ? now : startFinish(flags, now !== 'nonfoil'));
/** What still needs a person, cards without a name first. */
export const unsettled = <T extends Pick<ScanItem, 'open' | 'doubt'>>(pile: T[]): T[] => [...pile.filter((x) => x.doubt), ...pile.filter((x) => !x.doubt && x.open)];
export const priceOf = (x: Pick<ScanItem, 'finish' | 'eur' | 'eurFoil'>) => (x.finish === 'nonfoil' ? x.eur : x.finish === 'foil' ? x.eurFoil : null);
/** How much fuss a card deserves when it is scanned: more than one euro, more than ten. */
export const tierOf = (x: Parameters<typeof priceOf>[0]) => { const eur = priceOf(x) ?? 0; return eur > 10 ? 3 : eur > 1 ? 2 : 1; };
export function sumUp(pile: ScanItem[]) {
  return { cards: pile.reduce((n, x) => n + x.qty, 0), open: pile.filter((x) => x.open).length, value: pile.reduce((n, x) => n + x.qty * (priceOf(x) ?? 0), 0) };
}
