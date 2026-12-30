import { UNSORTED, change, copyOf, keyOf, mergeTiles, tileId } from '../domain/stock.ts';
import type { Copy, Draft, Location, Stack, Tile } from '../domain/stock.ts';
import { nameOf, rowsOf, slot } from '../domain/decks.ts';
import type { SlotDraft } from '../domain/decks.ts';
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
  const { tile: id, pile: key, scope, view } = useUi.getState();
  const tile = tileOf(id);
  if (!tile) return null;
  const piles = view.kind === 'place' ? tile.stacks.filter((s) => s.loc === view.id) : tile.stacks;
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
export async function edit(s: Stack, n: number, patch: Partial<Copy>, label: string) {
  const drafts = change(s, n, patch);
  if (!drafts.length) return;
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

/** All copies in a deck of the entries chosen on its list. */
function picked(deck: string, picks: string[]): Stack[] {
  const { decks, stock } = useCollection.getState(), names = new Set(rowsOf(deck, decks.decks.get(deck), stock.values()).filter((r) => picks.includes(r.slot.id) && r.slot.board !== 'maybe').map((r) => r.slot.name));
  return [...stock.values()].filter((s) => s.loc === deck && s.qty > 0 && names.has(nameOf(s)));
}
/** The copies behind the marked tiles: those in the open folder, or everywhere but in decks unless asked for. */
export function marked(): { piles: Stack[]; cards: number; /** Copies left out because they are in decks or lent. */ bound: number } {
  const { marks, picks, view, markAll } = useUi.getState(), { places } = useCollection.getState();
  if (picks && view.kind === 'place') { const piles = picked(view.id, picks); return { piles, cards: piles.reduce((n, s) => n + s.qty, 0), bound: 0 }; }
  const all = (marks ?? []).flatMap((id) => tileOf(id)?.stacks ?? []).filter((s) => s.qty > 0 && (view.kind !== 'place' || s.loc === view.id));
  const isBound = (s: Stack) => view.kind !== 'place' && ['deck', 'lent'].includes(places.get(s.loc)?.kind ?? '');
  const sum = (l: Stack[]) => l.reduce((n, s) => n + s.qty, 0);
  const piles = markAll ? all : all.filter((s) => !isBound(s));
  return { piles, cards: sum(piles), bound: sum(all.filter(isBound)) };
}
async function many(kind: 'move' | 'edit' | 'remove', drafts: Draft[], text: (n: string) => string, locations?: ReturnType<typeof locationOf>[]) {
  const n = drafts.reduce((k, d) => k + d.qty, 0);
  useUi.setState({ marks: null, markAll: false, picks: null });
  if (!n) return;
  if (await commit(kind, cardsText(n), drafts, { locations })) toast(text(num(n)), true);
}
export const moveMany = (goal: Goal, place: string) => { const { loc, locations } = goalOf(goal); return many('move', marked().piles.flatMap((s) => change(s, s.qty, { loc })), (n) => t('manyMoved', { n, p: place }), locations); };
export const editMany = (patch: Partial<Copy>) => many('edit', marked().piles.flatMap((s) => change(s, s.qty, patch)), (n) => t('manyChanged', { n }));
export const removeMany = () => many('remove', marked().piles.map((s) => ({ qty: s.qty, from: s.key, to: null, name: s.name })), (n) => t('manyRemoved', { n }));

export const add = (c: Copy, n: number, name: string, label: string) => inTurn(async () => {
  await commit('add', label, [{ qty: n, from: null, to: keyOf(c), name }], { slots: grown(c.loc, name, n) });
  toast(t('added', { n: num(n), c: label }), true);
});
/** Opens the printing the pile consists of. */
export async function openCard(s: Stack) {
  const [r] = await ownedRows([tileId(s)]);
  if (r?.o) open({ type: 'card', o: r.o, p: r.p! });
}
export async function undo() {
  const b = await dbUndo();
  if (b) toast(t('undone', { l: b.label }), 'redo');
}
export async function redo() {
  const b = await dbRedo();
  if (b) toast(t('redone', { l: b.label }));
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
