import { create } from 'zustand';
import { NO_FILTERS } from './domain/filters.ts';
import type { Filters } from './domain/filters.ts';

export type Theme = 'system' | 'light' | 'dark' | 'oled';
export type Lang = 'system' | 'de' | 'en';
export interface Prefs { theme: Theme; lang: Lang; /** Language of card names and pictures. */ cards: 'de' | 'en'; prices: boolean; /** One tile per card instead of one per printing. */ byName: boolean; /** Where new cards went last. */ target: string;
  /** Basic lands are taken as given in decklists. */ basics: boolean;
  scan: ScanPrefs }
/** How the scanner fills in what the picture does not tell. */
export interface ScanPrefs { lang: string; foil: boolean; /** Only printings of this set. */ set: string | null; sound: boolean; /** Keep photos for tuning the recognition. */ photos: boolean; camera: string | null }

// theme.js reads this key before the first paint.
const KEY = 'manahoard.prefs';
const browserLang = () => (navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en');

function read(): Prefs {
  const fallback: Prefs = { theme: 'system', lang: 'system', cards: browserLang(), prices: true, byName: false, target: 'unsorted', basics: true, scan: { lang: browserLang(), foil: false, set: null, sound: true, photos: true, camera: null } };
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return fallback; }
}
export const usePrefs = create<Prefs>(read);
usePrefs.subscribe((p) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage blocked */ } });

export const locale = (): 'de' | 'en' => { const { lang } = usePrefs.getState(); return lang === 'system' ? browserLang() : lang; };

/* ---------- what is on screen ---------- */

export type View = { kind: 'all' } | { kind: 'place'; id: string } | { kind: 'catalog' } | { kind: 'scan' } | { kind: 'lists' };
export type Dialog =
  | { type: 'settings' } | { type: 'sync' } | { type: 'import'; file?: File } | { type: 'places' }
  | { type: 'location'; id?: string; kind?: 'box' | 'deck' } | { type: 'move'; to: 'folder' | 'deck' | 'lent' } | { type: 'edit' }
  | { type: 'card'; o: number; p: number; /** Came from "Add card" and goes back there. */ adding?: boolean }
  | { type: 'add'; text?: string; /** Goes on this deck's list instead of into the collection. */ deck?: string }
  | { type: 'slot'; id: string } | { type: 'deckMenu'; id: string } | { type: 'deckImport'; id?: string } | { type: 'deckOrder' } | { type: 'handoff'; id: string } | { type: 'filters' }
  | null;
export type Scope = 'all' | number;
interface Ui {
  view: View; dialog: Dialog; text: string; filters: Filters; /** The filter pane is unfolded; on phones it is a dialog instead. */ pane: boolean;
  /** The chosen tile and, within it, the pile the buttons act on. */
  tile: string | null; pile: string | null; scope: Scope;
  toast: { text: string; undo?: 'undo' | 'redo'; id: number } | null;
  /** Which side of a deck is shown. */ deckTab: 'list' | 'cards';
  /** What was typed in "Add card", so going back finds it again. */
  addText: string;
  /** Which tiles are shown as one, by the id of the common tile. */
  groups: Record<string, string[]>;
}
export const useUi = create<Ui>(() => ({ view: { kind: 'all' }, dialog: null, text: '', filters: NO_FILTERS, pane: false, tile: null, pile: null, scope: 'all', toast: null, addText: '', deckTab: 'list', groups: {} }));
export const open = (dialog: Dialog) => useUi.setState({ dialog });
export const close = () => useUi.setState({ dialog: null });
export const show = (view: View) => useUi.setState({ view, tile: null, pile: null, scope: 'all', dialog: null });
let timer: ReturnType<typeof setTimeout>;
export function toast(text: string, undo?: 'undo' | 'redo' | boolean) {
  clearTimeout(timer);
  useUi.setState({ toast: { text, undo: undo === true ? 'undo' : undo || undefined, id: Date.now() } });
  timer = setTimeout(() => useUi.setState({ toast: null }), undo ? 6000 : 3500);
}
