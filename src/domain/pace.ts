/** How often the large card catalogue is renewed. Prices are small and come every day in any case. */
import type { CatalogFile, Manifest } from '../data/schema.ts';

export const PACES = ['week', 'month', 'hand'] as const;
export type Pace = (typeof PACES)[number];
/** The catalogue is built about once a week; a day less than four weeks, so that the fourth build counts. */
const DAYS: Record<Pace, number> = { week: 0, month: 27, hand: Infinity };

/** What has to be here for a catalogue to work. */
export const filesOf = (m: Manifest, langs: string[]): CatalogFile[] => [m.core, ...m.langs.filter((f) => langs.includes(f.lang!)), m.prices, ...(m.priceIds ? [m.priceIds] : [])];

/**
 * What this device should have, given what it has and what is published. A catalogue that stays gets the new prices all the
 * same, together with the numbers they were sorted by. It only stays if all of it is here: older files are gone from the server.
 */
export function goalOf(have: Manifest | null, now: Manifest, pace: Pace, langs: string[], here: (f: CatalogFile) => boolean): Manifest {
  const { priceIds: _, ...plain } = now;
  if (!have || have.core.name === now.core.name || !now.ids) return plain;
  if (pace === 'week' || Date.parse(now.built) - Date.parse(have.built) >= DAYS[pace] * 864e5) return plain;
  if (langs.some((l) => now.langs.some((f) => f.lang === l) && !have.langs.some((f) => f.lang === l && here(f))) || !here(have.core)) return plain;
  const kept = (k: 'decks' | 'combos') => { const old = have[k]; return old && here(old) ? old : now[k]; };
  return { ...have, prices: now.prices, priceIds: now.ids, decks: kept('decks'), combos: kept('combos') };
}
/** Bytes a full update would load, for the files this device uses. */
export const weightOf = (now: Manifest, langs: string[], scans: boolean) => filesOf(now, langs).reduce((n, f) => n + f.size, 0) + (scans ? now.scan?.size ?? 0 : 0);
