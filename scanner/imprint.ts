import type { OldImprint } from './copyright.ts';
import type { Imprint } from './line.ts';

const LETTER = ['C', 'U', 'R', 'M', 'S', 'S'];

/** Decks of world championships and event cards repeat the line of the card they reprint. */
const REPEATS = /^(wc\d\d|psal|olep|ptc|phuk|pal\d\d|plst|plist)$/;
/** What a printing from Exodus to Conspiracy says in its copyright line, or null if it is of another time. `of` is the size of its set. */
export function oldImprint(p: { set: string; cn: string; released: string }, of: number): OldImprint | null {
  const num = /^\d+/.exec(p.cn)?.[0];
  return num && num.length < 4 && p.released > '1998-06' && p.released < '2014-07' && !REPEATS.test(p.set) ? { key: `${p.set}/${p.cn}`, num, of, released: p.released } : null;
}

/** What a printing says at the bottom left, or null if it cannot be told from the catalogue. */
export function imprint(p: { set: string; cn: string; released?: string; rarity: number; basic: boolean }): Imprint | null {
  let { set, cn } = p;
  // The List repeats the imprint of the card it reprints.
  const list = /^([A-Z0-9]{3,5})-(.+)$/.exec(cn);
  if (list && (set === 'plst' || set === 'plist')) { set = list[1]!.toLowerCase(); cn = list[2]!; }
  // Promos of a set carry its code.
  else if (/^p[a-z0-9]{3}$/.test(set)) set = set.slice(1);
  const num = /\d+/.exec(cn)?.[0];
  if (!num || num.length > 4) return null;
  // The change came early in 2023. Around that time either is possible, and so it is for reprints that repeat an old line.
  const now = list || !p.released || set === 'sld' ? undefined : p.released < '2022-10' ? false : p.released > '2023-05' ? true : undefined;
  return { key: `${p.set}/${p.cn}`, set: set.toUpperCase(), num, rarity: p.basic ? 'L' : LETTER[p.rarity] ?? 'C', ...(now === undefined ? {} : { now }) };
}
