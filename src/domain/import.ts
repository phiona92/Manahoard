import { hash } from './clock.ts';
import { parseCsv } from './csv.ts';
import { slot } from './decks.ts';
import type { Board, SlotDraft } from './decks.ts';
import { UNSORTED, keyOf } from './stock.ts';
import { plainLine, rowLine } from './text.ts';
import type { Condition, Copy, Draft, Finish, Location, LocationKind, Stack, StackKey, Trait } from './stock.ts';

/** One line of somebody else's list, read but not yet matched with the catalogue. */
export interface Wanted {
  line: number; raw: string[]; name: string; set: string; setName: string; cn: string; sid: string; lang: string;
  finish: Finish; cond: Condition; traits: Trait[]; qty: number; place: string; placeKind: 'binder' | 'deck'; price?: number; currency?: string; /** Decklists only. */ board?: Board;
  /** The name without what follows a dash or colon, in case that is a remark. */ short?: string;
  /** Words of the file nobody here knows, such as a condition. They were taken for the usual. */ odd?: string[];
}
export interface Table { format: string; header: string[]; rows: Wanted[]; hasPlaces: boolean;
  /** Lines that name a card but no number of copies. */ skipped?: { line: number; text: string }[];
  /** A table whose columns say nothing known. The user has to tell what they are, see `Columns`. */ unknown?: { header: string[]; sample: string[][] } }

/** Column names in common use, lower case. The first match wins. */
const COLUMNS = {
  qty: ['quantity', 'count', 'qty', 'amount', 'tradelist count', 'anzahl', 'menge', 'quantityx', 'stück'],
  name: ['simple name', 'name', 'card name', 'card', 'english name', 'kartenname', 'karte', 'product name', 'local name'],
  set: ['set code', 'edition code', 'edition_code', 'set', 'edition', 'setcode', 'set_code', 'expansion code'],
  setName: ['set name', 'edition name', 'expansion', 'exp. name', 'expansion name', 'setname'],
  cn: ['collector number', 'card number', 'collector_number', 'number', 'collectornumber', 'nummer', 'cn'],
  sid: ['scryfall id', 'scryfall_id', 'scryfallid'],
  lang: ['language', 'lang', 'sprache'],
  finish: ['foil', 'finish', 'printing', 'foil/variant', 'variant', 'foil?', 'extras'],
  cond: ['condition', 'zustand'],
  place: ['binder name', 'folder name', 'binder', 'folder', 'location', 'ordner', 'list name', 'deck'],
  placeKind: ['binder type'],
  price: ['purchase price', 'price bought', 'my price', 'purchase_price', 'kaufpreis'],
  currency: ['purchase price currency', 'currency', 'währung'],
  board: ['board', 'section', 'categories', 'category'],
  misprint: ['misprint'], altered: ['altered', 'altered art', 'alter', 'altered?'], signed: ['signed', 'signed?'], proxy: ['proxy'],
} as const;
export type Column = keyof typeof COLUMNS;
/** Which column holds what, as the user says. */
export type Columns = Partial<Record<Column, number>>;

