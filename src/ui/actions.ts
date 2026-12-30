import { UNSORTED, TRAITS, change, copyOf, keyOf, mergeTiles, pay, tileId } from '../domain/stock.ts';
import type { Batch, Copy, Draft, Location, Stack, Tile, Trait } from '../domain/stock.ts';
import { rowsOf, slot } from '../domain/decks.ts';
import type { Pull, SlotDraft } from '../domain/decks.ts';
import { commit, inTurn, locationOf, redo as dbRedo, undo as dbUndo, useCollection } from '../data/db.ts';
import { cardsText, num, t } from '../i18n.ts';
import { ownedRows } from '../data/client.ts';
import { open, toast, useUi } from '../store.ts';

export const placeName = (l?: Location) => (!l || l.id === UNSORTED.id ? t('unsorted') : l.name);

/** The tile and pile the buttons act on. In a folder only its own pile counts. */
export function tileOf(id: string | null): Tile | null {
  if (!id) return null;
  const { tiles, places } = useCollection.getState();
  const members = useUi.getState().groups[id];
  if (!members) return tiles.find((x) => x.id === id) ?? null;
  return mergeTiles(id, members.flatMap((m) => tiles.find((x) => x.id === m) ?? []), places);
}

export function chosen(): { tile: Tile; piles: Stack[]; pile: Stack; n: number } | null {
  const { tile: id, pile: key, scope, view, piles: only } = useUi.getState();
  const tile = tileOf(id);
  if (!tile) return null;
  const here = view.kind === 'place' ? tile.stacks.filter((s) => s.loc === view.id) : tile.stacks, fits = only && here.filter((s) => only.has(s.key));
  // What was just changed may no longer match, but it stays chosen.
  const piles = fits?.length ? [...fits, ...here.filter((s) => s.key === key && !only!.has(key))] : here;
  const pile = piles.find((s) => s.key === key) ?? piles[0];
  if (!pile) return null;
  return { tile, piles, pile, n: scope === 'all' ? Math.max(0, pile.qty) : Math.min(scope, Math.max(0, pile.qty)) };
}

export function nextScope(qty: number) {
  useUi.setState((u) => ({ scope: u.scope === 'all' ? 1 : u.scope + 1 >= qty ? 'all' : u.scope + 1 }));
}

/** `label` names the card on screen, for the messages. */
export async function plusOne(s: Stack, label: string) {
  await commit('add', label, [{ qty: 1, from: null, to: s.key, name: s.name }]);
}
export async function minusOne(s: Stack, label: string) {
  if (s.qty < 1) return;
  if (await commit('remove', label, [{ qty: 1, from: s.key, to: null, name: s.name }])) toast(t('removed', { n: 1, c: label }), true);
}
/** A place that already exists, or one that is made in the same step as the cards go there. */
export type Goal = string | ReturnType<typeof locationOf>;
const goalOf = (g: Goal) => (typeof g === 'string' ? { loc: g } : { loc: g.id, locations: [g] });
export async function moveTo(s: Stack, n: number, goal: Goal, place: string, label: string) {
  const { loc, locations } = goalOf(goal), step = await commit('move', label, change(s, n, { loc }), { locations });
  useUi.setState({ pile: null, scope: 'all' });
  if (step) toast(t('moved', { n, c: label, p: place }), true);
}
/** `price` is what was paid per copy: left out to leave it alone, null if nobody knows. */
export async function edit(s: Stack, n: number, patch: Partial<Copy>, label: string, price?: number | null) {
  const drafts = change(s, n, patch).map((d) => (price === undefined ? d : { ...d, price: price ?? undefined, currency: price === null ? undefined : 'EUR' }));
  if (!drafts.length) {
    if (price !== undefined && await commit('edit', label, pay(s, n, price))) toast(t('paidChanged', { c: label }), true);
    return;
  }
  const to = copyOf(drafts[0]!.to!);
  if (!await commit('edit', label, drafts)) return;
  // A tile for all printings stays the same tile, whatever its cards turn into.
  useUi.setState((u) => ({ tile: u.tile && u.groups[u.tile] ? u.tile : tileId(to), pile: drafts[0]!.to, scope: 'all' }));
  toast(t('changed', { n, c: label }), true);
}
/** A card put into a deck by hand belongs there, so its list grows along, if there is one. */
function grown(loc: string, name: string | undefined, n: number): SlotDraft[] {
  const { slots, stock } = useCollection.getState(), list = slots.filter((s) => s.deck === loc && s.board !== 'maybe');
  if (!list.length || !name) return [];
  const here = [...stock.values()].filter((s) => s.loc === loc && s.name === name).reduce((k, s) => k + s.qty, 0) + n;
  const want = list.filter((s) => s.name === name).reduce((k, s) => k + s.qty, 0), old = list.find((s) => s.name === name && s.board === 'main');
  return here > want ? [slot(loc, 'main', name, (old?.qty ?? 0) + here - want, old?.pin)] : [];
}
export const bringIn = (s: Stack, n: number, loc: string, label: string) => inTurn(async () => {
  // The copies meant when it was tapped may have gone with the tap before.
  const now = useCollection.getState().stock.get(s.key), drafts = now ? change(now, n, { loc }) : [];
  if (drafts.length) await commit('move', label, drafts, { slots: grown(loc, s.name, drafts[0]!.qty) });
});

/* ---------- several cards at once ---------- */

