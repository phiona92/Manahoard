import { commit, inTurn, useCollection } from '../data/db.ts';
import { formatOf, keepWords, roleOfTag, slot, slotId } from '../domain/decks.ts';
import type { Allocation, Board, Pull, Slot, SlotDraft } from '../domain/decks.ts';
import { change } from '../domain/stock.ts';
import type { Location } from '../domain/stock.ts';
import { listAfter, sizeOf, talkText, upgradeOf } from '../domain/upgrade.ts';
import { num, t } from '../i18n.ts';
import { toast } from '../store.ts';
import { placeName } from './actions.ts';

export const listOf = (deck: string) => useCollection.getState().slots.filter((s) => s.deck === deck);
const entry = (deck: string, board: Board, name: string) => useCollection.getState().slots.find((s) => s.id === slotId(deck, board, name));

export const addToList = (deck: string, name: string, label: string, n = 1, board: Board = 'main') => inTurn(async () => {
  const old = entry(deck, board, name);
  await commit('edit', label, [], { slots: [slot(deck, board, name, (old?.qty ?? 0) + n, old?.pin)] });
});
/** `s` is the entry as it was shown. What counts is the difference, so quick taps add up. */
export const setQty = (s: Slot, qty: number, label: string) => inTurn(async () => {
  const now = useCollection.getState().slots.find((x) => x.id === s.id) ?? { ...s, qty: 0 };
  await commit('edit', label, [], { slots: [slot(s.deck, s.board, s.name, Math.max(0, now.qty + qty - s.qty), now.pin)] });
});
/** To another board; two entries of the same card there become one. */
export async function setBoard(s: Slot, board: Board, label: string) {
  if (board === s.board) return;
  const there = entry(s.deck, board, s.name);
  await commit('edit', label, [], { slots: [slot(s.deck, s.board, s.name, 0, s.pin), keepWords(slot(s.deck, board, s.name, s.qty + (there?.qty ?? 0), s.pin ?? there?.pin), there, s)] });
}
/** Note and category of an entry; empty text takes them away. */
export const setWords = (s: Slot, words: { note?: string; tag?: string }, label: string) => inTurn(async () => {
  // A dialog may write its note as it closes, and by then the card may have left the list.
  const now = useCollection.getState().slots.find((x) => x.id === s.id);
  if (now) await commit('edit', label, [], { slots: [{ ...slot(now.deck, now.board, now.name, now.qty, now.pin), ...words }] });
});
export const setTags = (list: Slot[], tag: string, label: string) => commit('edit', label, [], { slots: list.map((s) => ({ ...slot(s.deck, s.board, s.name, s.qty, s.pin), tag })) });
/** Categories of the user's own, in every deck, those of this one first. */
export function ownTags(slots: Slot[], deck: string): string[] {
  const own = (l: Slot[]) => [...new Set(l.flatMap((s) => (s.tag && !roleOfTag(s.tag) ? [s.tag] : [])))].sort((a, b) => a.localeCompare(b));
  return [...new Set([...own(slots.filter((s) => s.deck === deck)), ...own(slots)])];
}
/** Puts cards where the pull list wants them. */
export async function fetchCards(items: { pull: Pull; deck: string }[], label: string) {
  const drafts = items.flatMap(({ pull, deck }) => change(pull.stack, pull.qty, { loc: deck }));
  const step = await commit('move', label, drafts);
  if (!step) return;
  const n = drafts.reduce((k, d) => k + d.qty, 0), decks = new Set(items.map((i) => i.deck));
  const to = decks.size === 1 ? placeName(useCollection.getState().places.get([...decks][0]!)) : t('decks');
  toast(t('moved', { n: num(n), c: label, p: to }), true);
}
/** Writes down what lies in the deck right now, on top of what the list has. */
export async function listContents(deck: Location, only?: Pull[]) {
  const { stock } = useCollection.getState();
  const cards = only ?? [...stock.values()].filter((s) => s.loc === deck.id && s.qty > 0).map((stack) => ({ stack, qty: stack.qty }));
  const out = new Map<string, SlotDraft>();
  for (const { stack: s, qty } of cards) {
    if (!s.name) continue;
    const id = slotId(deck.id, 'main', s.name), old = out.get(id) ?? entry(deck.id, 'main', s.name);
    out.set(id, slot(deck.id, 'main', s.name, (old?.qty ?? 0) + qty, old?.pin ?? { set: s.set, cn: s.cn }));
  }
  await commit('edit', deck.name, [], { slots: [...out.values()] });
}
export async function dismantle(deck: Location, to: string) {
  const { stock, places } = useCollection.getState();
  const drafts = [...stock.values()].filter((s) => s.loc === deck.id && s.qty > 0).flatMap((s) => change(s, s.qty, { loc: to }));
  if (!await commit('move', deck.name, drafts)) return;
  toast(t('dismantled', { n: num(drafts.reduce((k, d) => k + d.qty, 0)), p: placeName(places.get(to)) }), true);
}

export interface Errand { pull: Pull; deck: string }
/** All cards to fetch, by the place they are in, so nobody opens a box twice. */
export function errands(a: Allocation, places: Map<string, Location>, only?: string): { place: Location; items: Errand[] }[] {
  const by = new Map<string, Errand[]>();
  for (const [deck, d] of a.decks) if (!only || deck === only) for (const r of d.rows) for (const pull of r.pulls) by.set(pull.stack.loc, [...(by.get(pull.stack.loc) ?? []), { pull, deck }]);
  return [...by].flatMap(([loc, items]) => { const place = places.get(loc); return place ? [{ place, items: items.sort((x, y) => (x.pull.stack.name ?? '').localeCompare(y.pull.stack.name ?? '')) }] : []; }).sort((x, y) => placeName(x.place).localeCompare(placeName(y.place)));
}
export function toBuy(a: Allocation, only?: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const [deck, d] of a.decks) if (!only || deck === only) for (const r of d.rows) { const n = r.missing; if (n > 0) out.set(r.slot.name, (out.get(r.slot.name) ?? 0) + n); }
  return new Map([...out].sort((x, y) => x[0].localeCompare(y[0])));
}
export async function copyText(text: string, done: string) {
  try { await navigator.clipboard.writeText(text); toast(done); } catch { toast(t('noClipboard')); }
}
/** The deck with its planned upgrade, ready to be pasted into a chat with an AI. */
export function copyWithPlan(l: Location) {
  const { slots } = useCollection.getState(), list = listOf(l.id), plan = upgradeOf(slots, l.id), some = plan.ins.length + plan.outs.length > 0;
  const changed = listAfter(l.id, list, plan.ins, plan.outs), ids = new Set(changed.map((s) => s.id));
  const next = sizeOf(l, [...list.filter((s) => !ids.has(s.id)), ...changed]).n, format = formatOf(l, list);
  // Commander knows no sideboard, so it is only spoken of where there is one.
  const sided = [...list, ...plan.ins].some((s) => s.board === 'side') || (!!format && format !== 'commander');
  const about = [t('aiDeck', { d: l.name }), ...(format ? [t('aiFormat', { f: t(`fmt_${format}`) })] : []), t(some ? 'aiSizes' : 'aiSize', { a: num(sizeOf(l, list).n), b: num(next) }), '', t(some ? 'aiPlan' : 'aiNoPlan'), '', t('aiAnswer', { s: sided ? ` ${t('aiSide')}` : '' })].join('\n');
  return copyText(talkText(about, list, plan), t('copied'));
}
