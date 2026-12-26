import { viewKey } from './domain/path.ts';
import type { View } from './store.ts';

/**
 * Keeps the browser's history in step with the app, so that swiping from the edge on an iPhone, the back
 * gesture on Android and the back button of a browser all do what the arrow in the app does.
 *
 * The app decides where it is and says so with `follow`. Every entry carries the whole way to it, therefore
 * a reload or a jump over several entries needs no knowledge of what happened before.
 *
 * Nothing may lie ahead of the list of folders. Otherwise a swipe from the right edge is the system's gesture for
 * going forward and opens the deck one has just left, although the cards are what lies to the right. A browser
 * drops what lies ahead only when an entry is added. Therefore the list is added once more after coming back to it,
 * on top of a second entry of its own, the floor. The next time that one is reused, so the history does not grow.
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
/** The user has gone back from the list to its floor. Adding the list again would never let them out. */
let resting = false;
/** A moment for the system to finish its own animation. */
let pause: ReturnType<typeof setTimeout> | undefined;

const isList = (e: Entry | undefined) => e?.kind === 'places';
const onFloor = (l: Entry[]) => isList(l[0]) && isList(l[1]);
/** The way as the app knows it, without the floor and what lies in front of the page. */
const way = (l: Entry[]) => (onFloor(l) ? l.slice(1) : l).filter((x): x is View => x.kind !== 'over');

function settle() {
  if (moving || !have.length) return;
  let same = 0;
  while (same < have.length && same < want.length && key(have[same]!) === key(want[same]!)) same++;
  const list = isList(want.at(-1));
  if (same === have.length && same === want.length) {
    if (!list || !ahead || resting || pause) return;
    if (have.length > 1) return go(1);
    want = [want[0]!, want[0]!];
  }
  // The first entry that differs is rewritten rather than removed, which also spares a trip back.
  const keep = Math.max(1, Math.min(want.length, same + 1)), back = have.length - keep;
  // Down to the floor at once, if the list is to be added again anyway.
  if (back > 0) return go(list && keep === 2 && same === 2 ? back + 1 : back);
  try {
    if (same < have.length) { history.replaceState(save(want.slice(0, keep)), ''); have = want.slice(0, keep); }
    while (have.length < want.length) { const next = want.slice(0, have.length + 1); history.pushState(save(next), ''); have = next; ahead = resting = false; }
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
  const all = onFloor(have) && isList(stack[0]) ? [stack[0]!, ...stack] : stack;
  want = over ? [...all, { kind: 'over' }] : all;
  settle();
}

/** Returns the way the app was on before a reload, if there is one. */
export function startHistory(onBack: (stack: View[], /** Went forward to something that is no longer there, such as a closed dialog. */ dead: boolean) => void): View[] | null {
  history.scrollRestoration = 'manual';
  const old = read(history.state);
  window.addEventListener('popstate', (e: PopStateEvent) => {
    const now = read(e.state);
    if (moving && now) { moving = false; clearTimeout(waiting); have = now; settle(); return; }
    // A link with a trade code adds an entry of its own; it goes again.
    if (!now) { have = [...have, have.at(-1)!]; settle(); return; }
    // Forward or back, there is something on the other side now. Better once too often than fighting the system for its edge.
    ahead = true;
    const was = have, lists = isList(was.at(-1)) && isList(now.at(-1));
    have = now;
    resting = lists && now.length < was.length;
    if (resting) want = now;
    clearTimeout(pause);
    pause = setTimeout(() => { pause = undefined; settle(); }, 80);
    onBack(way(now), now.at(-1)!.kind === 'over' || (lists && now.length > was.length));
    settle();
  });
  have = old ?? [{ kind: 'all' }];
  ahead = !!old;
  if (!old) history.replaceState(save(have), '');
  const views = way(have);
  // Neither the camera nor a game starts by itself.
  while (views.length && ['scan', 'table'].includes(views.at(-1)!.kind)) views.pop();
  return old && views.length ? views : null;
}
