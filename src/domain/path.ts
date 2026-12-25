import type { View } from '../store.ts';

/**
 * Where the app is, as the way that leads there: every view with the ones above it. On phones the list of
 * folders stands above all cards, folders and decks, so that going back always ends there.
 */

/** Full-screen tools. One leaves them for good, so nothing is ever stacked on top of them. */
const passing = (v: View) => v.kind === 'scan' || v.kind === 'table';
/** Pages that lead into decks and folders and want to be found again afterwards. */
const links = (v: View) => v.kind === 'lists' || v.kind === 'ideas' || v.kind === 'stats' || v.kind === 'wishes';
export const viewKey = (v: View) => (v.kind === 'place' ? `place:${v.id}` : v.kind === 'set' ? `set:${v.code}` : v.kind === 'catalog' ? `catalog:${v.set ?? ''}` : v.kind);
const at = (stack: View[], v: View) => stack.findIndex((x) => viewKey(x) === viewKey(v));

/** The view above this one, or null at the top. Large screens show the folders all the time, so there all cards come first. */
export function parentOf(v: View, phone: boolean): View | null {
  if (v.kind === 'places' || passing(v)) return null;
  if (v.kind === 'catalog') return v.set ? { kind: 'catalog' } : null;
  if (v.kind === 'all') return phone ? { kind: 'places' } : null;
  return { kind: phone ? 'places' : 'all' };
}

/** The way after opening a view. No view is in it twice, so it stays short however long someone browses. */
export function enter(stack: View[], to: View, phone: boolean): View[] {
  const top = stack.at(-1), base = top && passing(top) ? stack.slice(0, -1) : stack;
  if (passing(to)) return [...base, to];
  const known = at(base, to);
  if (known >= 0) return [...base.slice(0, known), to];
  // Nothing is above the list of folders.
  if (to.kind === 'places') return [to];
  const last = base.at(-1), parent = parentOf(to, phone);
  if (parent && !(last && links(last) && to.kind === 'place')) {
    const above = at(base, parent);
    if (above >= 0) return [...base.slice(0, above + 1), to];
  }
  return [...base, to];
}

/** The way after going back one level, or null at the top. */
export function leave(stack: View[], phone: boolean): View[] | null {
  const top = stack.at(-1), base = stack.slice(0, -1), before = base.at(-1);
  if (!top) return null;
  if (passing(top)) return base.length ? base : [{ kind: 'all' }];
  if (top.kind === 'place' && before && links(before)) return base;
  const parent = parentOf(top, phone);
  return parent && enter(base, parent, phone);
}
