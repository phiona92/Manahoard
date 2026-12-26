import { fold } from './query.ts';

/** A deck as Wizards sold it. The list is plain text, so it takes the same way as one that was pasted. */
export interface Precon { name: string; /** Product line, such as "Commander Deck". */ type: string; set: string; released: string; /** Letters in the usual order, empty for colourless. */ colors: string; leads: string[]; /** Languages it was printed in, as far as is known. */ langs?: string[]; /** Page the list was taken from. */ source: string; list: string }

/** Sold in this language, or nothing is known about it. */
export const cameIn = (p: Precon | null, lang: string) => !p?.langs?.length || p.langs.includes(lang);
export const isCommander = (p: Precon) => p.type === 'Commander Deck';
/** Lists copied from Wizards' own pages; a few old ones only survive elsewhere. */
export const isFirstHand = (source: string) => { try { return /(^|\.)wizards\.com$/.test(new URL(source).hostname); } catch { return false; } };

const words = (s: string) => fold(s).replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Every word has to begin one somewhere: in the name, the set, the year or the commander, also translated. */
export function findPrecons(all: Precon[], text: string, local: (name: string) => string | null | undefined = () => null): Precon[] {
  const want = words(text);
  if (!want.length) return all;
  return all.filter((p) => { const hay = words([p.name, p.type, p.set, p.released.slice(0, 4), ...p.leads, ...p.leads.map((l) => local(l) ?? '')].join(' ')); return want.every((w) => hay.some((h) => h.startsWith(w))); });
}
