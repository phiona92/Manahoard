/**
 * A deck has two sides: the list says what should be in it, its place in the collection what really is.
 * Nothing about the difference is stored; it follows from both whenever one of them changes.
 */
import { FORMATS } from '../data/schema.ts';
import type { Role } from './doctor.ts';
import type { Location, Stack, StackKey } from './stock.ts';

export type Board = 'commander' | 'main' | 'side' | 'maybe';
export const BOARDS: Board[] = ['commander', 'main', 'side', 'maybe'];
export interface Slot { id: string; deck: string; name: string; qty: number; board: Board; /** Printing the list asked for; any other will do as well. */ pin?: { set: string; cn: string }; at: string; deleted?: boolean; /** Wish list only: highest price in euro, and whether only the pinned printing will do. */ max?: number; exact?: boolean;
  /** Something to remember about the card in this deck. */ note?: string; /** Chosen category, goes before what its text tells: one of ROLE_TAGS, or a word of the user's own. */ tag?: string;
  /** Only for a list that was put aside, see saves.ts. */ lines?: [name: string, qty: number, board: Board, set?: string, cn?: string][] }
export type SlotDraft = Omit<Slot, 'at'>;

/** The same card on the same board of a deck is one entry, on every device. */
export const slotId = (deck: string, board: Board, name: string) => [deck, board, name].join('|');
export const slot = (deck: string, board: Board, name: string, qty: number, pin?: Slot['pin']): SlotDraft =>
  ({ id: slotId(deck, board, name), deck, board, name, qty, ...(pin ? { pin } : {}), ...(qty > 0 ? {} : { deleted: true }) });

/** Roles that can be chosen by hand. The colon keeps them apart from words of one's own. */
export const ROLE_TAGS = ['role:ramp', 'role:draw', 'role:removal', 'role:wipe'] as const;
export const roleOfTag = (tag: string | undefined): Role | undefined => ((ROLE_TAGS as readonly string[]).includes(tag ?? '') ? (tag!.slice(5) as Role) : undefined);
type Words = Pick<Slot, 'note' | 'tag'>;
/** What somebody wrote about a card stays with it, whoever changes the number of copies. Empty words take it away. The first entry that says something counts. */
export function keepWords(x: SlotDraft, ...from: (Words & { deleted?: boolean } | null | undefined)[]): SlotDraft {
  const { note, tag, ...rest } = x, old = x.deleted ? [] : from.filter((o) => o && !o.deleted);
  const said = { note: note ?? old.find((o) => o!.note)?.note, tag: tag ?? old.find((o) => o!.tag)?.tag };
  return { ...rest, ...(said.note ? { note: said.note } : {}), ...(said.tag ? { tag: said.tag } : {}) };
}

const BASIC = /^(Snow-Covered )?(Plains|Island|Swamp|Mountain|Forest|Wastes)$/;
export const isBasic = (name: string) => BASIC.test(name);

/** Decks earlier in this order get a free card first. */
export const byRank = (a: Location, b: Location) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1);

export interface Pull { stack: Stack; qty: number }
export interface Row {
  slot: Slot;
  /** Lying in the deck. */ here: number; /** The copies meant by that. */ lies: Pull[];
  /** Basic lands nobody keeps track of; taken as given. */ basic: number;
  /** Free elsewhere and set aside for this deck. */ pulls: Pull[];
  /** Owned, but busy: needed by another deck or lent. */ busy: { loc: string; qty: number }[];
  missing: number;
}
export interface DeckState { rows: Row[]; /** In the deck, but not on its list. */ extra: Pull[]; want: number; here: number; /** Basic lands taken as given. */ basic: number; free: number; busy: number; missing: number }
export interface Allocation {
  decks: Map<string, DeckState>;
  /** Copies set aside, by pile. */ planned: Map<StackKey, { deck: string; qty: number }[]>;
  /** Cards more decks want than there are copies. */ short: Set<string>;
}

