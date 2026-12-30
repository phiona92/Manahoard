/**
 * Advice for Commander decks, from the cards the user owns. Everything here is a rule of thumb on the
 * printed text: what a card does, what a commander cares about, how often it is played elsewhere.
 */
import type { Guard } from './bracket.ts';
import { breaksRule, isBasic } from './decks.ts';

export interface Info { o: number; p: number; name: string; local: string | null; type: string; localType: string | null; text: string; kw: string; mana: string; mv: number; ci: number; legal: string; gc: boolean; leads: boolean; /** By how often it is played; 1 is the most popular. */ rank: number; /** Copies in folders that no deck waits for. */ free: number }
export const ROLES = ['land', 'ramp', 'draw', 'removal', 'wipe'] as const;
export type Role = (typeof ROLES)[number];
/** Common advice for a deck of a hundred. */
export const TARGET: Record<Role, number> = { land: 37, ramp: 10, draw: 10, removal: 9, wipe: 3 };

/** Reminder texts talk about other things than the card does, and so do effects that give something to its victim. */
const plain = (s: string) => s.replace(/\([^)]*\)/g, '').toLowerCase().replace(/’/g, "'");
const VICTIM = /\b(its|their|that (creature|permanent|spell|land|artifact)'s) (controller|owner) (may )?(draws?|creates?|search(es)?)\b[^.]*/g;
/** "Whenever an opponent draws a card, ..." reacts to drawing and draws nothing itself. */
const REACTS = /\b(whenever|when|if)\b[^,.]*\bdraws?\b[^,.]*,/g;
const N = '(a|an additional|one|two|three|four|five|six|seven|x|that many|cards equal|additional)';
const RAMP = [
  /\badds? (\{|one mana|two mana|three mana|an amount of|that much|x mana|an additional)/, /creates? [^.]*treasure token/, /search your library for [^.]*\b(land|plains|island|swamp|mountain|forest)\b[^.]*onto the battlefield/,
  /play (an|two|three) additional lands?/, /put (a|any number of|up to \w+) (basic )?land cards? from your hand onto the battlefield/, /untap (target|all|each) (forest|lands?|permanents? you control)/, /(?<!this )\b(spells|cards|abilities)\b[^.]*\bcosts? (up to )?\{\w\} less/,
];
const DRAW = [
  new RegExp(`\\bdraws? ${N}\\b`), /exile the top [^.]*\.?[^.]*you may (play|cast)/,  /\binvestigate\b|\bconnives?\b/, /\b(play|cast) [^.]*from the top of your library/,
  // Digging: some of the top cards go to the hand.
  /top [^.]*\bcards? of your library[^]*?\bput (that card|those cards|one|two|three|up to \w+|any number|one pile|x) ?[^.]*into your hand/, /separates? [^.]*piles[^]*into your hand/,
];
const WIPE = [
  /(destroy|exile) (all|each) (?!(other )?cards?\b)(?![^.]*graveyard)/, /\b(each creature gets?|(all|other)?[^.]*creatures [^.]*get) -(\d|x)/, /damage to each (other )?creature/, /return (all|each) [^.]*(creatures?|permanents?)[^.]*to (their owners?|its owner)/,
  /each player sacrifices all|sacrifices (ten|thirteen|\w+teen) creatures|sacrifices all (other )?(creatures|permanents)|(creatures?|permanents?) [^.]*sacrifices the rest/,
  /put (all|each) (?!cards)[^.]*creatures?\b[^.]* on the (top|bottom) of/, /-1\/-1 counters? on each (other )?creature/,
];
const REMOVAL = [
  // Not one's own things, which only leave to come back, and not cards in graveyards.
  /(destroy|exile) (up to \w+ )?(another )?target (?!card|player|opponent)(?![^.]*(graveyard|\byou (control|own)\b))/, /counter target/, /damage to (any target|target (attacking |blocking |tapped )?(creature|permanent|planeswalker))/, /target creature [^.]*gets? -(\d|x)/, /\bfights?\b/,
  /return (up to \w+ )?target (?![^.]*\byou control\b)[^.]*(creature|permanent|artifact|enchantment|planeswalker)[^.]*to (its|their) owner/, /put target [^.]*into its owner's library/, /owner of target [^.]*shuffles/,
  /(opponent|player) sacrifices (a|one|two|their)\b[^.]*(creature|permanent|planeswalker)/, /enchanted (creature|permanent) [^.]*(loses all|can't attack)/,
];
export function rolesOf(c: Pick<Info, 'type' | 'text'>): Role[] {
  const [front = '', back = ''] = c.type.split('//');
  if (/\bLand\b/.test(front)) return ['land'];
  // A land printed on the back is a land and no extra mana, unless the front has to turn into it.
  const text = /\bLand\b/.test(back) && !/transform/i.test(c.text) ? c.text.split('\n//\n')[0]! : c.text;
  const x = plain(text).replace(VICTIM, ''), drawing = x.replace(REACTS, ''), out: Role[] = [], says = (list: RegExp[], s = x) => list.some((r) => r.test(s));
  if (says(RAMP)) out.push('ramp');
  if (says(DRAW, drawing)) out.push('draw');
  const kills = says(REMOVAL);
  // Overload turns one target into all of them.
  if (says(WIPE) || (kills && /^overload/m.test(x))) out.push('wipe');
  if (kills) out.push('removal');
  return out;
}

/** Mana value of the front. The catalogue adds up both halves of split cards, but nobody has to pay both. */
export function costOf(c: Pick<Info, 'mana' | 'mv'>): number {
  if (!c.mana.includes(' // ')) return c.mv;
  return (c.mana.split(' // ')[0]!.match(/\{[^}]+\}/g) ?? []).reduce((n, x) => { const v = x.slice(1, -1); return n + (/^\d+$/.test(v) ? Number(v) : v === 'X' ? 0 : v.startsWith('2/') ? 2 : 1); }, 0);
}

const BASIC_TYPES = ['plains', 'island', 'swamp', 'mountain', 'forest'];
/** Which of these colours a card gives mana of, itself or by what it fetches. One bit per colour. */
export function colorsFrom(c: Pick<Info, 'type' | 'text'>, ci: number): number {
  const x = plain(c.text), land = /\bLand\b/.test(c.type.split('//')[0]!);
  // Lands with strings attached are played for the cards that they suit.
  if (/adds? (one|two|three|x) mana (of|in) any (one |combination of )?(color|type)|mana of the chosen color|search your library for [^.]*basic land/.test(x) && (land || !/spend this mana only/.test(x))) return ci;
  const made = (x.match(/\badds?\b[^.]*/g) ?? []).join(' '), got = `${/search your library for ([^.]*)/.exec(x)?.[1] ?? ''} ${/each land is an? (\w+) in addition/.exec(x)?.[1] ?? ''} ${c.type.toLowerCase()}`;
  return [0, 1, 2, 3, 4].reduce((m, i) => (ci & (1 << i) && (new RegExp(`\\{[^}]*${'wubrg'[i]}[^}]*\\}`).test(made) || got.includes(BASIC_TYPES[i]!)) ? m | (1 << i) : m), 0);
}
const bits = (m: number) => [1, 2, 4, 8, 16].filter((b) => m & b).length;
export const gives = (c: Pick<Info, 'type' | 'text'>, ci: number) => bits(colorsFrom(c, ci));
/** Lands and rocks that are allowed in these colours but do little there: fetching what the deck does not play, or "any colour" where there is just one. */
export function idle(c: Pick<Info, 'type' | 'text'>, ci: number): boolean {
  const colors = [1, 2, 4, 8, 16].filter((b) => ci & b).length, x = plain(c.text), land = /\bLand\b/.test(c.type.split('//')[0]!);
  if (/in your commander's color identity/.test(x) && /add one mana of any color/.test(x)) return colors < (land ? 2 : 1);
  const cheaper = /\b(white|blue|black|red|green) spells you cast cost/.exec(x)?.[1];
  if (cheaper) return !(ci & (1 << ['white', 'blue', 'black', 'red', 'green'].indexOf(cheaper)));
  if (!land) return false;
  if (/any color that a land an opponent controls/.test(x)) return colors < 2;
  const fetch = /search your library for ([^.]*)/.exec(x)?.[1], kinds = fetch && !/\bbasic\b/.test(fetch) ? BASIC_TYPES.filter((t) => fetch.includes(t)) : [];
  return kinds.length > 0 && !kinds.some((t) => ci & (1 << BASIC_TYPES.indexOf(t)));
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
  ['food', /\bfoods?\b/, (_, x) => /\bfoods?\b/.test(x)],
  ['landfall', /landfall|land(s)? (you control )?enters|additional land/, (_, x) => /landfall|whenever a land|additional land|search your library for [^.]*land/.test(x)],
  ['lifegain', /gains? life|lifelink/, (_, x) => /(you )?gains? \d+ life|gain life|lifelink/.test(x)],
  ['discard', /discard/, (_, x) => /discards? (a|two|that|your)|madness/.test(x)],
  ['flying', /(creatures?|dragons?|angels?|birds?) (you control )?with flying/, (c, x) => /Creature/.test(c.type) && /\bflying\b/.test(x)],
  ['attack', /whenever [^.]*attacks?|combat damage to a player|additional combat/, (_, x) => /whenever [^.]*attacks|combat damage to a player|additional combat|can't be blocked/.test(x)],
];
const subtypes = (type: string) => (type.split('—')[1] ?? '').split('//')[0]!.trim().split(/\s+/).filter(Boolean);
const many = (t: string) => (/(f|fe)$/.test(t) ? t.replace(/fe?$/, 'ves') : /(s|x|ch|sh)$/.test(t) ? `${t}es` : /[^aeiou]y$/.test(t) ? t.replace(/y$/, 'ies') : `${t}s`);

/** Creature types. Some creatures are Equipment or Auras as well, which are themes of their own. */
const kindsIn = (cards: Info[]) => new Set(cards.filter((c) => /Creature/.test(c.type)).flatMap((c) => subtypes(c.type)).filter((k) => /^[A-Z]/.test(k) && k !== 'Equipment' && k !== 'Aura'));
/** One pattern per creature type; building them anew for every card took most of the time. */
const patterns = new Map<string, RegExp>();
const named = (tribe: string) => { let r = patterns.get(tribe); if (!r) patterns.set(tribe, r = new RegExp(`(?<![Nn]on-)\\b(${tribe}|${many(tribe)})\\b`)); return r; };

export function themesOf(leaders: Info[], pool: Info[], known = kindsIn(pool)): Theme[] {
  const text = leaders.map((l) => l.text.replace(/\([^)]*\)/g, '').replaceAll(l.name, '').replaceAll(l.name.split(',')[0]!, '')).join('\n'), low = text.toLowerCase();
  const tribes = [...new Set([...kindsIn(leaders), ...known])].filter((k) => named(k).test(text));
  // Type lines name the types in the same order in every language, so a card of the type also translates it.
  const translate = (tribe: string) => {
    for (const c of [...leaders, ...pool]) { const en = subtypes(c.type), own = (c.localType?.split('—')[1] ?? '').split('//')[0]!.split(',').map((x) => x.trim()), i = en.indexOf(tribe); if (i >= 0 && own.length === en.length && own[i]) return { label: own[i] }; }
    return {};
  };
  return [...tribes.map((tribe) => ({ id: 'tribe', tribe, ...translate(tribe) })), ...THEMES.filter(([, asks]) => asks.test(low)).map(([id]) => ({ id }))].slice(0, 5);
}
export function answers(c: Info, t: Theme): boolean {
  if (t.tribe) return subtypes(c.type).includes(t.tribe) || /\bchangeling\b/i.test(c.kw) || named(t.tribe).test(c.text.replace(/\([^)]*\)/g, ''));
  return !!THEMES.find(([id]) => id === t.id)?.[2](c, plain(c.text));
}

export const identity = (leaders: Pick<Info, 'ci'>[]) => leaders.reduce((n, l) => n | l.ci, 0);
export const fits = (c: Info, ci: number) => (c.ci & ~ci) === 0 && c.legal === 'l';
/** How many cards of each role a list has. */
export function count(list: { c: Pick<Info, 'type' | 'text'>; qty: number; /** Chosen by hand. */ as?: Role }[]): Record<Role, number> {
  const n = { land: 0, ramp: 0, draw: 0, removal: 0, wipe: 0 };
  for (const { c, qty, as } of list) for (const r of as ? [...rolesOf(c).filter((x) => x === 'land'), as] : rolesOf(c)) n[r] += qty;
  return n;
}

export interface Tip { c: Info; roles: Role[]; themes: Theme[]; score: number }
/** Free cards of the collection that suit the deck, best first. */
export function suggest(list: { c: Info; qty: number }[], leaders: Info[], pool: Info[]): Tip[] {
  const ci = identity(leaders), who = leaders.map((l) => l.name), colors = [1, 2, 4, 8, 16].filter((b) => ci & b).length, themes = themesOf(leaders, pool), have = count(list), taken = new Set([...list.map((x) => x.c.name), ...leaders.map((l) => l.name)]);
  return pool.filter((c) => c.free > 0 && !taken.has(c.name) && !isBasic(c.name) && c.legal === 'l' && (fits(c, ci) || breaksRule(who, { type: c.type, mv: c.mv, changeling: /\bchangeling\b/i.test(c.kw) })) && !idle(c, ci)).map((c): Tip => {
    const roles = rolesOf(c), mine = themes.filter((t) => answers(c, t));
    // From 3 for the most played cards down to 0 for the least.
    const popular = Math.max(0, 3 * (1 - Math.log10(Math.min(c.rank, 40_000)) / Math.log10(40_000)));
    const lacking = Math.max(0, ...roles.map((r) => Math.max(0, TARGET[r] - have[r]) / TARGET[r])) * 2.5;
    return { c, roles, themes: mine, score: (roles[0] === 'land' && colors > 1 ? 1.5 * Math.min(3, gives(c, ci)) - 1.5 : 0) + 2 * Math.min(2, mine.length) + (mine.some((t) => t.tribe) ? 0.8 : 0) + popular + lacking - Math.max(0, costOf(c) - 5) * 0.5 };
  }).sort((a, b) => b.score - a.score || a.c.rank - b.c.rank);
}

/** Fewer, and most plans for the table fall apart. */
const CREATURES = 25;
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
/** Fills a deck up to a hundred: lands, then each role up to its usual number, then what suits the commander best. */
export function complete(list: { c: Info; qty: number }[], leaders: Info[], pool: Info[], o: { /** Places left. Counted by who asks, because the list may hold cards that this catalogue does not know. */ room?: number; /** Keeps the deck within its bracket. */ guard?: Guard } = {}): { name: string; qty: number }[] {
  const tips = suggest(list, leaders, pool).filter((t) => !o.guard || o.guard.ok(t.c)), have = count(list), out = new Map<string, number>(), chosen: Info[] = [];
  let room = o.room ?? 100 - leaders.length - list.reduce((n, x) => n + x.qty, 0);
  /** Asked again each time: two cards may be fine alone, but not together. */
  const may = (c: Info) => !o.guard || o.guard.ok(c);
  const take = (c: Info) => { o.guard?.add(c); out.set(c.name, 1); chosen.push(c); room--; for (const r of rolesOf(c)) have[r]++; };
  const lands = Math.min(room, Math.max(0, TARGET.land - have.land)), colors = [1, 2, 4, 8, 16].filter((b) => identity(leaders) & b).length;
  // The more colours, the fewer lands without any of them.
  let blank = colors > 1 ? Math.max(1, 5 - colors) : Infinity;
  const special: Tip[] = [];
  for (const t of tips) if (special.length < Math.round(lands * 0.45) && t.roles.includes('land') && t.c.rank < 12_000 && may(t.c) && (gives(t.c, identity(leaders)) > 0 || blank-- > 0)) { special.push(t); o.guard?.add(t.c); }
  room -= lands;
  const spells = tips.filter((t) => !t.roles.includes('land'));
  for (const r of ['ramp', 'draw', 'removal', 'wipe'] as const) for (const t of spells) { if (have[r] >= TARGET[r] || room <= 0) break; if (t.roles.includes(r) && !out.has(t.c.name) && may(t.c)) take(t.c); }
  // More mana and removal than usual makes a dull deck, so what a role has enough of waits; so do other cards while creatures are few.
  const creature = (c: Info) => /\bCreature\b/.test(c.type);
  let bodies = [...list.filter((x) => creature(x.c)).map((x) => x.qty), ...chosen.filter(creature).map(() => 1)].reduce((a, b) => a + b, 0);
  const plenty = (t: Tip) => t.roles.some((r) => have[r] >= TARGET[r] * 1.3);
  for (const ok of [(t: Tip) => !plenty(t) && creature(t.c) && bodies < CREATURES, (t: Tip) => !plenty(t), (t: Tip) => t.roles.every((r) => have[r] < TARGET[r] * 1.8), () => true]) for (const t of spells) { if (room <= 0) break; if (!out.has(t.c.name) && ok(t) && may(t.c)) { take(t.c); if (creature(t.c)) bodies++; } }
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

/** Why a card may go: too much of its role (or too many lands), no part of the plan, costs a lot, hardly played, or does nothing in these colours. */
export type Reason = { why: 'much'; role: Role } | { why: 'plan' | 'costly' | 'rare' | 'idle' };
export interface Cut { c: Info; qty: number; reasons: Reason[]; score: number }
/** Cards of the deck that would be missed least, those first. Lands only count if there are too many or they do nothing. */
export function cuts(list: { c: Info; qty: number }[], leaders: Info[], pool: Info[], keep: ReadonlySet<string> = new Set()): Cut[] {
  const ci = identity(leaders), themes = themesOf(leaders, pool), have = count(list);
  return list.flatMap(({ c, qty }): Cut[] => {
    const roles = rolesOf(c), land = roles[0] === 'land', reasons: Reason[] = [];
    if (idle(c, ci)) reasons.push({ why: 'idle' });
    if (land) {
      if (have.land > TARGET.land + 3 && (isBasic(c.name) || bits(ci) > 1 && !gives(c, ci))) reasons.push({ why: 'much', role: 'land' });
      return reasons.length ? [{ c, qty, reasons, score: reasons[0]!.why === 'idle' ? -2 : 2 }] : [];
    }
    // A cheap rock that everybody plays is the last one to go.
    if (isBasic(c.name) || keep.has(c.name) || (roles.includes('ramp') && c.rank <= 150 && costOf(c) <= 2)) return [];
    const mine = themes.filter((t) => answers(c, t)), popular = Math.max(0, 3 * (1 - Math.log10(Math.min(c.rank, 40_000)) / Math.log10(40_000)));
    const much = roles.find((r) => have[r] > TARGET[r] * 1.3), needed = roles.some((r) => have[r] <= TARGET[r]), useful = roles.some((r) => have[r] <= TARGET[r] * 1.3);
    // What fills a role belongs to the plan of every deck, as long as there is not far too much of it.
    if (themes.length && !mine.length && !useful) reasons.push({ why: 'plan' });
    if (much && !useful) reasons.push({ why: 'much', role: much });
    if (costOf(c) >= 6) reasons.push({ why: 'costly' });
    if (c.rank > 8000) reasons.push({ why: 'rare' });
    if (!reasons.length) return [];
    return [{ c, qty, reasons, score: 2 * Math.min(2, mine.length) + (mine.some((t) => t.tribe) ? 0.8 : 0) + popular + (needed ? 2.5 : 0) - (much ? 0.7 : 0) - Math.max(0, costOf(c) - 5) * 0.5 + (c.gc ? 2 : 0) }];
  }).sort((a, b) => a.score - b.score || b.c.rank - a.c.rank);
}

export interface Idea { c: Info; /** Free cards within its colours, and those that also suit its themes. */ cards: number; themed: number; themes: Theme[]; score: number }
/** Commanders lying around, by how well the rest of the collection supports them. */
export function ideas(pool: Info[], busy: Set<string>): Idea[] {
  // A Background only leads next to somebody who chose it.
  const kinds = kindsIn(pool), able = pool.filter((x) => x.free > 0 && x.legal === 'l' && !isBasic(x.name) && !/\bLand\b/.test(x.type)), found = new Map<string, Set<Info>>();
  /** Many commanders share a theme, so each is looked up once. */
  const suits = (t: Theme) => { const k = `${t.id} ${t.tribe ?? ''}`; let s = found.get(k); if (!s) found.set(k, s = new Set(able.filter((x) => answers(x, t)))); return s; };
  return pool.filter((c) => c.leads && !/\bBackground\b/.test(c.type) && c.free > 0 && c.legal === 'l' && !busy.has(c.name)).map((c): Idea => {
    const themes = themesOf([c], pool, kinds), sets = themes.map(suits), rest = able.filter((x) => x !== c && (x.ci & ~c.ci) === 0);
    const each = themes.map((t, i) => ({ t, n: rest.filter((x) => sets[i]!.has(x)).length })).sort((a, b) => b.n - a.n);
    // Two themes make a plan. Beyond some 35 cards there is no room for more, and a creature type binds a deck more closely than "artifacts".
    const plan = each.map(({ t, n }) => Math.min(n, 35) * (t.tribe ? 1.5 : 1)).sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0);
    const known = 12 * Math.max(0, 1 - Math.log10(Math.min(c.rank, 40_000)) / Math.log10(40_000));
    return { c, cards: rest.length, themed: rest.filter((x) => sets.some((s) => s.has(x))).length, themes, score: plan + known + Math.min(rest.length, 300) / 30 };
  }).sort((a, b) => b.score - a.score || b.cards - a.cards);
}
