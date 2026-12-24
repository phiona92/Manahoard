/**
 * Advice for Commander decks, from the cards the user owns. Everything here is a rule of thumb on the
 * printed text: what a card does, what a commander cares about, how often it is played elsewhere.
 */
import { isBasic } from './decks.ts';

export interface Info { o: number; p: number; name: string; local: string | null; type: string; localType: string | null; text: string; kw: string; mana: string; mv: number; ci: number; legal: string; gc: boolean; leads: boolean; /** By how often it is played; 1 is the most popular. */ rank: number; /** Copies in folders that no deck waits for. */ free: number }
export const ROLES = ['land', 'ramp', 'draw', 'removal', 'wipe'] as const;
export type Role = (typeof ROLES)[number];
/** Common advice for a deck of a hundred. */
export const TARGET: Record<Role, number> = { land: 37, ramp: 10, draw: 10, removal: 9, wipe: 3 };

/** Reminder texts talk about other things than the card does. */
const plain = (s: string) => s.replace(/\([^)]*\)/g, '').toLowerCase();
export function rolesOf(c: Pick<Info, 'type' | 'text'>): Role[] {
  if (/\bLand\b/.test(c.type.split('//')[0]!)) return ['land'];
  const x = plain(c.text), out: Role[] = [];
  if (/\badds? (\{|one mana|two mana|three mana|an amount of|that much|x mana)|creates? [^.]*treasure token|search your library for [^.]*\b(land|plains|island|swamp|mountain|forest)\b[^.]*onto the battlefield|you may play an additional land/.test(x)) out.push('ramp');
  if (/\b(you )?draws? (a|an additional|two|three|four|five|seven|x|that many) cards?\b|exile the top [^.]*you may (play|cast)|\binvestigate\b|connives?\b/.test(x) && !/^each opponent draws/.test(x)) out.push('draw');
  if (/(destroy|exile) (all|each) |each creature gets? -|all creatures get -|damage to each (other )?creature|return all [^.]*(creatures|permanents)[^.]*to their owners?/.test(x)) out.push('wipe');
  if (/(destroy|exile) (up to \w+ )?(another )?target (?!card|player|opponent)(?![^.]*graveyard)|counter target|damage to (any target|target (attacking |blocking |tapped )?(creature|permanent|planeswalker))|target creature [^.]*gets? -\d|\bfights?\b|return (up to \w+ )?target [^.]*(creature|permanent|artifact|enchantment|planeswalker)[^.]*to (its|their) owner|put target [^.]*into its owner's library/.test(x)) out.push('removal');
  return out;
}

export interface Theme { id: string; /** For creature types. */ tribe?: string; /** The type in the user's language. */ label?: string }
/** What a commander asks for, and what answers it. */
const THEMES: [id: string, asks: RegExp, answers: (c: Info, text: string) => boolean][] = [
  ['spells', /instant (or|and) sorcery|noncreature spell|prowess|magecraft|storm\b/, (c, x) => /\b(Instant|Sorcery)\b/.test(c.type) || /instant (or|and) sorcery|noncreature spell|prowess|magecraft/.test(x)],
  ['counters', /\+1\/\+1 counter|proliferate/, (_, x) => /\+1\/\+1 counter|proliferate/.test(x)],
  ['tokens', /creates? [^.]*token|tokens? you control|populate/, (_, x) => /creates? (?![^.]*(treasure|clue|food|blood|map))[^.]*token|tokens? you control|populate/.test(x)],
  ['sacrifice', /sacrifice (a|another|two|x|one)|whenever [^.]*(dies|is put into a graveyard)/, (_, x) => /sacrifice (a|another|two|x|one) |whenever [^.]*dies/.test(x)],
  ['graveyard', /your graveyard|\bmill|flashback|escape|unearth/, (_, x) => /your graveyard|\bmills?\b|flashback|unearth/.test(x)],
  ['artifacts', /artifact/, (c, x) => /Artifact/.test(c.type) || /artifacts? (you control|enters|spell)/.test(x)],
  ['enchantments', /enchantment|\baura/, (c, x) => /Enchantment/.test(c.type) || /enchantments? (you control|enters|spell)|constellation/.test(x)],
  ['equipment', /equip|attached/, (c, x) => /Equipment/.test(c.type) || /equipment/.test(x)],
  ['landfall', /landfall|land(s)? (you control )?enters|additional land/, (_, x) => /landfall|whenever a land|additional land|search your library for [^.]*land/.test(x)],
  ['lifegain', /gains? life|lifelink/, (_, x) => /(you )?gains? \d+ life|gain life|lifelink/.test(x)],
  ['discard', /discard/, (_, x) => /discards? (a|two|that|your)|madness/.test(x)],
  ['flying', /(creatures?|dragons?|angels?|birds?) (you control )?with flying/, (c, x) => /Creature/.test(c.type) && /\bflying\b/.test(x)],
  ['attack', /whenever [^.]*attacks?|combat damage to a player|additional combat/, (_, x) => /whenever [^.]*attacks|combat damage to a player|additional combat|can't be blocked/.test(x)],
];
const subtypes = (type: string) => (type.split('—')[1] ?? '').split('//')[0]!.trim().split(/\s+/).filter(Boolean);
const many = (t: string) => (/(f|fe)$/.test(t) ? t.replace(/fe?$/, 'ves') : /(s|x|ch|sh)$/.test(t) ? `${t}es` : /[^aeiou]y$/.test(t) ? t.replace(/y$/, 'ies') : `${t}s`);

export function themesOf(leaders: Info[], pool: Info[]): Theme[] {
  const text = leaders.map((l) => l.text.replace(/\([^)]*\)/g, '').replaceAll(l.name, '').replaceAll(l.name.split(',')[0]!, '')).join('\n'), low = text.toLowerCase();
  const kinds = new Set([...leaders, ...pool].filter((c) => /Creature/.test(c.type)).flatMap((c) => subtypes(c.type)));
  const tribes = [...kinds].filter((k) => /^[A-Z]/.test(k) && new RegExp(`\\b(${k}|${many(k)})\\b`).test(text));
  // Type lines name the types in the same order in every language, so a card of the type also translates it.
  const translate = (tribe: string) => {
    for (const c of [...leaders, ...pool]) { const en = subtypes(c.type), own = (c.localType?.split('—')[1] ?? '').split('//')[0]!.split(',').map((x) => x.trim()), i = en.indexOf(tribe); if (i >= 0 && own.length === en.length && own[i]) return { label: own[i] }; }
    return {};
  };
  return [...tribes.map((tribe) => ({ id: 'tribe', tribe, ...translate(tribe) })), ...THEMES.filter(([, asks]) => asks.test(low)).map(([id]) => ({ id }))].slice(0, 5);
}
export function answers(c: Info, t: Theme): boolean {
  if (t.tribe) return subtypes(c.type).includes(t.tribe) || /\bchangeling\b/i.test(c.kw) || new RegExp(`\\b(${t.tribe}|${many(t.tribe)})\\b`).test(c.text.replace(/\([^)]*\)/g, ''));
  return !!THEMES.find(([id]) => id === t.id)?.[2](c, plain(c.text));
}

export const identity = (leaders: Pick<Info, 'ci'>[]) => leaders.reduce((n, l) => n | l.ci, 0);
export const fits = (c: Info, ci: number) => (c.ci & ~ci) === 0 && c.legal === 'l';
/** How many cards of each role a list has. */
export function count(list: { c: Pick<Info, 'type' | 'text'>; qty: number }[]): Record<Role, number> {
  const n = { land: 0, ramp: 0, draw: 0, removal: 0, wipe: 0 };
  for (const { c, qty } of list) for (const r of rolesOf(c)) n[r] += qty;
  return n;
}

export interface Tip { c: Info; roles: Role[]; themes: Theme[]; score: number }
/** Free cards of the collection that suit the deck, best first. */
export function suggest(list: { c: Info; qty: number }[], leaders: Info[], pool: Info[]): Tip[] {
  const ci = identity(leaders), themes = themesOf(leaders, pool), have = count(list), taken = new Set([...list.map((x) => x.c.name), ...leaders.map((l) => l.name)]);
  return pool.filter((c) => c.free > 0 && !taken.has(c.name) && !isBasic(c.name) && fits(c, ci)).map((c): Tip => {
    const roles = rolesOf(c), mine = themes.filter((t) => answers(c, t));
    // From 3 for the most played cards down to 0 for the least.
    const popular = Math.max(0, 3 * (1 - Math.log10(Math.min(c.rank, 40_000)) / Math.log10(40_000)));
    const lacking = Math.max(0, ...roles.map((r) => Math.max(0, TARGET[r] - have[r]) / TARGET[r])) * 2.5;
    return { c, roles, themes: mine, score: 2 * Math.min(2, mine.length) + (mine.some((t) => t.tribe) ? 0.8 : 0) + popular + lacking - Math.max(0, c.mv - 5) * 0.5 };
  }).sort((a, b) => b.score - a.score || a.c.rank - b.c.rank);
}

/** Fewer, and most plans for the table fall apart. */
const CREATURES = 25;
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
/** Fills a deck up to a hundred: lands, then each role up to its usual number, then what suits the commander best. */
export function complete(list: { c: Info; qty: number }[], leaders: Info[], pool: Info[], size = 100): { name: string; qty: number }[] {
  const tips = suggest(list, leaders, pool), have = count(list), out = new Map<string, number>(), chosen: Info[] = [];
  let room = size - leaders.length - list.reduce((n, x) => n + x.qty, 0);
  const take = (c: Info) => { out.set(c.name, 1); chosen.push(c); room--; for (const r of rolesOf(c)) have[r]++; };
  const lands = Math.min(room, Math.max(0, TARGET.land - have.land)), special = tips.filter((t) => t.roles.includes('land') && t.c.rank < 12_000).slice(0, Math.round(lands * 0.45));
  room -= lands;
  const spells = tips.filter((t) => !t.roles.includes('land'));
  for (const r of ['ramp', 'draw', 'removal', 'wipe'] as const) for (const t of spells) { if (have[r] >= TARGET[r] || room <= 0) break; if (t.roles.includes(r) && !out.has(t.c.name)) take(t.c); }
  // More mana and removal than usual makes a dull deck, so what a role has enough of waits; so do other cards while creatures are few.
  const creature = (c: Info) => /\bCreature\b/.test(c.type);
  let bodies = [...list.filter((x) => creature(x.c)).map((x) => x.qty), ...chosen.filter(creature).map(() => 1)].reduce((a, b) => a + b, 0);
  const plenty = (t: Tip) => t.roles.some((r) => have[r] >= TARGET[r] * 1.3);
  for (const ok of [(t: Tip) => !plenty(t) && creature(t.c) && bodies < CREATURES, (t: Tip) => !plenty(t), (t: Tip) => t.roles.every((r) => have[r] < TARGET[r] * 1.8), () => true]) for (const t of spells) { if (room <= 0) break; if (!out.has(t.c.name) && ok(t)) { take(t.c); if (creature(t.c)) bodies++; } }
  for (const t of special) out.set(t.c.name, 1);
  // Basic lands follow the mana symbols of the deck.
  const ci = identity(leaders), basics = lands - special.length;
  const pips = [...'WUBRG'].map((l, i) => (ci & (1 << i) ? 1 + [...list.map((x) => x.c), ...leaders, ...chosen].reduce((n, c) => n + (c.mana.match(new RegExp(l, 'g'))?.length ?? 0), 0) : 0)), all = pips.reduce((a, b) => a + b, 0);
  if (basics > 0 && !all) out.set('Wastes', basics);
  else if (basics > 0) {
    const share = pips.map((p) => Math.floor((basics * p) / all));
    let rest = basics - share.reduce((a, b) => a + b, 0);
    for (const i of pips.map((_, i) => i).filter((i) => pips[i]).sort((a, b) => pips[b]! - pips[a]!)) if (rest-- > 0) share[i]!++;
    share.forEach((n, i) => { if (n) out.set(BASICS[i]!, n); });
  }
  return [...out].map(([name, qty]) => ({ name, qty }));
}

export interface Idea { c: Info; /** Free cards within its colours, and those that also suit its themes. */ cards: number; themed: number; themes: Theme[]; score: number }
/** Commanders lying around, by how well the rest of the collection supports them. */
export function ideas(pool: Info[], busy: Set<string>): Idea[] {
  return pool.filter((c) => c.leads && c.free > 0 && c.legal === 'l' && !busy.has(c.name)).map((c): Idea => {
    const themes = themesOf([c], pool), rest = pool.filter((x) => x !== c && x.free > 0 && !isBasic(x.name) && fits(x, c.ci) && !/\bLand\b/.test(x.type));
    const each = themes.map((t) => ({ t, n: rest.filter((x) => answers(x, t)).length })).sort((a, b) => b.n - a.n);
    // Two themes make a plan. Beyond some 35 cards there is no room for more, and a creature type binds a deck more closely than "artifacts".
    const plan = each.map(({ t, n }) => Math.min(n, 35) * (t.tribe ? 1.5 : 1)).sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0);
    const known = 12 * Math.max(0, 1 - Math.log10(Math.min(c.rank, 40_000)) / Math.log10(40_000));
    return { c, cards: rest.length, themed: rest.filter((x) => themes.some((t) => answers(x, t))).length, themes, score: plan + known + Math.min(rest.length, 300) / 30 };
  }).sort((a, b) => b.score - a.score || b.cards - a.cards);
}