const LANGS: Record<string, string> = Object.fromEntries(Object.entries({
  en: 'english englisch eng', de: 'german deutsch ger deu', fr: 'french französisch fra fre', it: 'italian italienisch ita', es: 'spanish spanisch spa sp', pt: 'portuguese portugiesisch por pt_br pt-br portuguese_(brazil) brazilian_portuguese', ja: 'japanese japanisch jpn jp',
  ko: 'korean koreanisch kor kr', ru: 'russian russisch rus', zhs: 'simplified_chinese chinese_simplified s-chinese vereinfachtes_chinesisch chinese chinesisch cs cn zh_cn zh-cn zh-hans zh',
  zht: 'traditional_chinese chinese_traditional t-chinese traditionelles_chinesisch ct tw zh_tw zh-tw zh-hant', ph: 'phyrexian phyrexisch', la: 'latin latein', he: 'hebrew hebräisch', ar: 'arabic arabisch', sa: 'sanskrit', grc: 'ancient_greek',
}).flatMap(([code, names]) => [code, ...names.split(' ').map((n) => n.replaceAll('_', ' ')), ...names.split(' ')].map((n) => [n, code])));
/** Compared by letters alone, as every app writes them in its own way: NearMint, near_mint, Near Mint. */
const CONDS: Record<string, Condition> = Object.fromEntries(Object.entries({
  MT: 'mint m mt', NM: 'nearmint nm nearmintmint', EX: 'excellent ex exc', GD: 'good gd g goodlightlyplayed', LP: 'lightplayed lightlyplayed lp slightlyplayed sp', PL: 'played pl mp moderatelyplayed', PO: 'poor po hp heavilyplayed damaged dmg d',
}).flatMap(([c, names]) => names.split(' ').map((n) => [n, c as Condition])));
const yes = (s: string) => /^(true|yes|1|x|ja|signed|altered|misprint|proxy)$/i.test(s.trim());
export function readFinish(s: string): Finish {
  const v = s.trim().toLowerCase();
  if (/etch/.test(v)) return 'etched';
  return v === '' || /^(normal|non-?foil|no|false|0|nein)$/.test(v) ? 'nonfoil' : /foil|true|yes|^1$|^f$|^ja$|^x$/.test(v) ? 'foil' : 'nonfoil';
}
const condOf = (s: string): Condition | undefined => CONDS[s.toLowerCase().replace(/[^a-z]/g, '')], langOf = (s: string): string | undefined => LANGS[s.trim().toLowerCase()];
export const readCondition = (s: string): Condition => condOf(s) ?? 'NM';
export const readLang = (s: string): string => langOf(s) ?? 'en';
/** Copies as spreadsheets write them, such as 1.000 or 2,0; null if it is no number of copies. */
export function readCount(s: string): number | null {
  const v = s.replace(/\s|x$/gi, '');
  const n = /^\d{1,3}([.,]\d{3})+$/.test(v) ? Number(v.replace(/[.,]/g, '')) : /^\d+([.,]0*)?$/.test(v) ? parseInt(v, 10) : 0;
  return n > 0 ? n : null;
}
/** Both 1,234.50 and 1.234,50 occur; the last separator is the decimal one. */
export function readPrice(s: string): number | undefined {
  const v = s.replace(/[^\d.,-]/g, '');
  if (!/\d/.test(v)) return undefined;
  const i = Math.max(v.lastIndexOf(','), v.lastIndexOf('.'));
  const n = i < 0 ? Number(v) : Number(`${v.slice(0, i).replace(/[.,]/g, '')}.${v.slice(i + 1)}`);
  return Number.isFinite(n) ? n : undefined;
}

