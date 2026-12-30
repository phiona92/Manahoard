/** A subset of Scryfall's search syntax, turned into SQL conditions. Free of any database. */
import { readNumber } from './number.ts';
import { FLAG, SPECIAL, FORMATS, RARITIES, colorMask } from '../data/schema.ts';

export type Param = string | number;
export interface Cond { sql: string; args: Param[] }
export interface Parsed {
  /** Conditions on the card (alias o). */
  card: Cond[];
  /** Conditions one and the same print has to meet (alias p). */
  print: Cond[];
  /** What a print must not be. For a card as a whole, none of its prints may be. */
  without: Cond[];
  /** Conditions one and the same pile of the collection has to meet (alias y), so that condition and place belong together. */
  stack: Cond[];
  /** How many copies there shall be of what meets all that. */
  qty: { op: string; n: number; neg: boolean }[];
  /** Plain words, for ranking and for the typo search. */
  name: string;
  /** Filters nobody understands, shown to the user instead of silently dropped. */
  unknown: string[];
  kinds: boolean;
}

interface Term { neg: boolean; key: string; op: string; value: string; quoted: boolean }

const KEYS: Record<string, string> = {
  t: 't', type: 't', typ: 't', o: 'o', oracle: 'o', text: 'o', c: 'c', color: 'c', farbe: 'c', id: 'id', identity: 'id', ci: 'id', identität: 'id',
  mv: 'mv', cmc: 'mv', manawert: 'mv', set: 'set', s: 'set', e: 'set', edition: 'set', r: 'r', rarity: 'r', seltenheit: 'r',
  is: 'is', ist: 'is', lang: 'lang', sprache: 'lang', f: 'f', format: 'f', legal: 'f', a: 'a', artist: 'a', künstler: 'a', cn: 'cn', nummer: 'cn', kw: 'kw', keyword: 'kw', name: 'name', eur: 'eur', preis: 'eur', price: 'eur',
  year: 'year', jahr: 'year', pow: 'pow', power: 'pow', stärke: 'pow', tou: 'tou', toughness: 'tou', widerstand: 'tou', banned: 'banned', verboten: 'banned',
};
/** Only meaningful for cards somebody owns. */
const OWN_KEYS: Record<string, string> = {
  loc: 'loc', ort: 'loc', in: 'in', free: 'free', frei: 'free', qty: 'qty', menge: 'qty', cond: 'cond', zustand: 'cond',
};
const LANGS: Record<string, string> = { deutsch: 'de', german: 'de', englisch: 'en', english: 'en' };
const COLOR_WORDS: Record<string, string> = {
  white: 'w', blue: 'u', black: 'b', red: 'r', green: 'g', weiß: 'w', weiss: 'w', blau: 'u', schwarz: 'b', rot: 'r', grün: 'g', gruen: 'g',
  azorius: 'wu', dimir: 'ub', rakdos: 'br', gruul: 'rg', selesnya: 'gw', orzhov: 'wb', izzet: 'ur', golgari: 'bg', boros: 'rw', simic: 'gu',
  bant: 'gwu', esper: 'wub', grixis: 'ubr', jund: 'brg', naya: 'rgw', abzan: 'wbg', jeskai: 'urw', sultai: 'bgu', mardu: 'rwb', temur: 'gur',
};

/** Whether a search asks for something only real copies have, such as their condition. Cards nobody owns cannot meet it. */
export const asksCopies = (text: string) => terms(text).some(({ key, value }) => key in OWN_KEYS || KEYS[key] === 'lang' || (KEYS[key] === 'is' && (value.toLowerCase() in FINISH_WORDS || TRAIT_WORDS.includes(value.toLowerCase()))));

export function terms(text: string): Term[] {
  const out: Term[] = [];
  const re = /(-?)(?:([\p{L}]+)(:|<=|>=|!=|=|<|>))?(?:"([^"]*)"?|([^\s"]+))/gu;
  for (const m of text.matchAll(re)) {
    const value = m[4] ?? m[5] ?? '';
    if (value) out.push({ neg: m[1] === '-', key: (m[2] ?? '').toLowerCase(), op: m[3] ?? '', value, quoted: m[4] !== undefined && !m[2] });
  }
  return out;
}

/** Words as an FTS expression: all of them, each as the start of a word. */
export const ftsWords = (s: string) =>
  (s.match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => `"${w}"*`).join(' AND ');
/** Quoted text has to appear as it stands. */
const phrase = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');

const COUNT = (col: string) => `((${col}&1)+(${col}>>1&1)+(${col}>>2&1)+(${col}>>3&1)+(${col}>>4&1))`;

