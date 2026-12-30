import { create } from 'zustand';
import { enter, leave, parentOf, viewKey } from './domain/path.ts';
import { NO_FILTERS } from './domain/filters.ts';
import type { Filters } from './domain/filters.ts';
import type { Combo } from './domain/combos.ts';
import type { DeckPrefs } from './domain/deckview.ts';
import { ranged, toggled } from './domain/marks.ts';
import type { Pivot } from './domain/marks.ts';
import type { Notice } from './domain/notice.ts';
import { orderBy } from './domain/order.ts';
import type { CatalogSort, Order, Sort } from './domain/order.ts';
import type { Pace } from './domain/pace.ts';
import { follow, startHistory } from './history.ts';
import type { Icon } from './icons.ts';
import { forgetScroll } from './scroll.ts';

export type Theme = 'system' | 'light' | 'dark' | 'oled';
export type Lang = 'system' | 'de' | 'en';
export interface Prefs { theme: Theme; icon: Icon; lang: Lang; /** Language of card names and pictures. */ cards: string; /** Card languages switched on besides English and German. */ langs: string[]; prices: boolean; /** How soon new cards are fetched. */ pace: Pace; /** One tile per card instead of one per printing. */ byName: boolean; /** Where new cards went last. */ target: string;
  /** Basic lands are taken as given in decklists. */ basics: boolean;
  /** Name friends see when trading. */ me: string; /** Parts of the navigation that are folded up. */ folded: string[]; /** The catalogue starts with its sets. */ bySet: boolean; /** Show every version on its own: among all cards, and within a set. */ each: { all: boolean; set: boolean };
  /** How cards were sorted last; within one set on its own, because there the number counts. */ order: { own: { all: Order<Sort>; set: Order<Sort> }; catalog: { all: Order<CatalogSort>; set: Order<CatalogSort> } };
  /** How decklists are laid out. */ deck: DeckPrefs;
  /** When each notice about the safety of the data was closed. */ closed: Partial<Record<Notice, number>>;
  scan: ScanPrefs }
/** How the scanner fills in what the picture does not tell. */
export interface ScanPrefs { /** Suggest a place for each card instead of putting all in one. */ auto: boolean; /** Suggestions fill decks first. */ fill: boolean; lang: string; foil: boolean; /** Only printings of this set. */ set: string | null; sound: boolean; /** The panel below the picture is folded to a single line. */ slim: boolean; /** Keep photos for tuning the recognition. */ photos: boolean; /** Many cards at once, see scanner/turbo. */ turbo: boolean; camera: string | null }

// theme.js reads theme and icon from this key before the first paint.
const KEY = 'manahoard.prefs';
const browserLang = () => (navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en');

function read(): Prefs {
  const fallback: Prefs = { theme: 'system', icon: 'neutral', lang: 'system', cards: browserLang(), langs: [], prices: true, pace: 'now', byName: false, target: 'unsorted', basics: true, me: '', folded: ['sets'], bySet: false, each: { all: false, set: true }, order: { own: { all: orderBy('added'), set: orderBy('number') }, catalog: { all: orderBy('popular'), set: orderBy('number') } }, deck: { look: 'text', group: 'type', order: { by: 'name', desc: false } }, closed: {}, scan: { auto: false, fill: true, lang: browserLang(), foil: false, set: null, sound: true, slim: false, photos: true, turbo: false, camera: null } };
  // Settings within settings get their defaults, too, when new ones are added.
  try { const p = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return { ...fallback, ...p, each: { ...fallback.each, ...p.each }, order: { own: { ...fallback.order.own, ...p.order?.own }, catalog: { ...fallback.order.catalog, ...p.order?.catalog } }, deck: { ...fallback.deck, ...p.deck }, scan: { ...fallback.scan, ...p.scan } }; } catch { return fallback; }
}
export const usePrefs = create<Prefs>(read);
usePrefs.subscribe((p) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage blocked */ } });

/** For dates, which even one language writes in several ways. */
export const region = (): string => { const own = typeof navigator === 'undefined' ? '' : navigator.language, l = locale(); return own.startsWith(l) && own !== 'en' ? own : l === 'en' ? 'en-GB' : l; };
export const locale = (): 'de' | 'en' => { const { lang } = usePrefs.getState(); return lang === 'system' ? browserLang() : lang; };

/* ---------- what is on screen ---------- */

