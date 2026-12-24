import { create } from 'zustand';

export type Theme = 'system' | 'light' | 'dark' | 'oled';
export type Lang = 'system' | 'de' | 'en';
export interface Prefs { theme: Theme; lang: Lang; /** Language of card names and pictures. */ cards: 'de' | 'en' }

// theme.js reads this key before the first paint.
const KEY = 'manahoard.prefs';
const browserLang = () => (navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en');

function read(): Prefs {
  const fallback: Prefs = { theme: 'system', lang: 'system', cards: browserLang() };
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return fallback; }
}
export const usePrefs = create<Prefs>(read);
usePrefs.subscribe((p) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage blocked */ } });

export const locale = (): 'de' | 'en' => { const { lang } = usePrefs.getState(); return lang === 'system' ? browserLang() : lang; };