function colors(col: string, op: string, value: string, fallback: string): Cond | null {
  const v = value.toLowerCase();
  if (/^\d$/.test(v)) return { sql: `${COUNT(col)} ${op === ':' || op === '=' ? '=' : op} ?`, args: [Number(v)] };
  if (['m', 'multicolor', 'mehrfarbig'].includes(v)) return { sql: `${COUNT(col)} > 1`, args: [] };
  if (['c', 'colorless', 'farblos'].includes(v)) return { sql: `${col} = 0`, args: [] };
  const letters = COLOR_WORDS[v] ?? v;
  if (!/^[wubrg]+$/.test(letters)) return null;
  const m = colorMask(letters);
  switch (op === ':' ? fallback : op) {
    case '=': return { sql: `${col} = ?`, args: [m] };
    case '!=': return { sql: `${col} <> ?`, args: [m] };
    case '<=': return { sql: `(${col} & ~?) = 0`, args: [m] };
    case '<': return { sql: `(${col} & ~?) = 0 AND ${col} <> ?`, args: [m, m] };
    case '>': return { sql: `(${col} & ?) = ? AND ${col} <> ?`, args: [m, m, m] };
    default: return { sql: `(${col} & ?) = ?`, args: [m, m] };
  }
}

const IS_PRINT: Record<string, number> = { foil: FLAG.foil, nonfoil: FLAG.nonfoil, etched: FLAG.etched, promo: FLAG.promo, fullart: FLAG.fullart, reserved: FLAG.reserved, borderless: FLAG.borderless, showcase: FLAG.showcase, extended: FLAG.extended, retro: FLAG.retro, specialfoil: FLAG.specialFoil, serialized: FLAG.serialized, chase: FLAG.chase, special: SPECIAL };
const FINISH_WORDS: Record<string, string> = { foil: 'foil', nonfoil: 'nonfoil', etched: 'etched' };
const TRAIT_WORDS = ['proxy', 'altered', 'misprint', 'signed'];
const FRONT = "substr(o.type, 1, instr(o.type || ' // ', ' // '))";
const IS_CARD: Record<string, string> = {
  gamechanger: 'o.gc = 1', commander: 'o.commander = 1', token: 'o.kind = 1', dfc: "o.name LIKE '% // %'",
  // The front counts: a creature with an adventure is a permanent, a spell with a land on its back is a spell.
  permanent: `${FRONT} NOT LIKE '%Instant%' AND ${FRONT} NOT LIKE '%Sorcery%'`, spell: `${FRONT} NOT LIKE '%Land%'`,
};

/** Either side of the first slash; other faces and cards without numbers do not count. */
const POWER = "CASE WHEN o.pt GLOB '[0-9]*/*' AND substr(o.pt, instr(o.pt, '/') + 1, 1) <> '/' THEN CAST(o.pt AS REAL) END", TOUGHNESS = "CASE WHEN o.pt GLOB '*/[0-9]*' AND substr(o.pt, instr(o.pt, '/') + 1, 1) <> '/' THEN CAST(substr(o.pt, instr(o.pt, '/') + 1) AS REAL) END";
/** Far more than anyone types. The database gives up on longer ones. */
const MOST = 60;
/** Words joined by "or" stand for one of them: `t:elf or t:goblin c:g` is green, and either an elf or a goblin. In small letters it only counts between two filters, since names have the word, too. */
function either(list: Term[]): Term[][] {
  const out: Term[][] = [];
  for (let i = 0; i < list.length; i++) {
    const x = list[i]!, before = out.at(-1), next = list[i + 1];
    if (!x.key && !x.quoted && before && next && /^(or|oder|\|)$/i.test(x.value) && (/^(OR|ODER|\|)$/.test(x.value) || (before.at(-1)!.key && next.key))) { before.push(next); i++; } else out.push([x]);
  }
  return out;
}

