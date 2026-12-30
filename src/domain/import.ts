import { hash } from './clock.ts';
import { parseCsv } from './csv.ts';
import { slot } from './decks.ts';
import type { Board, SlotDraft } from './decks.ts';
import { UNSORTED, keyOf } from './stock.ts';
import type { Condition, Copy, Draft, Finish, Location, LocationKind, Stack, StackKey, Trait } from './stock.ts';

/** One line of somebody else's list, read but not yet matched with the catalogue. */
export interface Wanted {
  line: number; raw: string[]; name: string; set: string; setName: string; cn: string; sid: string; lang: string;
  finish: Finish; cond: Condition; traits: Trait[]; qty: number; place: string; placeKind: 'binder' | 'deck'; price?: number; currency?: string; /** Decklists only. */ board?: Board;
}
export interface Table { format: string; header: string[]; rows: Wanted[]; hasPlaces: boolean }

/** Column names in common use, lower case. The first match wins. */
const COLUMNS = {
  qty: ['quantity', 'count', 'qty', 'amount', 'tradelist count', 'anzahl', 'menge', 'quantityx'],
  name: ['name', 'card name', 'card', 'simple name', 'kartenname', 'karte'],
  set: ['set code', 'edition code', 'edition_code', 'set', 'edition', 'setcode', 'set_code', 'expansion code'],
  setName: ['set name', 'edition name', 'expansion'],
  cn: ['collector number', 'card number', 'collector_number', 'number', 'collectornumber', 'nummer', 'cn'],
  sid: ['scryfall id', 'scryfall_id', 'scryfallid'],
  lang: ['language', 'lang', 'sprache'],
  finish: ['foil', 'finish', 'printing', 'foil/variant', 'variant'],
  cond: ['condition', 'zustand'],
  place: ['binder name', 'folder name', 'binder', 'folder', 'location', 'ordner', 'list name', 'deck'],
  placeKind: ['binder type'],
  price: ['purchase price', 'price bought', 'my price', 'purchase_price', 'kaufpreis'],
  currency: ['purchase price currency', 'currency', 'währung'],
  board: ['board', 'section', 'categories', 'category'],
  misprint: ['misprint'], altered: ['altered', 'altered art', 'alter'], signed: ['signed'], proxy: ['proxy'],
} as const;
type Column = keyof typeof COLUMNS;

const LANGS: Record<string, string> = {
  english: 'en', german: 'de', deutsch: 'de', french: 'fr', italian: 'it', spanish: 'es', portuguese: 'pt', japanese: 'ja', korean: 'ko', russian: 'ru',
  'simplified chinese': 'zhs', 'chinese simplified': 'zhs', 'traditional chinese': 'zht', 'chinese traditional': 'zht', chinese: 'zhs', englisch: 'en',
  sp: 'es', jp: 'ja', kr: 'ko', cs: 'zhs', ct: 'zht', zh_cn: 'zhs', zh_tw: 'zht', 'zh-hans': 'zhs', 'zh-hant': 'zht', phyrexian: 'ph', pt_br: 'pt',
};
const CONDS: Record<string, Condition> = {
  mint: 'MT', m: 'MT', mt: 'MT', near_mint: 'NM', nearmint: 'NM', nm: 'NM', 'near mint': 'NM', excellent: 'EX', ex: 'EX', good: 'GD', gd: 'GD', 'good (lightly played)': 'GD',
  light_played: 'LP', lightlyplayed: 'LP', 'light played': 'LP', 'lightly played': 'LP', lp: 'LP', played: 'PL', pl: 'PL', mp: 'PL', 'moderately played': 'PL',
  poor: 'PO', po: 'PO', hp: 'PO', 'heavily played': 'PO', damaged: 'PO', dmg: 'PO', d: 'PO',
};
const yes = (s: string) => /^(true|yes|1|x|ja|signed|altered|misprint|proxy)$/i.test(s.trim());
export function readFinish(s: string): Finish {
  const v = s.trim().toLowerCase();
  if (/etch/.test(v)) return 'etched';
  return v === '' || /^(normal|non-?foil|no|false|0|nein)$/.test(v) ? 'nonfoil' : /foil|true|yes|^1$|^f$|^ja$|^x$/.test(v) ? 'foil' : 'nonfoil';
}
export const readCondition = (s: string): Condition => CONDS[s.trim().toLowerCase()] ?? 'NM';
export const readLang = (s: string): string => { const v = s.trim().toLowerCase(); return LANGS[v] ?? (/^[a-z]{2,3}$/.test(v) ? v : 'en'); };
/** Both 1,234.50 and 1.234,50 occur; the last separator is the decimal one. */
export function readPrice(s: string): number | undefined {
  const v = s.replace(/[^\d.,-]/g, '');
  if (!/\d/.test(v)) return undefined;
  const i = Math.max(v.lastIndexOf(','), v.lastIndexOf('.'));
  const n = i < 0 ? Number(v) : Number(`${v.slice(0, i).replace(/[.,]/g, '')}.${v.slice(i + 1)}`);
  return Number.isFinite(n) ? n : undefined;
}

