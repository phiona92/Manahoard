import { readNumber } from './number.ts';

/**
 * What the filter pane is set to. It is kept apart from the typed text and only turned into the search
 * language on the way to the catalogue, so nobody has to see or know that language.
 */
export interface Filters {
  colors: string[]; /** How the chosen colours count. */ colorMode: 'any' | 'exact' | 'identity';
  types: string[]; text: string; set: string; rarity: string[]; format: string;
  mvMin: string; mvMax: string; eurMin: string; eurMax: string; yearMin: string; yearMax: string; powMin: string; powMax: string; touMin: string; touMax: string;
  gameChanger: boolean; commander: boolean; /** Plain versions, special ones, or one kind of them. */ version: string;
  /** Only for the own collection. */
  finish: string; lang: string; cond: string; place: '' | 'free' | 'decks'; copies: string;
}
export const NO_FILTERS: Filters = {
  colors: [], colorMode: 'any', types: [], text: '', set: '', rarity: [], format: '', mvMin: '', mvMax: '', eurMin: '', eurMax: '', yearMin: '', yearMax: '', powMin: '', powMax: '', touMin: '', touMax: '',
  gameChanger: false, commander: false, version: '', finish: '', lang: '', cond: '', place: '', copies: '',
};
const OWN = ['finish', 'lang', 'cond', 'place', 'copies'] as const;

/** How many settings differ from "everything", for the number on the button. */
export function active(f: Filters, own: boolean): number {
  const range = (a: string, b: string) => (number(a) !== null || number(b) !== null ? 1 : 0);
  return (f.colors.length ? 1 : 0) + (f.types.length ? 1 : 0) + (f.text.trim() ? 1 : 0) + (f.set ? 1 : 0) + (f.rarity.length ? 1 : 0) + (f.format ? 1 : 0)
    + range(f.mvMin, f.mvMax) + range(f.eurMin, f.eurMax) + range(f.yearMin, f.yearMax) + range(f.powMin, f.powMax) + range(f.touMin, f.touMax) + (f.gameChanger ? 1 : 0) + (f.commander ? 1 : 0) + (f.version ? 1 : 0) + (own ? OWN.filter((k) => (k === 'copies' ? number(f[k]) !== null : f[k])).length : 0);
}

const number = readNumber;

/** Several values of one kind mean "one of these". */
export function toQuery(f: Filters, own: boolean): string {
  const out: string[] = [];
  const several = (key: string, v: string[]) => { if (v.length) out.push(`${key}:${v.length > 1 ? `"${v.join(',')}"` : v[0]}`); };
  const colors = f.colors.filter((c) => c !== 'c').join('');
  if (f.colors.includes('c')) out.push(f.colorMode === 'identity' ? 'id=c' : 'c:c');
  else if (colors) out.push(f.colorMode === 'exact' ? `c=${colors}` : f.colorMode === 'identity' ? `id:${colors}` : `c:${colors}`);
  several('t', f.types);
  if (f.text.trim()) out.push(`o:"${f.text.trim().replaceAll('"', '')}"`);
  if (f.set) out.push(`set:${f.set}`);
  several('r', f.rarity);
  if (f.version) out.push(`is:${f.version}`);
  if (f.format) out.push(`f:${f.format}`);
  for (const [key, a, b] of [['mv', f.mvMin, f.mvMax], ['eur', f.eurMin, f.eurMax], ['year', f.yearMin, f.yearMax], ['pow', f.powMin, f.powMax], ['tou', f.touMin, f.touMax]] as const) {
    const lo = number(a), hi = number(b);
    if (lo !== null) out.push(`${key}>=${lo}`);
    if (hi !== null) out.push(`${key}<=${hi}`);
  }
  if (f.gameChanger) out.push('is:gamechanger');
  if (f.commander) out.push('is:commander');
  if (own) {
    if (f.finish) out.push(`is:${f.finish}`);
    if (f.lang) out.push(`lang:${f.lang}`);
    if (f.cond) out.push(`cond:${f.cond}`);
    if (f.place) out.push(f.place === 'free' ? 'free:yes' : 'in:*');
    if (number(f.copies) !== null) out.push(`qty>=${number(f.copies)}`);
  }
  return out.join(' ');
}
