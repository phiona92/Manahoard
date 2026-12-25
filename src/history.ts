import { viewKey } from './domain/path.ts';
import type { View } from './store.ts';

/**
 * Keeps the browser's history in step with the app, so that swiping from the edge on an iPhone, the back
 * gesture on Android and the back button of a browser all do what the arrow in the app does.
 *
 * The app decides where it is and says so with `follow`. Every entry carries the whole way to it, therefore
 * a reload or a jump over several entries needs no knowledge of what happened before.
 */
type Entry = View | { kind: 'over' };
interface Saved { manahoard: Entry[] }

const key = (e: Entry) => (e.kind === 'over' ? 'over' : viewKey(e));
const read = (state: unknown): Entry[] | null => { const l = (state as Saved | null)?.manahoard; return Array.isArray(l) && l.length ? l : null; };
const save = (l: Entry[]): Saved => ({ manahoard: l });

/** What the browser has, and what it should have. */
let have: Entry[] = [], want: Entry[] = [];
let waiting: ReturnType<typeof setTimeout> | undefined, moving = false;
/** Whether the browser may have something to go forward to. After a reload nobody knows. */
let ahead = false;
export const canGoForward = () => ahead;

function settle() {
  if (moving || !have.length) return;
  let same = 0;
  while (same < have.length && same < want.length && key(have[same]!) === key(want[same]!)) same++;
  if (same === have.length && same === want.length) return;
  // The first entry that differs is rewritten rather than removed, which also spares a trip back.
  const keep = Math.max(1, Math.min(want.length, same + 1)), back = have.length - keep;
  if (back > 0) return go(back);
  try {
    if (same < have.length) { history.replaceState(save(want.slice(0, keep)), ''); have = want.slice(0, keep); }
    while (have.length < want.length) { const next = want.slice(0, have.length + 1); history.pushState(save(next), ''); have = next; ahead = false; }
  } catch { /* Safari allows a hundred changes in half a minute. The next one catches up. */ }
}

/** Going back takes a moment, and nothing else may touch the history meanwhile. */
function go(n: number) {
  moving = ahead = true;
  // Later, because leaving Overboard first has to remove its frame, whose entries count as well.
  setTimeout(() => {
    history.go(-n);
    waiting = setTimeout(() => {
      // It never arrived. The entry at hand takes over the right content instead.
      moving = false;
      have = want;
      try { history.replaceState(save(want), ''); } catch { /* as above */ }
    }, 600);
  }, 0);
}

/** `over` is something in front of the page that going back closes first. */
export function follow(stack: View[], over: boolean) {
  want = over ? [...stack, { kind: 'over' }] : stack;
  settle();
}

/** Returns the way the app was on before a reload, if there is one. */
export function startHistory(onBack: (stack: View[], /** Went forward to a dialog that has long been closed. */ dead: boolean) => void): View[] | null {
  history.scrollRestoration = 'manual';
  const old = read(history.state);
  window.addEventListener('popstate', (e: PopStateEvent) => {
    const now = read(e.state);
    if (moving && now) { moving = false; clearTimeout(waiting); have = now; settle(); return; }
    // A link with a trade code adds an entry of its own; it goes again.
    if (!now) { have = [...have, have.at(-1)!]; settle(); return; }
    // Forward or back, there is something on the other side now. Better once too often than fighting the system for its edge.
    ahead = true;
    have = now;
    onBack(now.filter((x): x is View => x.kind !== 'over'), now.at(-1)!.kind === 'over');
    settle();
  });
  have = old ?? [{ kind: 'all' }];
  ahead = !!old;
  if (!old) history.replaceState(save(have), '');
  const views = have.filter((x): x is View => x.kind !== 'over');
  // Neither the camera nor a game starts by itself.
  while (views.length && ['scan', 'table'].includes(views.at(-1)!.kind)) views.pop();
  return old && views.length ? views : null;
}
