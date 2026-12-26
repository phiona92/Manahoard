/** How often a device takes what is new about cards. Prices come every day in any case. */
import type { CatalogFile, Manifest } from '../data/schema.ts';

export const PACES = ['now', 'week', 'month', 'hand'] as const;
export type Pace = (typeof PACES)[number];
/** Days to wait. A little less than the name says, as nobody opens the app at the same hour every time. */
const DAYS: Record<Pace, number> = { now: -Infinity, week: 6.5, month: 27, hand: Infinity };

/** What has to be here for a catalogue to work. */
export const filesOf = (m: Manifest, langs: string[]): CatalogFile[] => {
  const mine = (l: CatalogFile[]) => l.filter((f) => langs.includes(f.lang!));
  return [m.core, ...mine(m.langs), ...(m.patch ? [m.patch.core, ...mine(m.patch.langs)] : []), m.prices, ...(m.priceIds ? [m.priceIds] : [])];
};
/** As of when a device knows the cards. */
const stamp = (m: Manifest) => Date.parse(m.patch?.built ?? m.built);
export const isNewer = (now: Manifest, have: Manifest) => now.core.name !== have.core.name || now.patch?.core.name !== have.patch?.core.name;

/**
 * What this device should have, given what it has and what is published. Usually that is the same catalogue with a newer
 * patch, every four weeks a new one. Whoever waits gets the new prices all the same. Waiting only works while everything
 * old is here: such files are gone from the server.
 */
export function goalOf(have: Manifest | null, now: Manifest, pace: Pace, langs: string[], here: (f: CatalogFile) => boolean): Manifest {
  const { priceIds: _, ...plain } = now;
  if (!have || !isNewer(now, have) || stamp(now) - stamp(have) >= DAYS[pace] * 864e5) return plain;
  const missing = langs.some((l) => now.langs.some((f) => f.lang === l) && !have.langs.some((f) => f.lang === l));
  if (missing || filesOf(have, langs).some((f) => f !== have.prices && f !== have.priceIds && !here(f))) return plain;
  // The same catalogue: what a later patch adds stands behind everything else, so its prices fit as they are.
  if (have.core.name === now.core.name) return { ...plain, patch: have.patch };
  if (!now.ids) return plain;
  const kept = (k: 'decks' | 'combos' | 'steps') => { const old = have[k]; return old && here(old) ? old : now[k]; };
  return { ...have, prices: now.prices, priceIds: now.ids, decks: kept('decks'), combos: kept('combos'), steps: kept('steps') };
}
