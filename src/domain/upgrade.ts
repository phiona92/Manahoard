/**
 * An upgrade is a plan for a deck: cards that go in and cards that go out. Nothing changes until it is put into effect,
 * as a whole or card by card. Like the wish list, both halves are kept as decklists without a deck. So they sync,
 * restore and undo like one, and versions of the app that know nothing of upgrades do not count them.
 */
import { allocate, deckText, formatOf, keepWords, slot, slotId } from './decks.ts';
import type { Board, DeckState, Pull, Row, Slot, SlotDraft } from './decks.ts';
import { UNSORTED, change } from './stock.ts';
import type { Draft, Location, Stack } from './stock.ts';
import { plainLine } from './text.ts';

export const IN = 'in:', OUT = 'out:';
/** A card of a plan. For what goes out, the board is the one it leaves. */
export type Item = Pick<Slot, 'name' | 'qty' | 'board' | 'pin'>;
export interface Upgrade { ins: Slot[]; outs: Slot[] }

/** What is planned for a deck. What has left the list in the meantime cannot go out any more. */
export function upgradeOf(slots: Slot[], deck: string): Upgrade {
  const have = new Map(slots.filter((s) => s.deck === deck).map((s) => [slotId('', s.board, s.name), s.qty]));
  const by = (d: string) => slots.filter((s) => s.deck === d).sort((a, b) => a.name.localeCompare(b.name));
  return {
    ins: by(IN + deck),
    outs: by(OUT + deck).flatMap((s) => { const qty = Math.min(s.qty, have.get(slotId('', s.board, s.name)) ?? 0); return qty > 0 ? [{ ...s, qty }] : []; }),
  };
}
export const isPlanOf = (s: Pick<Slot, 'deck'>, deck: string) => s.deck === IN + deck || s.deck === OUT + deck;

const total = (l: { qty: number }[]) => l.reduce((n, x) => n + x.qty, 0);
const inDeck = (l: Slot[]) => l.filter((s) => s.board !== 'maybe');

/* ---------- reading ---------- */

const INTO = new Set(['in', 'ins', 'rein', 'hinein', 'dazu', 'hinzu', 'hinzufügen', 'add', 'adds', 'added', 'adding', 'additions', 'include', 'includes', 'including', 'zugänge', 'neu', 'neue', 'new', 'einbauen', 'aufnehmen', 'reinnehmen', 'upgrades']);
const AWAY = new Set(['out', 'outs', 'raus', 'heraus', 'cut', 'cuts', 'cutting', 'remove', 'removes', 'removed', 'removing', 'removals', 'entfernen', 'streichen', 'abgänge', 'weg', 'ausbauen', 'rausnehmen', 'drop', 'drops']);
const FILLER = new Set(['card', 'cards', 'karte', 'karten', 'to', 'zu', 'kommt', 'kommen', 'geht', 'gehen', 'x', 'the', 'these', 'die', 'diese', 'das', 'was', 'soll', 'sollen', 'suggested', 'recommended', 'empfohlene', 'vorschläge', 'suggestions', 'for', 'für', 'from', 'aus', 'dem', 'deck', 'list', 'liste', 'take', 'put', 'nimm']);
/** "Out (10):", "Cards to add" or "Kommt rein", but no card whose name merely holds such a word. */
function heading(line: string): 'in' | 'out' | null {
  // "1 Cut" counts a card, "10 cards out:" does not.
  if (/^\W*\d+\s*x?\s+\S+\s*$/.test(line)) return null;
  const words = (line.toLowerCase().match(/\p{L}+/gu) ?? []).filter((w) => !FILLER.has(w));
  return words.length !== 1 ? null : INTO.has(words[0]!) ? 'in' : AWAY.has(words[0]!) ? 'out' : null;
}
/** Headings such as "Sideboard" say something about both halves. */
const BOARD = /^\W*(deck|commanders?|companion|side ?board|maybe ?board|considering|main ?board)\b[\s\d():[\]]*$/i;

