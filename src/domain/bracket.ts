/**
 * The lowest bracket a deck can be in, after the rules of December 14, 2026:
 * magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026
 * Brackets are about what somebody expects of a game, which no list tells. So this names a minimum and its reasons, never "the" bracket.
 */
import type { Facts } from './decks.ts';
import { isPair } from './combos.ts';
import type { Combo } from './combos.ts';

/** Game Changers of the category "Permanent Fast Mana". The catalogue only knows Game Changers as a whole. */
const FAST = new Set(['Ancient Tomb', 'Chrome Mox', "Gaea's Cradle", 'Gemstone Caverns', 'Grim Monolith', "Lion's Eye Diamond", 'Mana Vault', "Mishra's Workshop", 'Mox Amber', 'Mox Diamond', 'Mox Opal', "Serra's Sanctum"]);

const plain = (s: string) => s.replace(/\([^)]*\)/g, '').toLowerCase().replace(/’/g, "'");
/** Within one sentence, so that one about creatures does not borrow the lands of the next. A miss is better here than a false alarm, which would put a deck into the highest bracket. */
const DENIAL = [
  /\b(destroys?|exiles?|return) (all|each) ((nonbasic|other|tapped|untapped) )?(lands?|permanents)\b(?! cards?| (you|target|they|that|with|named|attached|except|other than|of the))/, /\b(destroys?|exiles?|return) all [^.]*,? and (all )?(other )?lands\b(?! cards?| you)/, /destroy all permanents (other than|except) (this|~|\w+\b(?! and))[^.]*$/m,
  /each player sacrifices (all|x|two|three|four|five|six|that many|half)[^.]*\blands\b/, /each player (chooses|returns) (?!six|a number)[^.]*\blands?\b[^]*(sacrifices? the rest|sacrifices all|to its owner's hand)/,
  /\b(all|nonbasic|^)\b ?(lands|permanents) don't untap during their controllers?'/m, /^(players skip their untap steps|lands don't untap)/m, /players? can't untap more than (one|two) (land|permanent)/, /\b(nonbasic|all) lands are (mountains|islands|swamps|forests|plains)\b(?![^.]*in addition)/,
];
/** Destroys, returns, locks or changes most lands of everybody. */
export const deniesLands = (text: string) => {
  // Lands that are replaced deny nothing, and what a planeswalker does once in a blue moon is no plan.
  if (/search their library for [^.]*basic land/i.test(text)) return false;
  const x = plain(text).replace(/^[−-](\d{2}|[7-9]):.*$/gm, '');
  return DENIAL.some((r) => { const m = r.exec(x); return !!m && !/except (for )?[^.]*\blands\b/.test(x.slice(m.index).split('.')[0]!); });
};
/** The same in words that no pattern above covers. */
const ALSO = new Set(['Contamination', 'Death Cloud', 'Infernal Darkness', 'Mana Breach', 'Naked Singularity', 'Ritual of Subdual', "Thieves' Auction", 'Worldslayer']);
export const givesTurns = (text: string) => /(?<!\b(that player|opponent|their owner) )\btakes? (an|two|that many|x) extra turns?/.test(plain(text));

export type Hint = { kind: 'changers' | 'fast' | 'combo' | 'turns' | 'denial'; bracket: 3 | 4 | 5; names: string[] };
export function bracketOf(deck: Pick<Facts, 'name' | 'gc' | 'denies' | 'turns'>[], combos: Combo[]): { least: 1 | 3 | 4 | 5; hints: Hint[] } {
  const names = (f: (x: (typeof deck)[0]) => boolean) => deck.filter(f).map((x) => x.name), hints: Hint[] = [];
  const add = (kind: Hint['kind'], bracket: Hint['bracket'] | 0, list: string[]) => { if (bracket && list.length) hints.push({ kind, bracket, names: list }); };
  const changers = names((x) => x.gc), fast = names((x) => x.gc && FAST.has(x.name)), turns = names((x) => x.turns), pairs = combos.filter(isPair);
  add('denial', 5, names((x) => x.denies || ALSO.has(x.name)));
  add('changers', changers.length > 6 ? 5 : changers.length > 3 ? 4 : 3, changers);
  add('fast', fast.length > 3 ? 5 : 4, fast);
  add('combo', 4, pairs.map((c) => c.cards.join(' + ')));
  // Wizards' own rule of thumb for "do you intend to take more than one additional turn?".
  add('turns', turns.length > 1 ? 4 : 0, turns);
  hints.sort((a, b) => b.bracket - a.bracket);
  return { least: hints[0]?.bracket ?? 1, hints };
}
