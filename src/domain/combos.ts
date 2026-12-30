/** Combos as collected by commanderspellbook.com, in short: which cards, and what comes out of them. */

/** What a combo leads to, the most decisive first. */
export const OUTCOMES = ['win', 'turns', 'damage', 'mill', 'combat', 'mana', 'draw', 'tokens', 'life', 'counters', 'other', /* Endless, but none of the above. */ 'loop', 'lock', /* Nobody has lands to play with. */ 'lands'] as const;
export type Outcome = (typeof OUTCOMES)[number];
/** The file: cards with their colours, kinds of further cards some combos need, and the combos, the most played first. */
export interface Book { at: string; cards: [name: string, ci: number][]; needs: string[];
  combos: [id: string, cards: number[], outcomes: number, needs: number[], /** Those of the cards that have to lead the deck. */ leads: number[], /** For two cards: the bracket the site puts it in. Missing in older files. */ bracket?: number][] }

/** Where a card has to be when the combo begins, as the site abbreviates it: battlefield, hand, graveyard, exile, library, command zone. */
export type Zone = 'B' | 'H' | 'G' | 'E' | 'L' | 'C';
/** How a combo works, in the English of the site. In a file of its own, because it is much larger and rarely read. */
export interface How { /** One line per step. */ steps: string; /** What has to be true beforehand, one line each. */ before: string; mana: string; /** For each card, in the order of the combo. */ zones: string[] }
export type Guide = Record<string, [steps: string, before: string, mana: string, zones: string[]]>;

export interface Combo { id: string; cards: string[]; outcomes: Outcome[]; /** Any card that does this, in English. */ needs: string[]; bracket?: number }
export const linkOf = (c: Pick<Combo, 'id'>) => `https://commanderspellbook.com/combo/${c.id}/`;

/** From the wording of the site to one of our outcomes. */
export function outcomeOf(feature: string): Outcome {
  const f = feature.toLowerCase();
  return f === 'mass land denial' ? 'lands' : f === 'lock' ? 'lock' : /win the game|loses? the game/.test(f) ? 'win' : /\bturns\b/.test(f) && !/until|each/.test(f) ? 'turns' : /combat phase/.test(f) ? 'combat' : /damage|lifeloss|life loss/.test(f) ? 'damage' : /(?<!self-)\bmill|library/.test(f) && !/play|cast|onto the battlefield/.test(f) ? 'mill'
    : /\bmana\b|treasure/.test(f) ? 'mana' : /card draw|draw cards|play the exiled|cast (all|any)/.test(f) ? 'draw' : /tokens?\b|copies of/.test(f) ? 'tokens' : /lifegain/.test(f) ? 'life' : /counters|power|large/.test(f) ? 'counters' : /infinite/.test(f) ? 'loop' : 'other';
}
const outcomes = (m: number) => OUTCOMES.filter((_, i) => m & (1 << i));

export interface Near { /** The one card that is missing. */ name: string; combos: Combo[]; /** Lower is more played. */ rank: number }
/** Combos a deck holds, and cards of its colours that would each complete at least one more. */
export function findCombos(book: Book, deck: ReadonlySet<string>, leaders: ReadonlySet<string>, ci: number): { whole: Combo[]; near: Near[] } {
  const here = book.cards.map(([n]) => deck.has(n)), whole: Combo[] = [], near = new Map<number, Near>();
  book.combos.forEach(([id, cards, out, needs, leads, bracket], rank) => {
    let lack = -1;
    for (const c of cards) if (!here[c]) { if (lack >= 0) return; lack = c; }
    if (leads.some((c) => !leaders.has(book.cards[c]![0]))) return;
    const make = (): Combo => ({ id, cards: cards.map((c) => book.cards[c]![0]), outcomes: outcomes(out), needs: needs.map((n) => book.needs[n]!), ...(bracket !== undefined && { bracket }) });
    if (lack < 0) { whole.push(make()); return; }
    const [name, colors] = book.cards[lack]!;
    if (colors & ~ci) return;
    const n = near.get(lack);
    if (n) n.combos.push(make()); else near.set(lack, { name, combos: [make()], rank });
  });
  return { whole: whole.sort((a, b) => a.cards.length + a.needs.length - b.cards.length - b.needs.length), near: [...near.values()] };
}
/** Two cards and nothing else: what the lower brackets rule out. */
export const isPair = (c: Pick<Combo, 'cards' | 'needs'>) => c.cards.length === 2 && !c.needs.length;
/** The bracket such a pair leads to. Below 3 it hangs on something else that has to be there, so it only may. Files without that knowledge count as 4. */
export const bracketOfPair = (c: Pick<Combo, 'bracket'>) => c.bracket ?? 4;
/** For each card, with which others it makes a pair of at least bracket 3. */
export function pairsIn(book: Book): Map<string, { other: string; bracket: number }[]> {
  const out = new Map<string, { other: string; bracket: number }[]>(), add = (a: string, other: string, bracket: number) => { const l = out.get(a); if (l) l.push({ other, bracket }); else out.set(a, [{ other, bracket }]); };
  for (const [, cards, , needs, , b = 4] of book.combos) if (cards.length === 2 && !needs.length && b > 2) { const [x, y] = cards.map((c) => book.cards[c]![0]) as [string, string]; add(x, y, b); add(y, x, b); }
  return out;
}

/** A text with the names of the cards picked out, so that they can be shown the way the pictures call them. Legends often go by the first part of their name. */
export function withNames(text: string, cards: string[], local: (name: string) => string): { text: string; card?: boolean }[] {
  const by = new Map<string, string>();
  for (const c of cards) {
    const front = c.split(' // ')[0]!, short = front.split(',')[0]!;
    if (short !== front) by.set(short, short);
  }
  for (const c of cards) { by.set(c.split(' // ')[0]!, local(c).split(' // ')[0]!); by.set(c, local(c)); }
  const names = [...by.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!names.length) return [{ text }];
  return text.split(new RegExp(`(?<![\\p{L}\\d])(${names.join('|')})(?![\\p{L}\\d])`, 'u')).flatMap((x, i) => (i % 2 ? [{ text: by.get(x)!, card: true }] : x ? [{ text: x }] : []));
}