export type View = { kind: 'all' } | /** The list of folders and decks, a page of its own on phones. */ { kind: 'places' } | { kind: 'place'; id: string } | { kind: 'catalog'; set?: string } | /** The user's own cards of one set. */ { kind: 'set'; code: string } | { kind: 'scan'; /** Compares this deck with what lies on the table. */ check?: string } | { kind: 'lists' } | { kind: 'ideas' } | { kind: 'stats' } | { kind: 'wishes' } | /** Overboard, shown inside this app. */ { kind: 'table'; hash?: string; back?: View };
/** Combos to leaf through, seen from one deck. */
export interface ComboView { deck: string; combos: Combo[]; at?: number }
export type Dialog =
  | { type: 'settings' } | { type: 'sync'; /** Pairing code from a link. */ code?: string } | { type: 'import'; file?: File } | { type: 'view' }
  | { type: 'location'; id?: string; kind?: 'box' | 'deck' } | { type: 'move'; to: 'folder' | 'deck' | 'lent'; /** All marked cards instead of the chosen one. */ many?: boolean; back?: Dialog } | { type: 'edit'; /** The dialog it was opened from, which comes back afterwards. */ back?: Dialog } | { type: 'editMany' } | { type: 'removeMany' } | { type: 'sort' } | { type: 'conflicts' } | { type: 'history' } | { type: 'doctor'; id: string; /** Begins with what can go. */ out?: boolean } | { type: 'hand'; id: string } | { type: 'combos'; id: string } | { type: 'trade'; code?: string } | { type: 'saves'; id: string } | /** Category of entries of a decklist. */ { type: 'tag'; id: string; slots: string[] }
  | { type: 'card'; o: number; p: number; /** Came from "Add card" and goes back there. */ adding?: boolean; place?: string }
  | { type: 'add'; text?: string; /** Onto the wish list instead of into the collection. */ wish?: boolean; /** Folder or deck the cards go to. */ place?: string; from?: AddFrom }
  | ({ type: 'combo' } & ComboView)
  | { type: 'slot'; /** Of a line of a list; of a card that only lies in the deck, as if it were on it. */ id: string } | { type: 'deckMenu'; id: string } | { type: 'deckImport'; id?: string; /** Straight to the decks Wizards has sold. */ sold?: boolean } | { type: 'deckOrder' } | { type: 'upgrade'; id: string; /** Straight to pasting a list, or not even if nothing is planned yet. */ paste?: boolean } | /** Cards leave a deck: entries of its list, or piles the list does not know. */ { type: 'takeOut'; id: string; slots?: string[]; extra?: string[]; label?: string } | { type: 'handoff'; id: string } | { type: 'filters' }
  | null;
export type Scope = 'all' | number;
/** Where added cards come from: another place of the collection, or they are new. Decks also have a list. */
export type AddFrom = 'own' | 'new' | 'list';
interface Ui {
  view: View; /** The way to the view, which is its last part. */ stack: View[]; /** The browser has already shown this change itself. */ quiet: boolean; dialog: Dialog; /** Cards and combos looked at from within the dialog, or from one another. Going back returns to it as it was. */ over: ({ o: number; p: number } | ComboView)[]; text: string; filters: Filters; /** The filter pane is unfolded; on phones it is a dialog instead. */ pane: boolean;
  /** The chosen tile and, within it, the pile the buttons act on. */
  tile: string | null; pile: string | null; scope: Scope;
  /** Ids of marked tiles; null unless cards are being marked. */ marks: string[] | null; /** Start of a range. */ pivot: Pivot | null; /** Marked cards include copies in decks and lent ones. */ markAll: boolean;
  /** Entries of a decklist that are chosen; null unless some are being chosen. */ picks: string[] | null;
  toast: { text: string; undo?: 'undo' | 'redo'; id: number } | null;
  /** Which side of a deck is shown. */ deckTab: 'list' | 'check';
  /** What was typed in "Add card", so going back finds it again. */
  addText: string;
  /** Which tiles are shown as one, by the id of the common tile. */
  groups: Record<string, string[]>;
  /** Piles that match the search, if it asks for certain ones, such as a condition. Null if all of a tile count. */
  piles: ReadonlySet<string> | null;
}
export const useUi = create<Ui>(() => ({ view: { kind: 'all' }, stack: [{ kind: 'all' }], quiet: false, dialog: null, over: [], text: '', filters: NO_FILTERS, pane: false, tile: null, pile: null, scope: 'all', marks: null, pivot: null, markAll: false, picks: null, toast: null, addText: '', deckTab: 'list', groups: {}, piles: null }));
export const open = (dialog: Dialog) => useUi.setState({ dialog, over: [] });
export const close = () => useUi.setState({ dialog: null, over: [] });
/** Shows a card in front of the open dialog. Another printing of the card on top takes its place. */
export const peek = (o: number, p: number) => useUi.setState(({ over }) => ({ over: [...(((x) => x && 'o' in x && x.o === o)(over.at(-1)) ? over.slice(0, -1) : over), { o, p }] }));
/** Shows combos, in front of the open dialog if there is one. */
export const showCombos = (x: ComboView) => useUi.setState(({ dialog, over }) => (dialog ? { over: [...over, x] } : { dialog: { type: 'combo', ...x }, over: [] }));
export const unpeek = () => useUi.setState(({ over }) => ({ over: over.slice(0, -1) }));
/** Whether the folders are a page of their own instead of standing beside the cards. */
/** Also phones on their side, where height is what is missing. The same as in styles.css. */
export const PHONE = '(max-width: 700px), (max-width: 1000px) and (max-height: 500px)';
const phone = () => typeof matchMedia === 'function' && matchMedia(PHONE).matches;