export interface Parts { in: string; out: string; /** What nothing says where it goes. All of it, if the text has no signs at all. */ rest: string }
/** Tells apart what goes in and what goes out: by headings, by + and −, by "old -> new" or by two columns. The halves are lists as `read` takes them. */
export function splitUpgrade(text: string): Parts {
  // Answers of an AI put the lists into a code block and talk around it.
  const all = text.split(/\r\n?|\n/), blocks: { above: 'in' | 'out' | null; lines: string[] }[] = [];
  let block: (typeof blocks)[number] | null = null, above: 'in' | 'out' | null = null;
  for (const l of all) {
    if (/^\s*```/.test(l)) { if (block) { blocks.push(block); block = null; } else block = { above, lines: [] }; if (!block) above = null; }
    else if (block) block.lines.push(plainLine(l)); else above = heading(plainLine(l)) ?? above;
  }
  const says = (b: string[], h: 'in' | 'out') => b.some((l) => heading(l) === h || (!!l.trim() && cells(l).map(heading).includes(h)));
  // A block may hold both halves or only one, with the heading in it or above. The last one counts: whoever thinks aloud corrects earlier ones.
  const cells = (l: string) => l.split(/\s*[\t|;]\s*/);
  const named = blocks.map((b) => (b.above && !b.lines.some(heading) ? [b.above, ...b.lines] : b.lines)), both = named.findLast((b) => says(b, 'in') && says(b, 'out'));
  const halfIn = named.findLast((b) => says(b, 'in')), halfOut = named.findLast((b) => says(b, 'out'));
  const inline = (l: string) => { const m = /^([^:\d]{2,30}):\s*(\S.*)$/.exec(l), h = m && heading(m[1]!); return h ? [m![1]!, ...m![2]!.split(/\s*;\s*/)] : [l]; };
  const lines = (both ?? (halfIn || halfOut ? [...(halfIn ?? []), ...(halfOut ?? [])] : all.filter((l) => !/^\s*```/.test(l)).map(plainLine))).flatMap(inline), out = { in: [] as string[], out: [] as string[], rest: [] as string[] };
  const done = (): Parts => ({ in: out.in.join('\n'), out: out.out.join('\n'), rest: out.rest.join('\n') });
  const bare = (l: string) => l.replace(/^\s*(?:[-−–+*]\s+|[-−–+](?=\d)|•\s*)/, '');

  const top = lines.findIndex((l) => { const s = cells(l).map(heading); return s.includes('in') && s.includes('out'); }), sides = top < 0 ? [] : cells(lines[top]!).map(heading);
  if (top >= 0) {
    const end = lines.findIndex((l, i) => i > top && cells(l).length < 2);
    for (const l of lines.slice(top + 1, end < 0 ? undefined : end)) cells(l).forEach((c, i) => { const to = sides[i]; if (to && /[\p{L}]/u.test(c)) out[to].push(bare(c)); });
    return done();
  }
  if (lines.some(heading)) {
    let to: 'in' | 'out' | 'rest' = 'rest';
    for (const l of lines) { const h = heading(l); if (h) to = h; else out[to].push(bare(l)); }
    return done();
  }
  const arrow = /\s*(?:-+>|=+>|→|⇒|➜)\s*/;
  // A dash alone may just be how a list is written, a plus is not. Nor is a dash right before the number.
  const signed = lines.some((l) => /^\s*\+/.test(l)) || lines.some((l) => /^\s*[-−–]\d/.test(l));
  // An empty line below the commander ends that part, see `readList`; here for both halves.
  let leads = false, led = false;
  for (const l of lines) {
    if (!l.trim() && led) { for (const x of [out.in, out.out, out.rest]) x.push('Deck'); leads = led = false; }
    if (BOARD.test(l)) { leads = /^\W*commander/i.test(l); led = false; } else if (l.trim()) led = leads;
    const [from, to] = l.split(arrow), sign = signed ? /^\s*([-−–+])\s*/.exec(l) : null;
    if (from?.trim() && to?.trim()) { out.out.push(bare(from)); out.in.push(to); }
    else if (sign) out[sign[1] === '+' ? 'in' : 'out'].push(l.slice(sign[0].length));
    else if (BOARD.test(l)) { out.in.push(l); out.out.push(l); out.rest.push(l); }
    else out.rest.push(signed ? l : bare(l));
  }
  // Without a single sign, headings of boards alone make no halves.
  if (![...out.in, ...out.out].some((l) => l.trim() && !BOARD.test(l))) return { in: '', out: '', rest: out.rest.join('\n') };
  if (!out.rest.some((l) => l.trim() && !BOARD.test(l))) out.rest = [];
  return done();
}

export type Meaning = 'in' | 'out' | 'whole';
/** What a list without any signs most likely is: the deck as it shall be, cards of the deck, or new ones. */
export function guess(cards: Item[], list: Slot[]): Meaning {
  const names = new Set(inDeck(list).map((s) => s.name)), n = total(cards), known = total(cards.filter((c) => names.has(c.name)));
  if (n >= total(inDeck(list)) * 0.6 && known >= n * 0.5) return 'whole';
  return n > 0 && known >= n * 0.8 ? 'out' : 'in';
}

/* ---------- planning ---------- */

