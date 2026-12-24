import { create } from 'zustand';

export type Theme = 'system' | 'light' | 'dark' | 'oled';
export type Lang = 'system' | 'de' | 'en';
export interface Prefs { theme: Theme; lang: Lang; /** Language of card names and pictures. */ cards: 'de' | 'en'; prices: boolean; /** One tile per card instead of one per printing. */ byName: boolean; /** Where new cards went last. */ target: string }

// theme.js reads this key before the first paint.
const KEY = 'manahoard.prefs';
const browserLang = () => (navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en');

function read(): Prefs {
  const fallback: Prefs = { theme: 'system', lang: 'system', cards: browserLang(), prices: true, byName: false, target: 'unsorted' };
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return fallback; }
}
export const usePrefs = create<Prefs>(read);
usePrefs.subscribe((p) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage blocked */ } });

export const locale = (): 'de' | 'en' => { const { lang } = usePrefs.getState(); return lang === 'system' ? browserLang() : lang; };

/* ---------- what is on screen ---------- */

export type View = { kind: 'all' } | { kind: 'place'; id: string } | { kind: 'catalog' };
export type Dialog =
  | { type: 'settings' } | { type: 'import'; file?: File } | { type: 'places' }
  | { type: 'location'; id?: string; kind?: 'box' | 'deck' } | { type: 'move'; to: 'folder' | 'deck' | 'lent' } | { type: 'edit' }
  | { type: 'card'; o: number; p: number }
  | null;
export type Scope = 'all' | number;
interface Ui {
  view: View; dialog: Dialog; text: string;
  /** The chosen tile and, within it, the pile the buttons act on. */
  tile: string | null; pile: string | null; scope: Scope;
  toast: { text: string; undo?: boolean; id: number } | null;
  /** Which tiles are shown as one, by the id of the common tile. */
  groups: Record<string, string[]>;
}
export const useUi = create<Ui>(() => ({ view: { kind: 'all' }, dialog: null, text: '', tile: null, pile: null, scope: 'all', toast: null, groups: {} }));
export const open = (dialog: Dialog) => useUi.setState({ dialog });
export const close = () => useUi.setState({ dialog: null });
export const show = (view: View) => useUi.setState({ view, tile: null, pile: null, scope: 'all', dialog: null });
let timer: ReturnType<typeof setTimeout>;
export function toast(text: string, undo = false) {
  clearTimeout(timer);
  useUi.setState({ toast: { text, undo, id: Date.now() } });
  timer = setTimeout(() => useUi.setState({ toast: null }), undo ? 6000 : 3500);
}