export function readTable(text: string): Table | null {
  const [header, ...body] = parseCsv(text);
  if (!header) return null;
  const names = header.map((h) => h.trim().toLowerCase());
  const at = {} as Record<Column, number>;
  for (const k of Object.keys(COLUMNS) as Column[]) at[k] = COLUMNS[k].map((n) => names.indexOf(n)).find((i) => i >= 0) ?? -1;
  if (at.name < 0 && at.sid < 0) return null;
  const rows = body.map((r, i): Wanted => {
    const get = (k: Column) => (at[k] >= 0 ? (r[at[k]] ?? '').trim() : '');
    const set = get('set');
    const price = readPrice(get('price'));
    return {
      line: i + 2, raw: r, name: get('name'), sid: get('sid').toLowerCase(), cn: get('cn'),
      // Some apps write the set's full name where others put its code.
      set: /^[a-z0-9_]{2,6}$/i.test(set) ? set.toLowerCase() : '', setName: get('setName') || (/^[a-z0-9_]{2,6}$/i.test(set) ? '' : set),
      // Left open if the file does not say, so that a German name can tell.
      lang: get('lang') ? readLang(get('lang')) : '', finish: readFinish(get('finish')), cond: readCondition(get('cond')),
      traits: (['proxy', 'altered', 'misprint', 'signed'] as const).filter((t) => yes(get(t))),
      qty: at.qty < 0 ? 1 : Math.max(0, parseInt(get('qty'), 10) || 0),
      place: get('place'), placeKind: get('placeKind').toLowerCase() === 'deck' ? 'deck' : 'binder',
      ...(get('board') ? { board: boardOf(get('board')) ?? 'main' } : {}),
      ...(price ? { price, currency: get('currency') || undefined } : {}),
    };
  }).filter((r) => r.qty > 0 && (r.name || r.sid));
  return { format: 'CSV', header, rows, hasPlaces: at.place >= 0 && rows.some((r) => r.place) };
}

/** Board a heading or category names, null if it is about something else. */
export function boardOf(s: string): Board | null {
  return /^\W*commanders?\b/i.test(s) ? 'commander' : /^\W*(side ?board|companion)\b/i.test(s) ? 'side' : /^\W*(maybe ?board|considering)\b/i.test(s) ? 'maybe' : /^\W*(deck|main ?(board|deck)?)\b/i.test(s) ? 'main' : null;
}