export interface Halves { ins: Item[]; outs: Item[]; /** Shall go out, but is not in the deck. */ absent: string[]; /** Only something to think about. No part of the plan. */ maybe?: Item[] }
/** Finds on which board the cards lie that shall go out. A commander goes last. */
export function halves(list: Slot[], ins: Item[], outs: Item[]): Halves {
  const left = new Map(inDeck(list).map((s) => [slotId('', s.board, s.name), s.qty])), found: Item[] = [], absent: string[] = [];
  for (const x of outs) {
    let need = x.qty;
    for (const board of ['main', 'side', 'commander'] as Board[]) {
      const id = slotId('', board, x.name), n = Math.min(need, left.get(id) ?? 0);
      if (n <= 0) continue;
      left.set(id, left.get(id)! - n); need -= n; found.push({ name: x.name, qty: n, board });
    }
    if (need === x.qty) absent.push(x.name);
  }
  const maybe = ins.filter((x) => x.board === 'maybe');
  return { ins: ins.filter((x) => x.board !== 'maybe'), outs: found, absent, ...(maybe.length ? { maybe } : {}) };
}
/** The way from the list to another one. */
export function difference(list: Slot[], next: Item[]): Halves {
  const leaders = new Set(list.filter((s) => s.board === 'commander').map((s) => s.name));
  // Many exports do not say who leads. Nor does a list without a sideboard mean that there shall be none.
  const named = next.some((x) => x.board === 'commander'), sided = next.some((x) => x.board === 'side');
  const want = new Map<string, Item>(), ins: Item[] = [], outs: Item[] = [];
  for (const x of next) {
    if (x.board === 'maybe') continue;
    const board = !named && leaders.has(x.name) ? 'commander' : x.board, id = slotId('', board, x.name);
    want.set(id, { ...x, board, qty: x.qty + (want.get(id)?.qty ?? 0) });
  }
  const have = new Map(inDeck(list).filter((s) => sided || s.board !== 'side').map((s) => [slotId('', s.board, s.name), s]));
  for (const [id, x] of want) { const n = x.qty - (have.get(id)?.qty ?? 0); if (n > 0) ins.push({ ...x, qty: n }); }
  for (const [id, s] of have) { const n = s.qty - (want.get(id)?.qty ?? 0); if (n > 0) outs.push({ name: s.name, board: s.board, qty: n }); }
  return { ins, outs, absent: [] };
}
/** Writes both halves on top of the plan. Reading the same list twice changes nothing; `fresh` starts over. */
export function planned(deck: string, now: Upgrade, add: Pick<Halves, 'ins' | 'outs'>, fresh = false): SlotDraft[] {
  const out = new Map<string, SlotDraft>(fresh ? dropped(now).map((s) => [s.id, s]) : []);
  const put = (at: string, old: Slot[], items: Item[]) => {
    const sum = new Map<string, Item>();
    for (const x of items) { const id = slotId(at, x.board, x.name); sum.set(id, { ...x, qty: x.qty + (sum.get(id)?.qty ?? 0) }); }
    for (const [id, x] of sum) { const before = fresh ? undefined : old.find((s) => s.id === id); out.set(id, slot(at, x.board, x.name, Math.max(x.qty, before?.qty ?? 0), x.pin ?? before?.pin)); }
  };
  put(IN + deck, now.ins, add.ins);
  put(OUT + deck, now.outs, add.outs);
  return [...out.values()];
}
export const dropped = (u: Upgrade): SlotDraft[] => [...u.ins, ...u.outs].map((s) => ({ ...s, qty: 0, deleted: true }));

/** The plan as a list that `splitUpgrade` reads. Cards that do not go into the main deck stand below the heading of their board. */
export function planText(u: { ins: Item[]; outs: Item[] }): string {
  const part = (title: string, items: Item[]) => {
    const of = (b: Board) => items.filter((x) => x.board === b).map((x) => `${x.qty} ${x.name}`), side = of('side'), lead = of('commander');
    return [title, ...of('main'), ...(side.length ? ['Sideboard', ...side] : []), ...(lead.length ? ['Commander', ...lead] : [])].join('\n');
  };
  return [...(u.ins.length ? [part('In', u.ins)] : []), ...(u.outs.length ? [part('Out', u.outs)] : [])].join('\n\n');
}
/** The list and what is planned for it, below words that tell an AI what it sees and how to answer. Nothing follows the plan, so the text itself can be pasted as an upgrade. */
export const talkText = (about: string, list: Slot[], u: Upgrade) => [about, deckText(list).trim(), planText(u)].filter(Boolean).join('\n\n') + '\n';

/* ---------- putting it into effect ---------- */

