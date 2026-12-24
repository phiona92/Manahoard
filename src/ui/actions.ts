import { UNSORTED, change, copyOf, keyOf, mergeTiles, tileId } from '../domain/stock.ts';
import type { Copy, Location, Stack, Tile } from '../domain/stock.ts';
import { commit, redo as dbRedo, undo as dbUndo, useCollection } from '../data/db.ts';
import { num, t } from '../i18n.ts';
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
  await commit('remove', label, [{ qty: 1, from: s.key, to: null, name: s.name }]);
  toast(t('removed', { n: 1, c: label }), true);
}
export async function moveTo(s: Stack, n: number, loc: string, place: string, label: string) {
  await commit('move', label, change(s, n, { loc }));
  useUi.setState({ pile: null, scope: 'all' });
  toast(t('moved', { n, c: label, p: place }), true);
}
export async function edit(s: Stack, n: number, patch: Partial<Copy>, label: string) {
  const drafts = change(s, n, patch);
  if (!drafts.length) return;
  const to = copyOf(drafts[0]!.to!);
  await commit('edit', label, drafts);
  // A tile for all printings stays the same tile, whatever its cards turn into.
  useUi.setState((u) => ({ tile: u.tile && u.groups[u.tile] ? u.tile : tileId(to), pile: drafts[0]!.to, scope: 'all' }));
  toast(t('changed', { n, c: label }), true);
}
export async function add(c: Copy, n: number, name: string, label: string) {
  await commit('add', label, [{ qty: n, from: null, to: keyOf(c), name }]);
  toast(t('added', { n: num(n), c: label }), true);
}
/** Opens the printing the pile consists of. */
export async function openCard(s: Stack) {
  const [r] = await ownedRows([tileId(s)]);
  if (r?.o) open({ type: 'card', o: r.o, p: r.p! });
}
export async function undo() {
  const b = useCollection.getState().undo;
  if (!b) return;
  await dbUndo();
  toast(t('undone', { l: b.label }), 'redo');
}
export async function redo() {
  const b = useCollection.getState().redo;
  if (!b) return;
  await dbRedo();
  toast(t('redone', { l: b.label }));
}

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
export const isUninstalledIos = () =>
  (/iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) && !matchMedia('(display-mode: standalone)').matches;