function walk(stack: View[], quiet = false) {
  const old = useUi.getState().stack, view = stack.at(-1)!;
  // A folder opened anew starts at the top. What one goes back to, and the pages of the tab bar, stay as they were left.
  if (!quiet) for (const v of stack) if (parentOf(v, false) && !old.some((x) => viewKey(x) === viewKey(v))) forgetScroll(viewKey(v));
  // Before anything is drawn: the browser keeps a picture of the page one leaves, for swiping back to it.
  follow(stack, false);
  // A search belongs to the page it was typed on. Another folder would look empty, with the reason far away at the top.
  const elsewhere = view.kind === 'places' || (view.kind === 'place' && viewKey(view) !== viewKey(old.at(-1)!));
  useUi.setState({ view, stack, quiet, tile: null, pile: null, scope: 'all', marks: null, markAll: false, picks: null, dialog: null, over: [], ...(elsewhere ? { text: '' } : {}) });
}
export const show = (view: View) => walk(enter(useUi.getState().stack, view, phone()));
/** One level up: from a folder to the list of folders, from a set to all sets. */
export const up = () => { const to = leave(useUi.getState().stack, phone()); if (to) walk(to); };

/* What lies in front of the page: dialogs, and marking cards. Going back closes the topmost. */
interface Layer { close: () => void; closing?: boolean }
const layers: Layer[] = [];
const tell = () => follow(useUi.getState().stack, layers.some((l) => !l.closing));
/** One dialog often makes room for the next, which should not count as leaving and coming back. */
let told = false;
const tellSoon = () => { if (told) return; told = true; queueMicrotask(() => { told = false; tell(); }); };
export function layer(close: () => void): () => void {
  const l: Layer = { close };
  layers.push(l);
  tellSoon();
  return () => { layers.splice(layers.indexOf(l), 1); tellSoon(); };
}
export function startNavigation() {
  const stack = startHistory((stack, dead) => {
    const top = layers.filter((l) => !l.closing).at(-1), same = stack.map(viewKey).join() === useUi.getState().stack.map(viewKey).join();
    if (top) {
      top.closing = true;
      top.close();
      // If it did not go after all, it counts again.
      setTimeout(() => { top.closing = false; if (layers.includes(top)) tell(); }, 400);
    }
    if (!same && stack.length) walk(stack, true);
    // Forward from the list of folders means the cards. A closed dialog that is still in the history must not swallow that.
    else if (dead && !top && phone() && stack.at(-1)?.kind === 'places') walk(enter(stack, { kind: 'all' }, true), true);
  });
  if (stack) useUi.setState({ stack, view: stack.at(-1)! });
  tell();
}
/** Marks or unmarks one card. With `order`, the tiles as shown, it reaches from the card clicked last to this one. */
export const mark = (id: string, order?: string[]) => useUi.setState((s) => {
  // A card chosen before marking began is a start as well.
  const from = s.marks ? (s.pivot?.marks === s.marks ? s.pivot : null) : s.tile ? toggled(null, s.tile) : null;
  const pivot = (order && ranged(from, id, order)) || toggled(s.marks, id);
  return { tile: null, pile: null, marks: pivot.marks, pivot };
});
let timer: ReturnType<typeof setTimeout>;
export function toast(text: string, undo?: 'undo' | 'redo' | boolean) {
  clearTimeout(timer);
  useUi.setState({ toast: { text, undo: undo === true ? 'undo' : undo || undefined, id: Date.now() } });
  timer = setTimeout(() => useUi.setState({ toast: null }), undo ? 6000 : 3500);
}