export function allocate(slots: Slot[], stock: Iterable<Stack>, places: Map<string, Location>, o: { basics: boolean }): Allocation {
  const decks = [...places.values()].filter((l) => l.kind === 'deck').sort(byRank);
  const known = new Set(decks.map((d) => d.id));
  const lists = new Map<string, Slot[]>();
  for (const s of slots) if (!s.deleted && s.qty > 0 && known.has(s.deck)) lists.set(s.deck, [...(lists.get(s.deck) ?? []), s]);

  type Copies = { s: Stack; left: number; kind: Location['kind'] };
  const pool = new Map<string, Copies[]>();
  for (const s of stock) if (s.qty > 0 && s.name) {
    const list = pool.get(s.name);
    const c = { s, left: s.qty, kind: places.get(s.loc)?.kind ?? 'unsorted' as const };
    if (list) list.push(c); else pool.set(s.name, [c]);
  }
  for (const list of pool.values()) list.sort((a, b) => (a.s.key < b.s.key ? -1 : 1));

  const usable = (c: Copies, deck: Location) => c.left > 0 && (deck.proxies || !c.s.traits.includes('proxy'));
  const take = (deck: Location, x: Slot, need: number, from: (c: Copies) => boolean): Pull[] => {
    const out: Pull[] = [];
    const fits = (c: Copies) => (x.pin && c.s.set === x.pin.set && c.s.cn === x.pin.cn ? 0 : 1);
    // The printing the list names first; otherwise loose cards before sorted ones.
    const list = (pool.get(x.name) ?? []).filter((c) => usable(c, deck) && from(c)).sort((a, b) => fits(a) - fits(b) || Number(a.kind !== 'unsorted') - Number(b.kind !== 'unsorted'));
    for (const c of list) {
      const n = Math.min(need, c.left);
      if (n <= 0) break;
      c.left -= n;
      need -= n;
      out.push({ stack: c.s, qty: n });
    }
    return out;
  };
  const sum = (p: { qty: number }[]) => p.reduce((n, x) => n + x.qty, 0);

  const states = new Map<string, DeckState>();
  const planned: Allocation['planned'] = new Map();
  // 1. What lies in a deck belongs to it.
  for (const d of decks) {
    const list = (lists.get(d.id) ?? []).sort((a, b) => BOARDS.indexOf(a.board) - BOARDS.indexOf(b.board) || a.name.localeCompare(b.name));
    states.set(d.id, {
      rows: list.map((x) => { const lies = x.board === 'maybe' ? [] : take(d, x, x.qty, (c) => c.s.loc === d.id); return { slot: x, here: sum(lies), lies, basic: 0, pulls: [], busy: [], missing: 0 }; }),
      extra: [], want: 0, here: 0, basic: 0, free: 0, busy: 0, missing: 0,
    });
  }
  // What a list does not ask for is still in the deck, even if another deck is promised it below.
  for (const list of pool.values()) for (const c of list) if (c.kind === 'deck' && c.left > 0 && lists.has(c.s.loc)) states.get(c.s.loc)?.extra.push({ stack: c.s, qty: c.left });
  // 2. Free copies go to the decks in their order; so do cards another deck holds without listing them.
  for (const d of decks) for (const r of states.get(d.id)!.rows) {
    if (r.slot.board === 'maybe') continue;
    let need = r.slot.qty - r.here;
    if (need > 0 && o.basics && isBasic(r.slot.name)) { r.basic = need; continue; }
    if (need <= 0) continue;
    r.pulls = take(d, r.slot, need, (c) => c.kind !== 'deck' && c.kind !== 'lent');
    need -= sum(r.pulls);
    if (need > 0) r.pulls.push(...take(d, r.slot, need, (c) => c.kind === 'deck' && c.s.loc !== d.id && lists.has(c.s.loc)));
    for (const p of r.pulls) planned.set(p.stack.key, [...(planned.get(p.stack.key) ?? []), { deck: d.id, qty: p.qty }]);
  }
  // 3. The rest is busy elsewhere or simply not there. Busy copies are named, not taken.
  const wanted = new Map<string, number>();
  for (const d of decks) {
    const st = states.get(d.id)!;
    for (const r of st.rows) {
      if (r.slot.board === 'maybe') continue;
      let need = r.slot.qty - r.here - r.basic - sum(r.pulls);
      if (need > 0) {
        const others = new Map<string, number>();
        for (const c of pool.get(r.slot.name) ?? []) if (c.s.loc !== d.id && (c.kind === 'deck' || c.kind === 'lent') && (d.proxies || !c.s.traits.includes('proxy'))) {
          // What this row already gets from there cannot be busy as well.
          const mine = sum(r.pulls.filter((p) => p.stack === c.s));
          others.set(c.s.loc, (others.get(c.s.loc) ?? 0) + c.s.qty - mine);
        }
        for (const [loc, qty] of others) { const n = Math.min(need, qty); if (n > 0) { r.busy.push({ loc, qty: n }); need -= n; } }
      }
      r.missing = need;
      if (!r.basic) wanted.set(r.slot.name, (wanted.get(r.slot.name) ?? 0) + r.slot.qty);
      st.want += r.slot.qty;
      st.here += r.here;
      st.basic += r.basic;
      st.free += sum(r.pulls);
      st.busy += sum(r.busy);
      st.missing += r.missing;
    }
  }
  const short = new Set<string>();
  for (const [name, n] of wanted) { const own = (pool.get(name) ?? []).reduce((k, c) => k + c.s.qty, 0); if (own > 0 && n > own) short.add(name); }
  return { decks: states, planned, short };
}

