/** Opening hands by the London mulligan: always seven new cards, then one goes under the deck for each time before. */
export interface Table { deck: string[]; /** Places in `deck` of the cards in hand. */ hand: number[]; mulligans: number;
  /** look: keep or not. bottom: choosing what goes under the deck. play: the game is on. */ phase: 'look' | 'bottom' | 'play'; /** Cards drawn since. */ turn: number }

export const deal = (deck: string[], mulligans = 0): Table => ({ deck, hand: deck.slice(0, 7).map((_, i) => i), mulligans, phase: 'look', turn: 0 });
/** With several players, as in Commander, the first mulligan is free. */
export const owed = (t: Table, free: boolean) => Math.min(7, Math.max(0, t.mulligans - Number(free)));
export const keep = (t: Table, free: boolean): Table => ({ ...t, phase: owed(t, free) ? 'bottom' : 'play' });
/** The chosen cards go under the deck and the game begins. */
export function bottom(t: Table, chosen: number[]): Table {
  const down = new Set(chosen), rest = t.deck.filter((_, i) => !down.has(i));
  return { ...t, deck: [...rest, ...t.deck.filter((_, i) => down.has(i))], hand: t.hand.slice(0, t.hand.length - down.size).map((_, i) => i), phase: 'play' };
}
export const draw = (t: Table): Table => (t.hand.length < t.deck.length ? { ...t, hand: [...t.hand, t.hand.length], turn: t.turn + 1 } : t);