/** What changes on the list. A card that comes in from the maybeboard leaves it. */
export function listAfter(deck: string, list: Slot[], ins: Item[], outs: Item[]): SlotDraft[] {
  const now = new Map(list.map((s) => [s.id, s as SlotDraft])), next = new Map<string, SlotDraft>();
  const add = (board: Board, name: string, n: number, pin?: Slot['pin'], words?: SlotDraft) => {
    const id = slotId(deck, board, name), old = next.get(id) ?? now.get(id);
    if (!old && n <= 0) return;
    next.set(id, keepWords(slot(deck, board, name, Math.max(0, (old?.qty ?? 0) + n), old?.pin ?? pin), old, words));
  };
  for (const x of outs) add(x.board, x.name, -x.qty);
  for (const x of ins) { add(x.board, x.name, x.qty, x.pin, now.get(slotId(deck, 'maybe', x.name))); add('maybe', x.name, -x.qty); }
  return [...next.values()].filter((s) => s.qty !== (now.get(s.id)?.qty ?? 0));
}

export interface Outcome { /** Copies in the deck that the new list has no use for. */ leaving: Pull[]; state: DeckState; /** Which other decks would like to have those, by pile. */ wanted: Wanting }
export type Wanting = Map<string, { deck: string; qty: number }[]>;
/** The deck as it would be with another list. Every deck is served anew, so nothing is promised twice. */
export function outcome(deck: string, changed: SlotDraft[], slots: Slot[], stock: Iterable<Stack>, places: Map<string, Location>, o: { basics: boolean }): Outcome {
  const cards = [...stock], ids = new Set(changed.map((s) => s.id));
  // Decks without any list are left alone by `allocate`. This one keeps an entry, so that its last card can be taken out as well.
  const base: Slot = { ...slot(deck, 'maybe', '', 1), at: '' };
  const run = (s: Slot[]) => allocate([...s, base], cards, places, o);
  const before = run(slots).decks.get(deck), all = run([...slots.filter((s) => !ids.has(s.id)), ...changed.filter((s) => !s.deleted).map((s) => ({ ...s, at: '' }))]), after = all.decks.get(deck);
  const was = new Map((before?.extra ?? []).map((x) => [x.stack.key, x.qty]));
  const leaving = (after?.extra ?? []).flatMap((x) => { const qty = x.qty - (was.get(x.stack.key) ?? 0); return qty > 0 ? [{ stack: x.stack, qty }] : []; });
  const wanted: Wanting = new Map(leaving.flatMap(({ stack: { key } }) => { const l = (all.planned.get(key) ?? []).filter((x) => x.deck !== deck); return l.length ? [[key, l] as const] : []; }));
  return { leaving, wanted, state: after ?? { rows: [], extra: [], want: 0, here: 0, basic: 0, free: 0, busy: 0, missing: 0 } };
}
export const rowOf = (o: Outcome, x: Pick<Slot, 'board' | 'name'>): Row | undefined => o.state.rows.find((r) => r.slot.board === x.board && r.slot.name === x.name);
/** Free copies of the new cards. What the deck was waiting for before is not part of the upgrade. */
export function arriving(o: Outcome, ins: Item[]): Pull[] {
  return ins.flatMap((x) => {
    let need = x.qty;
    return (rowOf(o, x)?.pulls ?? []).flatMap((p) => { const qty = Math.min(need, p.qty); need -= qty; return qty > 0 ? [{ stack: p.stack, qty }] : []; });
  });
}
/** How many copies of a new card are still to be bought. */
export const lacking = (o: Outcome, x: Item) => Math.min(x.qty, rowOf(o, x)?.missing ?? 0);

/** Where cards go that leave a deck, besides any folder. */
export const STAY = 'stay', GONE = 'gone', WANTED = 'wanted';
/** With `WANTED`, cards go to the decks that want them, and the others are unsorted. */
export const sendOff = (cards: Pull[], to: string, wanted: Wanting = new Map()): Draft[] => cards.flatMap(({ stack: s, qty }): Draft[] => {
  if (to !== WANTED) return to === STAY ? [] : to === GONE ? [{ qty, from: s.key, to: null, name: s.name }] : change(s, qty, { loc: to });
  let left = qty;
  const out = (wanted.get(s.key) ?? []).flatMap((x) => { const n = Math.min(left, x.qty); left -= n; return n > 0 ? change(s, n, { loc: x.deck }) : []; });
  return left > 0 ? [...out, ...change(s, left, { loc: UNSORTED.id })] : out;
});

/** The size that counts for the format, and whether it is right. */
export function sizeOf(l: Pick<Location, 'format' | 'loose'>, list: Pick<Slot, 'qty' | 'board'>[]): { n: number; good: boolean | null } {
  const n = total(list.filter((s) => s.board === 'main' || s.board === 'commander')), format = formatOf(l, list);
  return { n, good: !format ? null : format === 'commander' ? n === 100 : n >= 60 };
}