/** Cards go by their name. Without one, which only very old imports lack, set and number have to do. */
export const nameOf = (s: Pick<Stack, 'name' | 'set' | 'cn'>) => s.name ?? `${s.set.toUpperCase()} ${s.cn}`;
const lyingIn = (deck: string, stock: Iterable<Stack>) => [...stock].filter((s) => s.loc === deck && s.qty > 0);
/** What lies in a deck without being on its list; everything, if it has none. */
export function unlisted(deck: string, st: DeckState | undefined, stock: Iterable<Stack>): Pull[] {
  const all = lyingIn(deck, stock).map((stack) => ({ stack, qty: stack.qty }));
  return st?.rows.length ? [...st.extra, ...all.filter((x) => !x.stack.name)] : all;
}
/** What a deck shows: the lines of its list or, without one, the cards that lie in it. */
export function rowsOf(deck: string, st: DeckState | undefined, stock: Iterable<Stack>): Row[] {
  if (st?.rows.length) return st.rows;
  const by = new Map<string, Pull[]>();
  for (const s of lyingIn(deck, stock)) by.set(nameOf(s), [...(by.get(nameOf(s)) ?? []), { stack: s, qty: s.qty }]);
  return [...by].map(([name, lies]) => { const qty = lies.reduce((n, x) => n + x.qty, 0); return { slot: { ...slot(deck, 'main', name, qty), at: '' }, here: qty, lies, basic: 0, pulls: [], busy: [], missing: 0 }; });
}

/** The printing to show for a line of a list: one that lies in the deck, else one from elsewhere in the collection, else the one the list names. */
export function printOf(s: Pick<Slot, 'deck' | 'name' | 'pin'>, stock: Iterable<Stack>): { set: string; cn: string } | undefined {
  const rank = (x: Stack) => (x.loc === s.deck ? 0 : 2) + (s.pin && x.set === s.pin.set && x.cn === s.pin.cn ? 0 : 1);
  const [best] = [...stock].filter((x) => x.qty > 0 && x.name === s.name).sort((a, b) => rank(a) - rank(b) || (a.key < b.key ? -1 : 1));
  return best ? { set: best.set, cn: best.cn } : s.pin;
}

