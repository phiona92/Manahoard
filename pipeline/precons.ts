/**
 * Lists of the decks Wizards has sold, from github.com/taw/magic-preconstructed-decks-data, which MTGJSON uses as well.
 * Each names the page it was copied from. Nothing is taken on trust: a deck is only kept if Scryfall knows all its cards.
 */
import type { DatabaseSync } from 'node:sqlite';
import { COLORS, FLAG } from '../src/data/schema.ts';
import { readLang } from '../src/domain/import.ts';
import type { Precon } from '../src/domain/precons.ts';

export const PRECONS_URL = 'https://raw.githubusercontent.com/taw/magic-preconstructed-decks-data/master/decks_v2.json';

export interface RawCard { name: string; set_code: string; number: string; foil?: boolean; count: number }
export interface RawDeck { name: string; type: string; set_name: string; release_date: string; languages?: string[]; source?: string; cards: RawCard[]; sideboard: RawCard[]; commander: RawCard[] }
export interface Known { name: string; type: string; flags: number; colors: number; ci: number }

/** Decks on paper that are played as they come. Boosters, land packs, digital decks and the like stay out. */
const TYPES = new Set([
  'Commander Deck', 'Brawl Deck', 'Theme Deck', 'Intro Pack', 'Planeswalker Deck', 'Challenger Deck', 'Pioneer Challenger Deck', 'Event Deck', 'Modern Event Deck',
  'Duel Deck', 'Premium Deck', 'Guild Kit', 'Clash Pack', 'Planechase Deck', 'Archenemy Deck', 'Game Night Deck', 'Starter Kit', 'Arena Starter Kit', 'Spellslinger Starter Kit',
  'Starter Deck', 'Advanced Deck', 'Enhanced Deck', 'World Championship Deck', 'Pro Tour Deck', 'Dandan Deck',
]);

export function lookup(core: DatabaseSync): (set: string, cn: string) => Known | undefined {
  const st = core.prepare('SELECT o.name, o.type, p.flags, o.colors, o.ci FROM print p JOIN oracle o ON o.id = p.o WHERE p.set_ = ? AND p.cn = ?');
  return (set, cn) => st.get(set, cn) as Known | undefined;
}

export function precons(raw: RawDeck[], find: (set: string, cn: string) => Known | undefined): { decks: Precon[]; dropped: string[] } {
  const decks: Precon[] = [], dropped: string[] = [];
  for (const d of raw) {
    const size = [...d.commander, ...d.cards].reduce((n, c) => n + c.count, 0);
    if (!TYPES.has(d.type) || size < 40) continue;
    let whole = d.type !== 'Commander Deck' || (size === 100 && d.commander.length > 0);
    let main = 0, lead = 0;
    const lines = (cards: RawCard[], use?: (k: Known) => void) => cards.map((c) => {
      const set = c.set_code.toLowerCase();
      // Cards with two halves are "92a" there and "92" at Scryfall.
      const cn = find(set, c.number) ? c.number : c.number.replace(/a$/, ''), k = find(set, cn);
      if (!k) { whole = false; return ''; }
      use?.(k);
      const foil = c.foil ? k.flags & FLAG.foil ? ' *F*' : k.flags & FLAG.etched ? ' *E*' : '' : k.flags & FLAG.nonfoil ? '' : k.flags & FLAG.foil ? ' *F*' : ' *E*';
      return `${c.count} ${k.name} (${set.toUpperCase()}) ${cn}${foil}`;
    });
    const leads = lines(d.commander, (k) => { lead |= k.ci; });
    const deck = lines(d.cards, (k) => { if (!/\bLand\b/.test(k.type)) main |= k.colors; });
    const side = lines(d.sideboard);
    if (!whole) { dropped.push(`${d.name} (${d.set_name})`); continue; }
    const mask = leads.length ? lead : main;
    decks.push({
      name: d.name, type: d.type, set: d.set_name, released: d.release_date, colors: [...COLORS].filter((_, i) => mask & (1 << i)).join(''),
      leads: d.commander.map((c) => c.name), langs: (d.languages ?? []).map(readLang), source: /^https?:\/\//.test(d.source ?? '') ? d.source! : '',
      list: [...(leads.length ? ['Commander', ...leads, ''] : []), 'Deck', ...deck, ...(side.length ? ['', 'Sideboard', ...side] : [])].join('\n'),
    });
  }
  return { decks: decks.sort((a, b) => (a.released < b.released ? 1 : a.released > b.released ? -1 : a.name.localeCompare(b.name))), dropped };
}
