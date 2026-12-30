/**
 * How the list of a deck looked at some time. Each is one entry on a list without a deck, like a planned upgrade: it
 * syncs, restores and undoes like one, and versions of the app that know nothing of it pass it on untouched.
 */
import { slot, slotId } from './decks.ts';
import type { Board, Slot, SlotDraft } from './decks.ts';

export const SAVE = 'save:';
/** Card, copies, board, and the printing if the list asked for one. */
export type Line = [name: string, qty: number, board: Board, set?: string, cn?: string];
export interface Save { id: string; title: string; at: string; /** When it was made, as ISO time. */ made: string; lines: Line[] }

const BY: Board[] = ['commander', 'main', 'side', 'maybe'];
export const linesOf = (list: Slot[]): Line[] => [...list].sort((a, b) => BY.indexOf(a.board) - BY.indexOf(b.board) || a.name.localeCompare(b.name))
  .map((s) => (s.pin ? [s.name, s.qty, s.board, s.pin.set, s.pin.cn] : [s.name, s.qty, s.board]));
/** `made` tells it from the others of this deck. */
export const saveOf = (deck: string, title: string, list: Slot[], made: string): SlotDraft => ({ ...slot(SAVE + deck, 'main', made, 1), note: title, lines: linesOf(list) });
export const savesOf = (slots: Slot[], deck: string): Save[] => slots.filter((s) => s.deck === SAVE + deck && s.lines?.length)
  .map((s) => ({ id: s.id, title: s.note ?? '', at: s.at, made: s.name, lines: s.lines! })).sort((a, b) => (a.made < b.made ? 1 : -1));

export interface Change { name: string; qty: number; board: Board }
/** What is in the second list but not in the first, and the other way round. Only the numbers count, not the printings. */
export function changes(from: Line[], to: Line[]): { more: Change[]; less: Change[] } {
  const n = new Map<string, Change>();
  const add = (l: Line[], by: number) => { for (const [name, qty, board] of l) { const k = slotId('', board, name), c = n.get(k) ?? { name, qty: 0, board }; c.qty += qty * by; n.set(k, c); } };
  add(to, 1); add(from, -1);
  const all = [...n.values()].filter((c) => c.qty).sort((a, b) => a.name.localeCompare(b.name));
  return { more: all.filter((c) => c.qty > 0), less: all.filter((c) => c.qty < 0).map((c) => ({ ...c, qty: -c.qty })) };
}
/** Makes the list what it was. Notes and categories of cards that are still on it stay. */
export function bringBack(deck: string, now: Slot[], lines: Line[]): SlotDraft[] {
  const want = new Map(lines.map(([name, qty, board, set, cn]) => { const s = slot(deck, board, name, qty, set && cn ? { set, cn } : undefined); return [s.id, s] as const; }));
  return [...now.filter((s) => !want.has(slotId(deck, s.board, s.name))).map((s) => slot(deck, s.board, s.name, 0, s.pin)), ...want.values()];
}