/** `extra` names the attached language databases. */
export function parse(text: string, extra: string[], own = false, o: { /** Leaves out plain words, for the typo search. */ names?: boolean; /** Takes what is no filter for a part of the name, colon and all. */ loose?: boolean } = {}): Parsed {
  const r: Parsed = { card: [], print: [], without: [], stack: [], qty: [], name: '', unknown: [], kinds: false };
  const dbs = ['main', ...extra];
  const inText = (column: string, match: string): Cond => ({
    sql: `(${dbs.map((d) => `o.id IN (SELECT rowid FROM ${d}.fts WHERE fts MATCH ?)`).join(' OR ')})`,
    args: dbs.map(() => `${column} : (${match})`),
  });
  const words: string[] = [];
  const like = (value: string): Cond => { const v = `%${value.replace(/[%_\\]/g, '\\$&')}%`; return { sql: `(o.text LIKE ? ESCAPE '\\'${extra.map((d) => ` OR o.id IN (SELECT o FROM ${d}.card WHERE text LIKE ? ESCAPE '\\')`).join('')})`, args: [v, ...extra.map(() => v)] }; };
  type Kind = 'card' | 'print' | 'stack';
  /** What one term asks for. Null if it asks for nothing, undefined if nobody understands it. */
  const read = ({ neg, key, op, value: typed, quoted: q }: Term, alone: boolean): { on: Kind; cond: Cond } | null | undefined => {
    const known = key ? (KEYS[key] ?? (own ? OWN_KEYS[key] : undefined)) : 'name', k = known ?? (o.loose ? 'name' : undefined), value = known ? typed : `${key} ${typed}`;
    let card: Cond | null = null;
    let print: Cond | null = null;
    let stack: Cond | null = null;
    const quoted = q || /\s/.test(value);
    switch (k) {
      case 'name': {
        if (o.names === false && !neg) return null;
        const match = quoted && known ? `"${phrase(value)}"` : ftsWords(value);
        if (!match || match === '""') return null;
        card = inText('name', match);
        if (!neg && alone) words.push(value);
        break;
      }
      case 't': {
        const match = value.split(',').map(ftsWords).filter(Boolean).map((x) => `(${x})`).join(' OR ');
        if (match) card = inText('type', match);
        if (/^(token|emblem|spielstein)/i.test(value)) r.kinds = true;
        break;
      }
      case 'o': { const p = phrase(value); if (p) card = inText('text', quoted ? `"${p}"` : ftsWords(value));
        // Symbols and counters are more than their letters: {T} is not any word with a T.
        if (/[{}+/]|[-−]\d/.test(value)) { const x = like(value); card = card ? { sql: `(${card.sql} AND ${x.sql})`, args: [...card.args, ...x.args] } : x; }
        break; }
      case 'c': card = colors('o.colors', op, value, '>='); break;
      case 'id': card = colors('o.ci', op, value, '<='); break;
      case 'mv': {
        const n = readNumber(value);
        if (n !== null) card = { sql: `o.mv ${op === ':' ? '=' : op} ?`, args: [n] };
        break;
      }
      case 'pow': case 'tou': { const n = readNumber(value), x = k === 'pow' ? POWER : TOUGHNESS; if (n !== null) card = { sql: `ifnull(${x} ${op === ':' ? '=' : op} ?, 0)`, args: [n] }; break; }
      case 'year': { const n = readNumber(value); if (n !== null) print = { sql: `CAST(p.released AS INTEGER) ${op === ':' ? '=' : op} ?`, args: [n] }; break; }
      case 'kw': card = { sql: "('|' || lower(o.kw) || '|') LIKE ?", args: [`%|${value.toLowerCase()}|%`] }; break;
      case 'f': {
        const i = FORMATS.findIndex((x) => x === (value.toLowerCase() === 'edh' ? 'commander' : value.toLowerCase()));
        if (i >= 0) card = { sql: `substr(o.legal, ${i + 1}, 1) IN ('l','r')`, args: [] };
        break;
      }
      case 'banned': { const i = FORMATS.findIndex((x) => x === (value.toLowerCase() === 'edh' ? 'commander' : value.toLowerCase())); if (i >= 0) card = { sql: `substr(o.legal, ${i + 1}, 1) = 'b'`, args: [] }; break; }
      case 'is': {
        const v = value.toLowerCase();
        if (v === 'token') r.kinds = true;
        if (IS_CARD[v]) card = { sql: `(${IS_CARD[v]})`, args: [] };
        else if (own && FINISH_WORDS[v]) card = { sql: 'x.finish = ?', args: [FINISH_WORDS[v]!] };
        else if (own && TRAIT_WORDS.includes(v)) stack = { sql: 'y.traits LIKE ?', args: [`%${v}%`] };
        else if (v === 'plain') print = { sql: `(p.flags & ${SPECIAL}) = 0`, args: [] };
        else if (IS_PRINT[v]) print = { sql: `(p.flags & ${IS_PRINT[v]}) <> 0`, args: [] };
        break;
      }
      case 'set': print = { sql: 'p.set_ = ?', args: [value.toLowerCase()] }; break;
      case 'cn': print = { sql: 'p.cn = ?', args: [value] }; break;
      case 'a': print = { sql: 'p.artist LIKE ?', args: [`%${value}%`] }; break;
      case 'r': {
        const all = value.toLowerCase().split(',').map((v) => RARITIES.findIndex((x) => x === v || (v.length === 1 && x[0] === v)));
        if (all.every((i) => i >= 0)) print = all.length > 1 ? { sql: `p.rarity IN (${all.join()})`, args: [] } : { sql: `p.rarity ${op === ':' ? '=' : op} ?`, args: [all[0]!] };
        break;
      }
      case 'eur': {
        const n = readNumber(value);
        const price = own ? 'eur(p.id, x.finish)' : 'eur(p.id, NULL)';
        if (n !== null) print = { sql: `${price} IS NOT NULL AND ${price} ${op === ':' ? '=' : op} ?`, args: [n] };
        break;
      }
      case 'loc': stack = { sql: 'y.place LIKE ?', args: [`%${fold(value)}%`] }; break;
      case 'in': stack = { sql: "(y.kind = 'deck' AND (y.place LIKE ? OR y.code = ?))", args: [value === '*' ? '%' : `%${fold(value)}%`, value.toLowerCase()] }; break;
      case 'free': {
        const no = /^(no|nein|false|0)$/i.test(value);
        stack = { sql: `${no ? 'NOT ' : ''}(y.qty > y.planned AND y.kind NOT IN ('deck','lent'))`, args: [] };
        break;
      }
      case 'qty': { const n = readNumber(value); if (n === null || !alone) break; r.qty.push({ op: op === ':' ? '=' : op, n, neg }); return null; }
      case 'cond': stack = { sql: 'y.cond = ?', args: [value.toUpperCase()] }; break;
      case 'lang': {
        const v = LANGS[value.toLowerCase()] ?? value.toLowerCase();
        if (own) card = { sql: 'x.lang = ?', args: [v] };
        else if (v === 'en') print = { sql: '1', args: [] };
        else if (extra.includes(v)) print = { sql: `p.id IN (SELECT p FROM ${v}.lprint)`, args: [] };
        break;
      }
    }
    if (print && own) { card = print; print = null; }
    const cond = stack ?? print ?? card;
    return cond ? { on: stack ? 'stack' : print ? 'print' : 'card', cond } : undefined;
  };
  const not = (c: Cond): Cond => ({ sql: `NOT (${c.sql})`, args: c.args });
  const one = (l: Cond[]): Cond => ({ sql: `(${l.map((c) => `(${c.sql})`).join(' OR ')})`, args: l.flatMap((c) => c.args) });
  for (const group of either(terms(text).slice(0, MOST))) {
    const got = group.flatMap((x) => {
      const y = read(x, group.length === 1);
      if (y === undefined) r.unknown.push(x.key ? `${x.key}${x.op}${x.value}` : x.value);
      return y ? [{ ...y, neg: x.neg }] : [];
    });
    if (!got.length) continue;
    if (group.length === 1) { const { on, cond, neg } = got[0]!; if (neg && on === 'print') r.without.push(cond); else r[on].push(neg ? not(cond) : cond); continue; }
    const same = got.every((x) => x.on === got[0]!.on);
    if (same) { r[got[0]!.on].push(one(got.map((x) => (x.neg ? not(x.cond) : x.cond)))); continue; }
    r.card.push(one(got.map(({ on, cond, neg }) => {
      const c = on === 'card' ? cond : { sql: on === 'print' ? `EXISTS (SELECT 1 FROM main.print p WHERE p.o = o.id AND ${cond.sql})` : `EXISTS (SELECT 1 FROM own.stack y WHERE y.i = x.i AND ${cond.sql})`, args: cond.args };
      return neg ? not(c) : c;
    })));
  }
  r.name = words.join(' ');
  return r;
}

export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').toLowerCase();

/** Edit distance where swapping two neighbours counts as one slip. */
export function distance(a: string, b: string): number {
  let two: number[] = [], one = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(row[j - 1]! + 1, one[j]! + 1, one[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, two[j - 2]! + 1);
      row.push(d);
    }
    [two, one] = [one, row];
  }
  return one[b.length]!;
}

/** 0 for equal, 1 for nothing in common. Compares with the start of long names too, so half a name is enough. */
export function dissimilar(query: string, name: string): number {
  const q = fold(query), n = fold(name);
  if (!q) return 1;
  return Math.min(distance(q, n), distance(q, n.slice(0, q.length)) + 0.5) / Math.max(q.length, 1);
}

/** Trigrams joined with OR: whoever shares enough of them is a candidate. */
export function trigrams(s: string): string {
  const t = s.toLowerCase().replace(/"/g, '');
  const out = new Set<string>();
  for (let i = 0; i + 3 <= t.length; i++) out.add(`"${t.slice(i, i + 3)}"`);
  return [...out].join(' OR ');
}