/** "1 Sol Ring (C21) 263 *F*" and its relatives, as deck sites and apps export them. */
export function readList(text: string): Table {
  const rows: Wanted[] = [];
  let board: Board = 'main', /** A commander stands above, and no other heading since. */ led = false;
  const push = (line: number, raw: string, name: string, qty: number, b: Board, set = '', cn = '', finish: Finish = 'nonfoil') =>
    rows.push({ line, raw: [raw], name, set: set.toLowerCase(), setName: '', cn, sid: '', lang: '', finish, cond: 'NM', traits: [], qty, place: '', placeKind: 'binder', board: b });
  // Files with <Cards> elements.
  if (/<Cards\s/.test(text)) {
    const plain = (x: string) => x.replace(/&(apos|quot|amp|lt|gt);/g, (_, e: string) => ({ apos: "'", quot: '"', amp: '&', lt: '<', gt: '>' })[e]!);
    [...text.matchAll(/<Cards\s[^>]*>/g)].forEach(([tag], i) => {
      const get = (k: string) => plain(new RegExp(`${k}="([^"]*)"`, 'i').exec(tag)?.[1] ?? '');
      if (get('Name')) push(i + 1, tag, get('Name').replace('/', ' // '), Number(get('Quantity')) || 1, /true/i.test(get('Sideboard')) ? 'side' : 'main');
    });
    return { format: 'DEK', header: [], rows, hasPlaces: false };
  }
  text.split(/\r?\n/).forEach((raw, i) => {
    let s = raw.trim();
    // Some lists name only the commander and go on with the deck after an empty line.
    if (!s) { if (led) board = 'main'; led = false; return; }
    const heading = /^(?:\/\/|#)?\s*(deck|commanders?|companion|sideboard|side|maybeboard|considering|mainboard|main|about|tokens?|creatures?|lands?|artifacts?|enchantments?|instants?|sorcer(?:y|ies)|planeswalkers?|battles?|spells?|name\s.*)\s*(\(\d+\)|\[\d+\]|\d+)?\s*:?$/i.exec(s);
    if (heading) { board = boardOf(heading[1]!) ?? (/^(about|name|tokens?)/i.test(heading[1]!) ? board : board === 'commander' ? 'main' : board); led = false; return; }
    if (/^(\/\/|#)/.test(s)) return;
    let b = board;
    if (/^SB:\s*/i.test(s)) { b = 'side'; s = s.replace(/^SB:\s*/i, ''); }
    if (/\*CMDR\*/i.test(s)) b = 'commander';
    // Some sites add their categories: [Commander{top}], [Maybeboard{noDeck}{noPrice},Ramp]
    const category = /\s\[([^\]]+)\]/.exec(s)?.[1];
    if (category && !/^foil$/i.test(category)) b = category.split(',').map(boardOf).find((x) => x && x !== 'main') ?? b;
    const n = /^(\d+)\s*x?\s+/i.exec(s);
    if (n) s = s.slice(n[0].length);
    // Not just anywhere: there are cards called Etched Oracle and Etched Champion.
    const finish: Finish = /\*E\*|[([](foil )?etched[)\]]|\d\S*\s+etched$/i.test(s) ? 'etched' : /\*F\*|\(foil\)|\[foil\]/i.test(s) ? 'foil' : 'nonfoil';
    s = s.replace(/\*[A-Z]+\*|\(foil\)|\[foil\]|[([](foil )?etched[)\]]/gi, '').replace(/(\d\S*)\s+etched$/i, '$1').replace(/\s+[\[{^#].*$/, '').trim();
    const p = /\s+\(([A-Za-z0-9_]{2,6})\)(?:\s+(\S+))?\s*$/.exec(s);
    const name = (p ? s.slice(0, p.index) : s).trim();
    if (name && b === 'commander' && board === 'commander') led = true;
    if (name) push(i + 1, raw, name, n ? Number(n[1]) : 1, b, p?.[1], p?.[2], finish);
  });
  return { format: 'Text', header: [], rows, hasPlaces: false };
}

export function read(text: string): Table {
  const head = text.slice(0, 2000).split(/\r?\n/)[0] ?? '';
  return (/[,;\t|]/.test(head) ? readTable(text) : null) ?? readList(text);
}

/* ---------- matching ---------- */

export interface Match { set: string; cn: string; name: string; setName: string; released: string; finishes: number }
export type Problem = 'spelling' | 'several' | 'missing' | 'finish';
/** \`match\` is set if the line can go in as it is or with the suggestion. */
export interface Resolved { match: Match | null; problem: Problem | null; options: Match[]; /** Language of the name, if the list did not say. */ lang?: string }

/** What the catalogue needs to know to find a line. */
export type Lookup = Pick<Wanted, 'name' | 'set' | 'setName' | 'cn' | 'sid' | 'finish' | 'lang'>;

/* ---------- planning ---------- */

const PALETTE = ['#0b6e75', '#b4480f', '#4b3fa8', '#2f6b3a', '#a3285a', '#1f5fae', '#7a5a00', '#5b4a3f', '#7d2ea0', '#38606b'];

/** Two letters nobody else uses yet; from the initials if possible. */
export function deckCode(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const words = name.toUpperCase().match(/[\p{L}\p{N}]+/gu) ?? ['D'];
  const letters = words.join('');
  const tries = [words.length > 1 ? words[0]![0]! + words[1]![0]! : '', letters.slice(0, 2)];
  for (let i = 1; i < letters.length; i++) tries.push(letters[0]! + letters[i]!);
  for (let i = 1; i < 10; i++) tries.push(letters[0]! + i);
  return tries.find((c) => c.length === 2 && !used.has(c)) ?? letters.slice(0, 2).padEnd(2, 'X');
}
export function deckColor(decks: Location[]): string {
  return PALETTE.map((c) => [decks.filter((d) => d.color === c).length, c] as const).sort((a, b) => a[0] - b[0])[0]![1];
}

export interface Options { mode: 'match' | 'add'; folders: boolean; decks: boolean; /** Where cards without a folder go. */ target: string }
export interface Plan { moves: Draft[]; locations: Omit<Location, 'at'>[]; /** New decks start with a list of what is in them. */ slots: SlotDraft[]; plus: number; minus: number; same: number }

/** The same folder in the same kind of file always gets the same id, so two devices agree. */
export const placeId = (source: string, kind: LocationKind, name: string) => `loc-${hash([source.toLowerCase(), kind, name].join('|'))}`;

export function plan(table: Table, lines: { row: Wanted; match: Match }[], stock: Map<StackKey, Stack>, places: Map<string, Location>, o: Options): Plan {
  const made = new Map<string, Omit<Location, 'at'>>();
  const alive = [...places.values()].filter((l) => !l.deleted);
  const locate = (row: Wanted): string => {
    const keep = row.place && (row.placeKind === 'deck' ? o.decks : o.folders);
    if (!keep) return o.target;
    // Names our own export gives to places that are no folders.
    if (/^(unsorted|unsortiert)$/i.test(row.place)) return UNSORTED.id;
    const lent = /^(?:lent|verliehen): (.+)$/i.exec(row.place)?.[1];
    const kind = lent ? 'lent' : row.placeKind;
    const name = lent ?? row.place;
    const id = placeId(table.format, kind, name);
    if (places.get(id) && !places.get(id)!.deleted) return id;
    // A folder made by hand with the same name is the same folder.
    const twin = alive.find((l) => l.name === name && (l.kind === kind || (kind === 'binder' && l.kind === 'box')));
    if (twin) return twin.id;
    if (!made.has(id)) {
      const decks = [...alive, ...made.values()].filter((l) => l.kind === 'deck') as Location[];
      made.set(id, { id, kind, name, ...(kind === 'deck' ? { code: deckCode(name, decks.map((d) => d.code ?? '')), color: deckColor(decks) } : {}) });
    }
    return id;
  };

  const want = new Map<StackKey, { copy: Copy; qty: number; row: Wanted; name: string }>();
  const covered = new Set<string>();
  for (const { row, match } of lines) {
    const loc = locate(row);
    if (row.place && loc !== o.target) covered.add(loc);
    const copy: Copy = { set: match.set, cn: match.cn, lang: row.lang || 'en', finish: row.finish, cond: row.cond, traits: row.traits, loc };
    const key = keyOf(copy);
    const w = want.get(key);
    if (w) w.qty += row.qty; else want.set(key, { copy, qty: row.qty, row, name: match.name });
  }

  const lists = new Map<string, SlotDraft>();
  for (const w of want.values()) if (made.get(w.copy.loc)?.kind === 'deck') {
    const x = slot(w.copy.loc, w.row.board ?? 'main', w.name, w.qty, { set: w.copy.set, cn: w.copy.cn });
    lists.set(x.id, { ...x, qty: x.qty + (lists.get(x.id)?.qty ?? 0) });
  }
  const moves: Draft[] = [];
  let same = 0;
  // Copies in a folder the file lists are spoken for by its own lines.
  const elsewhere = (copy: Copy) => [...stock.values()].filter((s) => s.qty > 0 && !covered.has(s.loc) && keyOf({ ...s, loc: '' }) === keyOf({ ...copy, loc: '' })).reduce((n, s) => n + s.qty, 0);
  for (const [key, w] of want) {
    let have = 0;
    // Without folders in the file, a copy counts wherever it lies.
    if (o.mode === 'match') have = covered.has(w.copy.loc) ? Math.max(0, stock.get(key)?.qty ?? 0) : elsewhere(w.copy);
    const extra = { name: w.name, price: w.row.price, currency: w.row.currency };
    if (w.qty > have) moves.push({ qty: w.qty - have, from: null, to: key, ...extra });
    else if (w.qty < have && covered.has(w.copy.loc)) moves.push({ qty: have - w.qty, from: key, to: null, name: w.name });
    same += Math.min(have, w.qty);
  }
  // A folder named in the file ends up with exactly the cards the file lists for it.
  if (o.mode === 'match') for (const s of stock.values()) if (s.qty > 0 && covered.has(s.loc) && !want.has(s.key)) moves.push({ qty: s.qty, from: s.key, to: null, name: s.name });
  const sum = (f: (m: Draft) => boolean) => moves.filter(f).reduce((n, m) => n + m.qty, 0);
  return { moves, locations: [...made.values()], slots: [...lists.values()], plus: sum((m) => !m.from), minus: sum((m) => !m.to), same };
}

/** Entries for a deck from a list; where the list names a printing, it is remembered as a preference. */
export function deckSlots(deck: string, lines: { row: Wanted; match: Match }[]): SlotDraft[] {
  const out = new Map<string, SlotDraft>();
  for (const { row, match } of lines) {
    const x = slot(deck, row.board ?? 'main', match.name, row.qty, row.set || row.sid ? { set: match.set, cn: match.cn } : undefined);
    out.set(x.id, { ...x, qty: x.qty + (out.get(x.id)?.qty ?? 0) });
  }
  return [...out.values()];
}
