import { isBasic } from './decks.ts';
import type { Pull } from './decks.ts';
import { fold } from './query.ts';
import type { Location, Stack, StackKey } from './stock.ts';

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

/** Copies there are of each card, and how many of those neither lie in a deck, nor are lent, nor set aside for a deck. */
export function countOwn(stock: Iterable<Stack>, places: Map<string, Pick<Location, 'kind'>>, planned: Map<StackKey, { qty: number }[]>): Map<string, { all: number; free: number }> {
  const out = new Map<string, { all: number; free: number }>();
  for (const s of stock) if (s.qty > 0 && s.name && !s.traits.includes('proxy')) {
    const c = out.get(s.name) ?? { all: 0, free: 0 }, kind = places.get(s.loc)?.kind;
    c.all += s.qty;
    if (kind !== 'deck' && kind !== 'lent') c.free += Math.max(0, s.qty - (planned.get(s.key) ?? []).reduce((n: number, x: Pick<Pull, 'qty'>) => n + x.qty, 0));
    out.set(s.name, c);
  }
  return out;
}
const read = new WeakMap<Precon, [string, number][]>();
/** Each card of the list and how often, whatever its printing or board. The lists are written by the pipeline, so their form is known. */
export function cardsOf(p: Precon): [string, number][] {
  let l = read.get(p);
  if (!l) {
    const n = new Map<string, number>();
    for (const x of p.list.matchAll(/^(\d+) (.+?) \([^()]+\) \S+(?: \*[FE]\*)?$/gm)) n.set(x[2]!, (n.get(x[2]!) ?? 0) + Number(x[1]));
    read.set(p, l = [...n]);
  }
  return l;
}
/** How much of a deck is there already, in any printing. Basic lands nobody keeps track of are left out, or decks full of them would always look nearly complete. */
export function ownedOf(p: Precon, own: Map<string, { all: number; free: number }>, basics: boolean): { of: number; have: number; free: number } {
  const out = { of: 0, have: 0, free: 0 };
  for (const [name, n] of cardsOf(p)) {
    if (basics && isBasic(name)) continue;
    const c = own.get(name);
    out.of += n; out.have += Math.min(n, c?.all ?? 0); out.free += Math.min(n, c?.free ?? 0);
  }
  return out;
}