/** The copies in a deck that stand for the entries chosen on its list. The same card on another board keeps its own. */
function picked(deck: string, picks: string[]): Pull[] {
  const { decks, stock } = useCollection.getState(), out = new Map<string, Pull>();
  for (const r of rowsOf(deck, decks.decks.get(deck), stock.values())) if (picks.includes(r.slot.id)) for (const { stack, qty } of r.lies) out.set(stack.key, { stack, qty: qty + (out.get(stack.key)?.qty ?? 0) });
  return [...out.values()];
}
/** The copies behind the marked tiles: those in the open folder, or everywhere but in decks unless asked for. */
export function marked(): { piles: Pull[]; cards: number; /** Copies left out because they are in decks or lent. */ bound: number } {
  const { marks, picks, view, markAll, piles: only } = useUi.getState(), { places } = useCollection.getState();
  if (picks && view.kind === 'place') { const piles = picked(view.id, picks); return { piles, cards: piles.reduce((n, s) => n + s.qty, 0), bound: 0 }; }
  // Marked one by one and then as a pile of all versions, a card would be there twice. Of a filtered tile, only what matches is meant.
  const all = [...new Map((marks ?? []).flatMap((id) => tileOf(id)?.stacks ?? []).map((s) => [s.key, s])).values()].filter((s) => s.qty > 0 && (view.kind !== 'place' || s.loc === view.id) && (!only || only.has(s.key))).map((stack): Pull => ({ stack, qty: stack.qty }));
  const isBound = ({ stack: s }: Pull) => view.kind !== 'place' && ['deck', 'lent'].includes(places.get(s.loc)?.kind ?? '');
  const sum = (l: Pull[]) => l.reduce((n, s) => n + s.qty, 0);
  const piles = markAll ? all : all.filter((s) => !isBound(s));
  return { piles, cards: sum(piles), bound: sum(all.filter(isBound)) };
}
async function many(kind: 'move' | 'edit' | 'remove', drafts: Draft[], text: (n: string) => string, locations?: ReturnType<typeof locationOf>[]) {
  const n = drafts.reduce((k, d) => k + d.qty, 0);
  useUi.setState({ marks: null, markAll: false, picks: null });
  if (!n) return;
  if (await commit(kind, cardsText(n), drafts, { locations })) toast(text(num(n)), true);
}
export const moveMany = (goal: Goal, place: string) => { const { loc, locations } = goalOf(goal); return many('move', marked().piles.flatMap((p) => change(p.stack, p.qty, { loc })), (n) => t('manyMoved', { n, p: place }), locations); };
/** `traits` says for some of them whether the cards have it; the others stay as they are on each. */
export const editMany = ({ traits = {}, ...patch }: Omit<Partial<Copy>, 'traits'> & { traits?: Partial<Record<Trait, boolean>> }) => many('edit', marked().piles.flatMap((p) => change(p.stack, p.qty, { ...patch, traits: TRAITS.filter((x) => traits[x] ?? p.stack.traits.includes(x)) })), (n) => t('manyChanged', { n }));
export const removeMany = () => many('remove', marked().piles.map(({ stack: s, qty }) => ({ qty, from: s.key, to: null, name: s.name })), (n) => t('manyRemoved', { n }));

export const add = (c: Copy, n: number, name: string, label: string, price?: number) => inTurn(async () => {
  await commit('add', label, [{ qty: n, from: null, to: keyOf(c), name, ...(price !== undefined && { price, currency: 'EUR' }) }], { slots: grown(c.loc, name, n) });
  toast(t('added', { n: num(n), c: label }), true);
});
/** Opens the printing the pile consists of. */
export async function openCard(s: Stack) {
  const [r] = await ownedRows([tileId(s)]);
  if (r?.o) open({ type: 'card', o: r.o, p: r.p! });
}
/** A step in a few words, such as "Added: Sol Ring". Some already say it themselves. */
export function stepText(b: Batch): string {
  const [p] = b.places ?? [], l = b.label;
  if (b.kind === 'edit' && p && !p.before && !p.after.deleted) return t('step_made', { l });
  if (p?.after.deleted) return t('step_gone', { l });
  return l.includes(': ') || b.kind === 'undo' ? l : t(`step_${b.kind}`, { l });
}
export async function undo() {
  const b = await dbUndo();
  if (b) toast(t('undone', { l: stepText(b) }), 'redo');
}
export async function redo() {
  const b = await dbRedo();
  if (b) toast(t('redone', { l: stepText(b) }));
}

/** Today, for file names. */
export const stamp = () => new Date().toISOString().slice(0, 10);
/** iPhones offer "Save to Files" in the share sheet; everything else downloads. */
export async function saveFile(name: string, content: string | Blob, type: string): Promise<boolean> {
  const file = new File([content], name, { type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if ((e as Error).name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return true;
}
/** Installed on the home screen or as an app of its own. */
export const standalone = () => matchMedia('(display-mode: standalone)').matches || !!(navigator as { standalone?: boolean }).standalone;
const isIos = () => /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isInstalled = () => matchMedia('(display-mode: standalone)').matches;
export const isUninstalledIos = () => isIos() && !isInstalled();
/** What becomes of a newly chosen icon. Only Chrome and its relatives ever change that of an installed app. */
export const iconNote = () => (!isInstalled() ? (isIos() ? 'iconBefore' : 'iconTab') : /Chrome\//.test(navigator.userAgent) ? 'iconLater' : 'iconFixed');