/* ---------- what the rules say ---------- */

/** What the catalogue knows about a card that matters for a deck. */
export interface Facts {
  name: string; local: string | null; type: string; localType: string | null; mana: string; mv: number; ci: number; /** One bit per colour. */ colors: number; /** What it does for a deck, as far as its text tells. */ roles: Role[];
  /** One letter per format, in the order of FORMATS: l legal, b banned, n not legal, r restricted. */ legal: string;
  gc: boolean; leads: boolean; /** With whom it may share the command zone, see `sharing`; empty if with nobody. */ partner: string; /** Has every creature type. */ changeling: boolean; /** Locks everybody out of their lands; gives extra turns. For the brackets. */ denies: boolean; turns: boolean; /** Copies a deck may hold. */ limit: number;
  o: number; p: number; sid: string; eur: number | null; tokens: { name: string; pt: string }[];
}
/** What a commander says about a second one: "partner", "with <name>", "choose", "background", "companion", "doctor", or its own kind of partner such as "Friends forever". */
export function sharing(type: string, text: string): string {
  if (/\bBackground\b/.test(type)) return 'background';
  if (/^Legendary Creature — Time Lord Doctor$/.test(type)) return 'doctor';
  const own = /^Partner(?: with ([^\n(]+)|—([^\n(]+)|(?= \(|$))/m.exec(text);
  if (own) return own[1] ? `with ${own[1].trim()}` : own[2]?.trim() ?? 'partner';
  return /^Choose a Background/im.test(text) ? 'choose' : /^Doctor's companion/m.test(text) ? 'companion' : '';
}
type Leader = Pick<Facts, 'name' | 'partner'>;
export function canShare(a: Leader, b: Leader): boolean {
  if (!a.partner || !b.partner) return false;
  const either = (x: string, y: string) => (a.partner === x && b.partner === y) || (a.partner === y && b.partner === x);
  if (either('choose', 'background') || either('companion', 'doctor')) return true;
  if (a.partner.startsWith('with ')) return a.partner === `with ${b.name.split(' // ')[0]}`;
  return a.partner === b.partner && !['choose', 'background', 'companion', 'doctor'].includes(a.partner);
}

type Kind = Pick<Facts, 'type' | 'mv' | 'changeling'>;
const has = (kind: string) => (c: Kind) => new RegExp(`\\b${kind}\\b`).test(c.type);
/** Commanders with "Rulebreaker": which cards may ignore their colours. Each words it differently, so they are listed. */
const RULEBREAKERS: Record<string, (c: Kind) => boolean> = {
  'Maular, the Next Evolution': (c) => has('Creature')(c) && c.mv >= 7,
  'Grizzlegom, Hurloon Hero': has('Land'),
  'Valko Indorian': (c) => has('Phyrexian')(c) || c.changeling,
  'The Everforger': (c) => (has('Artifact')(c) && has('Creature')(c)) || has('Equipment')(c),
  'The Unluckiest Planeswalker': has('Aura'),
  'Seluma, Light of Aysen': (c) => has('Angel')(c) || c.changeling,
};
/** May have instants and sorceries of one more colour. */
const ONE_MORE = 'Tolabow, Loch Rascal';
/** Take on one colour of the owner's choice. The app does not ask for it but reads it from the deck. */
const CHOOSES = ['The Prismatic Piper', 'Faceless One', 'Clara Oswald'];
/** Has no maximum deck size. */
const NO_LIMIT = 'Whtz, the Bibliophile';
/** Whether a commander lets this card into the deck although its colours do not fit. */
export const breaksRule = (leaders: string[], c: Kind): boolean => leaders.some((l) => (!!RULEBREAKERS[l] || l === ONE_MORE) && (/^Basic\b.*\bLand\b/.test(c.type) || !!RULEBREAKERS[l]?.(c)));

export type Issue =
  | { kind: 'count' | 'few' | 'side'; n: number } | { kind: 'noCommander' } | { kind: 'leader' | 'pair' | 'banned' | 'illegal' | 'restricted' | 'identity' | 'copies' | 'unknown'; names: string[] };

export function checkCommander(slots: Pick<Slot, 'name' | 'qty' | 'board'>[], facts: Map<string, Facts>): Issue[] {
  const deck = slots.filter((s) => s.board === 'commander' || s.board === 'main');
  const out: Issue[] = [];
  const names = (f: (s: (typeof deck)[0], x: Facts) => boolean) => [...new Set(deck.filter((s) => { const x = facts.get(s.name); return !!x && f(s, x); }).map((s) => s.name))];
  const add = (kind: 'leader' | 'pair' | 'banned' | 'illegal' | 'identity' | 'copies' | 'unknown', list: string[]) => { if (list.length) out.push({ kind, names: list }); };
  const n = deck.reduce((k, s) => k + s.qty, 0);
  const leaders = deck.filter((s) => s.board === 'commander');
  if (n < 100 || (n > 100 && !leaders.some((s) => s.name === NO_LIMIT))) out.push({ kind: 'count', n });
  if (!leaders.length) out.push({ kind: 'noCommander' });
  // A Background only leads next to somebody who chose it.
  add('leader', names((s, x) => s.board === 'commander' && (!x.leads || (leaders.length === 1 && x.partner === 'background'))));
  const [a, b] = leaders.map((s) => facts.get(s.name));
  if (leaders.length > 2 || (a && b && !canShare(a, b))) add('pair', leaders.map((s) => s.name));
  add('banned', names((_, x) => x.legal[0] === 'b'));
  add('illegal', names((_, x) => x.legal[0] === 'n'));
  if (leaders.length) {
    const ci = leaders.reduce((m, s) => m | (facts.get(s.name)?.ci ?? 0), 0), who = leaders.map((s) => s.name);
    let off = names((_, x) => (x.ci & ~ci) !== 0 && !breaksRule(who, x));
    if (who.includes(ONE_MORE)) {
      // One more colour at most; if there are several, the least used ones are the odd ones out.
      const spells = off.map((n) => facts.get(n)!).filter((x) => /\b(Instant|Sorcery)\b/.test(x.type)), most = [1, 2, 4, 8, 16].map((c) => spells.filter((x) => (x.ci & ~ci) === c).map((x) => x.name)).sort((x, y) => y.length - x.length)[0]!;
      off = off.filter((n) => !most.includes(n));
    }
    const free = who.filter((n) => CHOOSES.includes(n)).length;
    if (free) {
      const left = (m: number) => off.filter((n) => (facts.get(n)!.ci & ~ci & ~m) !== 0), some = Array.from({ length: 32 }, (_, m) => m).filter((m) => [1, 2, 4, 8, 16].filter((b) => m & b).length <= free);
      off = some.map(left).reduce((a, b) => (b.length < a.length ? b : a));
    }
    add('identity', off);
  }
  const copies = new Map<string, number>();
  for (const s of deck) copies.set(s.name, (copies.get(s.name) ?? 0) + s.qty);
  add('copies', names((s, x) => !isBasic(s.name) && copies.get(s.name)! > x.limit));
  add('unknown', [...new Set(deck.filter((s) => !facts.has(s.name)).map((s) => s.name))]);
  return out;
}

/** Formats a deck can be checked for. Those left out have rules of their own that nobody here has asked for yet. */
export const PLAYED = ['commander', 'standard', 'pioneer', 'modern', 'legacy', 'vintage', 'pauper', 'premodern'] as const;
export type Format = (typeof PLAYED)[number];
/** What a deck is checked for: what was chosen, or else what it looks like. Null for no check at all. */
export function formatOf(l: Pick<Location, 'format' | 'loose'>, list: Pick<Slot, 'qty' | 'board'>[]): Format | null {
  if (l.format) return PLAYED.find((f) => f === l.format) ?? null;
  // A deck of sixty is no unfinished Commander deck.
  return !l.loose && (list.some((s) => s.board === 'commander') || list.reduce((n, s) => n + (s.board === 'main' ? s.qty : 0), 0) >= 80) ? 'commander' : null;
}
/** Decks of sixty and more: size, copies across deck and sideboard, and what the format allows. */
export function checkFormat(slots: Pick<Slot, 'name' | 'qty' | 'board'>[], facts: Map<string, Facts>, format: Exclude<Format, 'commander'>): Issue[] {
  const all = slots.filter((s) => s.board !== 'maybe'), out: Issue[] = [], i = FORMATS.indexOf(format), copies = new Map<string, number>();
  const sum = (side: boolean) => all.reduce((n, s) => n + ((s.board === 'side') === side ? s.qty : 0), 0);
  for (const s of all) copies.set(s.name, (copies.get(s.name) ?? 0) + s.qty);
  const add = (kind: 'banned' | 'illegal' | 'restricted' | 'copies' | 'unknown', ok: (x: Facts | undefined, n: number, name: string) => boolean) => { const names = [...copies].filter(([k, n]) => ok(facts.get(k), n, k)).map(([k]) => k); if (names.length) out.push({ kind, names }); };
  if (sum(false) < 60) out.push({ kind: 'few', n: sum(false) });
  if (sum(true) > 15) out.push({ kind: 'side', n: sum(true) });
  add('banned', (x) => x?.legal[i] === 'b');
  add('illegal', (x) => x?.legal[i] === 'n');
  add('restricted', (x, n) => x?.legal[i] === 'r' && n > 1);
  // Cards that name their own limit keep it; `limit` is meant for Commander, where all others may be there once.
  add('copies', (x, n, k) => !!x && x.legal[i] !== 'r' && !isBasic(k) && n > (x.limit > 1 ? x.limit : 4));
  add('unknown', (x) => !x);
  return out;
}

export type Group = 'creatures' | 'spells' | 'artifacts' | 'enchantments' | 'planeswalkers' | 'battles' | 'lands' | 'others';
export const GROUPS: Group[] = ['creatures', 'spells', 'artifacts', 'enchantments', 'planeswalkers', 'battles', 'lands', 'others'];
export function groupOf(type: string): Group {
  const front = type.split(' // ')[0]!;
  return /Creature/.test(front) ? 'creatures' : /Land/.test(front) ? 'lands' : /Instant|Sorcery/.test(front) ? 'spells' : /Planeswalker/.test(front) ? 'planeswalkers' : /Battle/.test(front) ? 'battles' : /Artifact/.test(front) ? 'artifacts' : /Enchantment/.test(front) ? 'enchantments' : 'others';
}
/** Cards by mana value 0-1, 2, 3, 4, 5 and 6 or more; lands do not count. */
export function curve(slots: Pick<Slot, 'name' | 'qty' | 'board'>[], facts: Map<string, Facts>): number[] {
  const out = [0, 0, 0, 0, 0, 0];
  for (const s of slots) { const x = facts.get(s.name); if (x && (s.board === 'main' || s.board === 'commander') && groupOf(x.type) !== 'lands') out[Math.min(5, Math.max(0, Math.floor(x.mv) - 1))]! += s.qty; }
  return out;
}

/** A list every deck site reads, Overboard included. */
export function deckText(slots: Slot[]): string {
  const part = (title: string, b: Board) => { const x = slots.filter((s) => s.board === b).sort((p, q) => p.name.localeCompare(q.name)); return x.length ? `${title}\n${x.map((s) => `${s.qty} ${s.name}`).join('\n')}\n` : ''; };
  return [part('Commander', 'commander'), part('Deck', 'main'), part('Sideboard', 'side'), part('Maybeboard', 'maybe')].filter(Boolean).join('\n');
}

/** The wish list is kept like a decklist without a deck, so it syncs, restores and undoes like one. */
export const WISH = 'wish';
