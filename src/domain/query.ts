/** A subset of Scryfall's search syntax, turned into SQL conditions. Free of any database. */
import { FLAG, SPECIAL, FORMATS, RARITIES, colorMask } from '../data/schema.ts';

export type Param = string | number;
export interface Cond { sql: string; args: Param[] }
export interface Parsed {
  /** Conditions on the card (alias o). */
  card: Cond[];
  /** Conditions one and the same print has to meet (alias p). */
  print: Cond[];
  /** Plain words, for ranking and for the typo search. */
  name: string;
  /** Filters nobody understands, shown to the user instead of silently dropped. */
  unknown: string[];
  kinds: boolean;
}

interface Term { neg: boolean; key: string; op: string; value: string }

const KEYS: Record<string, string> = {
  t: 't', type: 't', typ: 't', o: 'o', oracle: 'o', text: 'o', c: 'c', color: 'c', farbe: 'c', id: 'id', identity: 'id', ci: 'id', identität: 'id',
  mv: 'mv', cmc: 'mv', manawert: 'mv', set: 'set', s: 'set', e: 'set', edition: 'set', r: 'r', rarity: 'r', seltenheit: 'r',
  is: 'is', ist: 'is', lang: 'lang', sprache: 'lang', f: 'f', format: 'f', legal: 'f', a: 'a', artist: 'a', künstler: 'a', cn: 'cn', nummer: 'cn', kw: 'kw', keyword: 'kw', name: 'name', eur: 'eur', preis: 'eur', price: 'eur',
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
    if (value) out.push({ neg: m[1] === '-', key: (m[2] ?? '').toLowerCase(), op: m[3] ?? '', value });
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

/** `extra` names the attached language databases. */
export function parse(text: string, extra: string[], own = false): Parsed {
  const r: Parsed = { card: [], print: [], name: '', unknown: [], kinds: false };
  const dbs = ['main', ...extra];
  const inText = (column: string, match: string): Cond => ({
    sql: `(${dbs.map((d) => `o.id IN (SELECT rowid FROM ${d}.fts WHERE fts MATCH ?)`).join(' OR ')})`,
    args: dbs.map(() => `${column} : (${match})`),
  });
  const words: string[] = [];
  for (const { neg, key, op, value } of terms(text)) {
    const k = key ? (KEYS[key] ?? (own ? OWN_KEYS[key] : undefined)) : 'name';
    let card: Cond | null = null;
    let print: Cond | null = null;
    const quoted = /\s/.test(value);
    switch (k) {
      case 'name': {
        const match = quoted ? `"${phrase(value)}"` : ftsWords(value);
        if (!match || match === '""') continue;
        card = inText('name', match);
        if (!neg) words.push(value);
        break;
      }
      case 't': {
        const match = value.split(',').map(ftsWords).filter(Boolean).map((x) => `(${x})`).join(' OR ');
        if (match) card = inText('type', match);
        if (/^(token|emblem|spielstein)/i.test(value)) r.kinds = true;
        break;
      }
      case 'o': { const p = phrase(value); if (p) card = inText('text', quoted ? `"${p}"` : ftsWords(value)); break; }
      case 'c': card = colors('o.colors', op, value, '>='); break;
      case 'id': card = colors('o.ci', op, value, '<='); break;
      case 'mv': {
        const n = Number(value.replace(',', '.'));
        if (!Number.isNaN(n)) card = { sql: `o.mv ${op === ':' ? '=' : op} ?`, args: [n] };
        break;
      }
      case 'kw': card = { sql: "('|' || lower(o.kw) || '|') LIKE ?", args: [`%|${value.toLowerCase()}|%`] }; break;
      case 'f': {
        const i = FORMATS.findIndex((x) => x === (value.toLowerCase() === 'edh' ? 'commander' : value.toLowerCase()));
        if (i >= 0) card = { sql: `substr(o.legal, ${i + 1}, 1) IN ('l','r')`, args: [] };
        break;
      }
      case 'is': {
        const v = value.toLowerCase();
        if (v === 'token') r.kinds = true;
        if (IS_CARD[v]) card = { sql: `(${IS_CARD[v]})`, args: [] };
        else if (own && FINISH_WORDS[v]) card = { sql: 'x.finish = ?', args: [FINISH_WORDS[v]!] };
        else if (own && TRAIT_WORDS.includes(v)) card = { sql: 'EXISTS (SELECT 1 FROM own.stack y WHERE y.i = x.i AND y.traits LIKE ?)', args: [`%${v}%`] };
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
        const n = Number(value.replace(',', '.'));
        const price = own ? 'eur(p.id, x.finish)' : 'eur(p.id, NULL)';
        if (!Number.isNaN(n)) print = { sql: `${price} IS NOT NULL AND ${price} ${op === ':' ? '=' : op} ?`, args: [n] };
        break;
      }
      case 'loc': card = { sql: 'EXISTS (SELECT 1 FROM own.stack y WHERE y.i = x.i AND y.place LIKE ?)', args: [`%${fold(value)}%`] }; break;
      case 'in': card = { sql: "EXISTS (SELECT 1 FROM own.stack y WHERE y.i = x.i AND y.kind = 'deck' AND (y.place LIKE ? OR y.code = ?))", args: [value === '*' ? '%' : `%${fold(value)}%`, value.toLowerCase()] }; break;
      case 'free': {
        const no = /^(no|nein|false|0)$/i.test(value);
        card = { sql: `${no ? 'NOT ' : ''}EXISTS (SELECT 1 FROM own.stack y WHERE y.i = x.i AND y.qty > y.planned AND y.kind NOT IN ('deck','lent'))`, args: [] };
        break;
      }
      case 'qty': { const n = parseInt(value, 10); if (!Number.isNaN(n)) card = { sql: `x.qty ${op === ':' ? '=' : op} ?`, args: [n] }; break; }
      case 'cond': card = { sql: 'EXISTS (SELECT 1 FROM own.stack y WHERE y.i = x.i AND y.cond = ?)', args: [value.toUpperCase()] }; break;
      case 'lang': {
        const v = LANGS[value.toLowerCase()] ?? value.toLowerCase();
        if (own) card = { sql: 'x.lang = ?', args: [v] };
        else if (v === 'en') print = { sql: '1', args: [] };
        else if (extra.includes(v)) print = { sql: `p.id IN (SELECT p FROM ${v}.lprint)`, args: [] };
        break;
      }
    }
    if (print && own) { card = print; print = null; }
    if (!card && !print) { r.unknown.push(key ? `${key}${op}${value}` : value); continue; }
    if (print && neg) card = { sql: `NOT EXISTS (SELECT 1 FROM main.print p WHERE p.o = o.id AND ${print.sql})`, args: print.args };
    else if (print) { r.print.push(print); continue; }
    else if (neg) card = { sql: `NOT (${card!.sql})`, args: card!.args };
    r.card.push(card!);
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