/** Lines above the header, such as a title, are left out. More than one known column has to be there, or it could be any text with a comma. */
export function readTable(text: string, columns?: Columns): Table | null {
  const all = parseCsv(text);
  const known = (r: string[]) => new Set(r.flatMap((h) => { const n = h.trim().toLowerCase(); return (Object.keys(COLUMNS) as Column[]).filter((k) => (COLUMNS[k] as readonly string[]).includes(n)); }));
  const top = columns ? 0 : all.slice(0, 10).findIndex((r, i) => { const k = known(r); return (k.has('name') || k.has('sid')) && (i === 0 || k.size > 1); });
  if (top < 0) return null;
  const [header, ...body] = all.slice(top);
  if (!header) return null;
  const names = header.map((h) => h.trim().toLowerCase());
  const at = {} as Record<Column, number>;
  for (const k of Object.keys(COLUMNS) as Column[]) at[k] = COLUMNS[k].map((n) => columns?.[k] ?? names.indexOf(n)).find((i) => i >= 0) ?? -1;
  if (at.name < 0 && at.sid < 0) return null;
  const skipped: NonNullable<Table['skipped']> = [];
  const rows = body.map((r, i): Wanted => {
    const get = (k: Column) => (at[k] >= 0 ? (r[at[k]] ?? '').trim() : '');
    const set = get('set');
    const price = readPrice(get('price')), odd = [get('cond') && !condOf(get('cond')) ? get('cond') : '', get('lang') && !langOf(get('lang')) ? get('lang') : ''].filter(Boolean);
    const qty = at.qty < 0 ? 1 : readCount(get('qty')) ?? 0;
    // A zero says there is none, anything else was meant to say something.
    if (!qty && (get('name') || get('sid')) && !/^0+$/.test(get('qty'))) skipped.push({ line: top + i + 2, text: [get('qty') || '–', get('name') || get('sid')].join(' ') });
    return {
      line: top + i + 2, raw: r, name: get('name'), sid: get('sid').toLowerCase(), cn: get('cn'),
      // Some apps write the set's full name where others put its code.
      set: /^[a-z0-9_]{2,6}$/i.test(set) ? set.toLowerCase() : '', setName: get('setName') || (/^[a-z0-9_]{2,6}$/i.test(set) ? '' : set),
      // Left open if the file does not say, so that a German name can tell.
      lang: get('lang') ? readLang(get('lang')) : '', finish: readFinish(get('finish')), cond: readCondition(get('cond')),
      traits: (['proxy', 'altered', 'misprint', 'signed'] as const).filter((t) => yes(get(t))),
      qty, ...(odd.length ? { odd } : {}),
      place: get('place'), placeKind: get('placeKind').toLowerCase() === 'deck' ? 'deck' : 'binder',
      ...(get('board') ? { board: boardOf(get('board')) ?? 'main' } : {}),
      ...(price ? { price, currency: get('currency') || undefined } : {}),
    };
  }).filter((r) => r.qty > 0 && (r.name || r.sid));
  return { format: 'CSV', header, rows, hasPlaces: at.place >= 0 && rows.some((r) => r.place), ...(skipped.length ? { skipped } : {}) };
}
/** A table nobody here knows: several columns, the same number in nearly every line, and no numbers of copies in front as in a list. */
function foreign(text: string): Table | null {
  const rows = parseCsv(text.slice(0, 40000)).slice(0, 30), [header] = rows;
  if (!header || rows.length < 2 || header.length < 3) return null;
  if (rows.filter((r) => r.length === header.length).length < rows.length * 0.8 || rows.some((r) => /^\s*(\d+x?\s+\p{L}|\||[-+*#]\s)/iu.test(r[0] ?? ''))) return null;
  return { format: 'CSV', header, rows: [], hasPlaces: false, unknown: { header, sample: rows.slice(1, 4) } };
}

/** Board a heading or category names, null if it is about something else. */
export function boardOf(s: string): Board | null {
  return /^\W*(commanders?|kommandeure?)\b/i.test(s) ? 'commander' : /^\W*(side ?board|companion|beiboard|seitenboard)\b/i.test(s) ? 'side' : /^\W*(maybe ?board|considering|vielleicht)\b/i.test(s) ? 'maybe' : /^\W*(deck|main ?(board|deck)?|haupt(deck|board))\b/i.test(s) ? 'main' : null;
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
  const all = text.split(/\r\n?|\n/);
  // Words above the first heading of a deck are talk, as long as no line there counts cards.
  const top = all.findIndex((l) => /^\W*(deck|commanders?|kommandeure?|main ?(board|deck)|hauptdeck)\s*(\(\d+\)|\d+)?\s*:?\W*$/i.test(l)), talk = top > 0 && !all.slice(0, top).some((l) => /^\W*\d+x?\s/i.test(l)) ? top : 0;
  all.forEach((raw, i) => {
    if (i < talk) return;
    let s = (rowLine(plainLine(raw)) ?? '//').trim();
    // Some lists name only the commander and go on with the deck after an empty line.
    if (!s) { if (led) board = 'main'; led = false; return; }
    const heading = /^(?:\/\/|#)?\s*(deck|commanders?|companion|sideboard|side|maybeboard|considering|mainboard|main|about|tokens?|creatures?|lands?|artifacts?|enchantments?|instants?|sorcer(?:y|ies)|planeswalkers?|battles?|spells?|kommandeure?|beiboard|seitenboard|hauptdeck|vielleicht|kreaturen?|länder|artefakte?|verzauberungen|spontanzauber|hexereien|zaubersprüche|spielsteine|name\s.*)\s*(\(\d+\)|\[\d+\]|\d+)?\s*:?$/i.exec(s);
    if (heading) { board = boardOf(heading[1]!) ?? (/^(about|name|tokens?|spielsteine)/i.test(heading[1]!) ? board : board === 'commander' ? 'main' : board); led = false; return; }
    if (/^(\/\/|#)/.test(s)) return;
    let b = board;
    if (/^SB:\s*/i.test(s)) { b = 'side'; s = s.replace(/^SB:\s*/i, ''); }
    if (/\*CMDR\*/i.test(s)) b = 'commander';
    // Set and number in the ways of two deck sites: [STA#42] and (STA:42).
    const own = /\s[[(]([A-Za-z0-9]{2,6})[#:]([^\s\])]+)[\])]/.exec(s);
    if (own) s = s.replace(own[0], '');
    // Some sites add their categories: [Commander{top}], [Maybeboard{noDeck}{noPrice},Ramp]
    const category = /\s\[([^\]]+)\]/.exec(s)?.[1];
    if (category && !/^foil$/i.test(category)) b = category.split(',').map(boardOf).find((x) => x && x !== 'main') ?? b;
    // A dash or dot in front only makes it a list.
    s = s.replace(/^[-–•*]\s+/, '');
    const n = /^(\d+)\s*x?\s+/i.exec(s);
    if (n) s = s.slice(n[0].length);
    // Not just anywhere: there are cards called Etched Oracle and Etched Champion.
    const finish: Finish = /\*E\*|[([](foil )?etched[)\]]|\d\S*\s+etched$/i.test(s) ? 'etched' : /\*F\*|\(foil\)|\[foil\]/i.test(s) ? 'foil' : 'nonfoil';
    s = s.replace(/\*(?:F|E|CMDR|A|P)\*|\(foil\)|\[foil\]|[([](foil )?etched[)\]]/gi, '').replace(/(\d\S*)\s+etched$/i, '$1').replace(/\s+[\[{^#].*$/, '').trim();
    const p = /\s+\(([A-Za-z0-9_]{2,6})\)(?:\s+(\S+))?\s*$/.exec(s);
    const name = (p ? s.slice(0, p.index) : s).trim();
    if (name && b === 'commander' && board === 'commander') led = true;
    if (name) push(i + 1, raw, name, n ? Number(n[1]) : 1, b, p?.[1] ?? own?.[1], p?.[2] ?? own?.[2], finish);
    const short = /^(.{2,}?)(?:\s+[-–—]+\s+|:\s+|\s+\([^)]*\)$)/.exec(name)?.[1];
    if (name && short) rows.at(-1)!.short = short;
  });
  // Without any heading, one empty line can part the deck from the rest: a sideboard, or whoever leads the other 98 or 99 cards.
  const blank = all.findIndex((l, i) => !l.trim() && all.slice(0, i).some((x) => x.trim()) && all.slice(i).some((x) => x.trim()));
  if (blank > 0 && rows.every((r) => r.board === 'main') && !all.slice(blank).join('\n').trim().match(/\n\s*\n/) && !all.some((l) => boardOf(l) && !/\d/.test(l))) {
    const sum = (l: Wanted[]) => l.reduce((k, r) => k + r.qty, 0), above = rows.filter((r) => r.line <= blank), below = rows.filter((r) => r.line > blank), a = sum(above), z = sum(below);
    const to: Board | null = (a === 99 && z === 1) || (a === 98 && z === 2) ? 'commander' : a >= 60 && a !== 100 && z <= 15 ? 'side' : null;
    if (to) for (const r of below) r.board = to;
  }
  return { format: 'Text', header: [], rows, hasPlaces: false };
}

export function read(text: string, columns?: Columns): Table {
  if (columns) return readTable(text, columns) ?? readList(text);
  const head = text.slice(0, 4000).split(/\r\n?|\n/).slice(0, 10);
  return (head.some((l) => /[,;\t|]/.test(l)) ? readTable(text) ?? foreign(text) : null) ?? readList(text);
}

/* ---------- matching ---------- */

export interface Match { set: string; cn: string; name: string; setName: string; released: string; finishes: number }
export type Problem = 'spelling' | 'several' | 'missing' | 'finish';
/** \`match\` is set if the line can go in as it is or with the suggestion. */
export interface Resolved { match: Match | null; problem: Problem | null; options: Match[]; /** Language of the name, if the list did not say. */ lang?: string; /** The name is only similar, whatever else is the problem. */ guessed?: boolean }

/** What the catalogue needs to know to find a line. */
export type Lookup = Pick<Wanted, 'name' | 'set' | 'setName' | 'cn' | 'sid' | 'finish' | 'lang' | 'short'>;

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
export interface Plan { moves: Draft[]; locations: Omit<Location, 'at'>[]; /** New decks start with a list of what is in them. */ slots: SlotDraft[]; plus: number; minus: number; same: number; /** Copies the file does not have, but one of its open lines may be about. They stay. */ kept?: number }

/** The same folder in the same kind of file always gets the same id, so two devices agree. */
export const placeId = (source: string, kind: LocationKind, name: string) => `loc-${hash([source.toLowerCase(), kind, name].join('|'))}`;

export function plan(table: Table, lines: { row: Wanted; match: Match }[], stock: Map<StackKey, Stack>, places: Map<string, Location>, o: Options, open: { row: Wanted; names: string[] }[] = []): Plan {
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
  const loose = new Map<StackKey, number>();
  if (o.mode === 'match') for (const s of stock.values()) if (s.qty > 0 && !covered.has(s.loc)) { const k = keyOf({ ...s, loc: '' }); loose.set(k, (loose.get(k) ?? 0) + s.qty); }
  const elsewhere = (copy: Copy) => loose.get(keyOf({ ...copy, loc: '' })) ?? 0;
  // A line that is still open may well be about a card that lies there already, so that one is not taken away.
  const flat = (x: string) => x.toLowerCase().split(' // ')[0]!.trim(), spare = new Map<string, number>();
  let kept = 0;
  if (o.mode === 'match') for (const { row, names } of open) if (row.place) { const loc = locate(row), at = `${loc}|`; covered.add(loc); for (const n of new Set(names.map(flat))) spare.set(at + n, (spare.get(at + n) ?? 0) + row.qty); }
  const away = (s: { loc: string; name?: string }, n: number) => { const k = `${s.loc}|${flat(s.name ?? '')}`, stays = Math.min(n, spare.get(k) ?? 0); if (stays) { spare.set(k, spare.get(k)! - stays); kept += stays; } return n - stays; };
  for (const [key, w] of want) {
    let have = 0;
    // Without folders in the file, a copy counts wherever it lies.
    if (o.mode === 'match') have = covered.has(w.copy.loc) ? Math.max(0, stock.get(key)?.qty ?? 0) : elsewhere(w.copy);
    const extra = { name: w.name, price: w.row.price, currency: w.row.currency };
    if (w.qty > have) moves.push({ qty: w.qty - have, from: null, to: key, ...extra });
    else if (w.qty < have && covered.has(w.copy.loc)) { const n = away({ loc: w.copy.loc, name: w.name }, have - w.qty); if (n) moves.push({ qty: n, from: key, to: null, name: w.name }); }
    same += Math.min(have, w.qty);
  }
  // A folder named in the file ends up with exactly the cards the file lists for it.
  if (o.mode === 'match') for (const s of stock.values()) if (s.qty > 0 && covered.has(s.loc) && !want.has(s.key)) { const n = away(s, s.qty); if (n) moves.push({ qty: n, from: s.key, to: null, name: s.name }); }
  const sum = (f: (m: Draft) => boolean) => moves.filter(f).reduce((n, m) => n + m.qty, 0);
  return { moves, locations: [...made.values()], slots: [...lists.values()], plus: sum((m) => !m.from), minus: sum((m) => !m.to), same, ...(kept ? { kept } : {}) };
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
