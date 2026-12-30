/** Read access to the card catalogue. Runs inside the worker and, for tests, in Node. */
import type { Database, PreparedStatement, Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { asksCopies, dissimilar, fold, parse, trigrams } from '../domain/query.ts';
import type { Cond, Param, Parsed } from '../domain/query.ts';
import { deniesLands, givesTurns } from '../domain/bracket.ts';
import { sharing } from '../domain/decks.ts';
import type { Facts } from '../domain/decks.ts';
import { ideas, rolesOf } from '../domain/doctor.ts';
import type { Idea, Info } from '../domain/doctor.ts';
import type { Lookup, Match, Resolved } from '../domain/import.ts';
import { orderBy } from '../domain/order.ts';
import type { CatalogSort, Order, Sort } from '../domain/order.ts';
import { applyCore, applyLang } from './patch.ts';
import type { CorePatch, Db, LangPatch } from './patch.ts';
import { FLAG, RARITIES, idKey, unpackIds, unpackPrices } from './schema.ts';

export interface Row {
  o: number; name: string; local: string | null; type: string; localType: string | null; mana: string;
  p: number; sid: string; set: string; cn: string; lang: string;
  /** False if Scryfall has no picture at all. */
  img: boolean;
  flags: number;
  /** Without a price of its own, `eurAny` is that of the cheapest other printing. */
  eur: number | null; eurAny: number | null;
}
/** Collector numbers as people count: 2 before 10, and 10 before 10a. */
const byNumber = (d: 'ASC' | 'DESC') => `CAST(p.cn AS INTEGER) ${d}, length(p.cn) ${d}, p.cn ${d}`;

/** What the catalogue is told about a tile of the collection. */
export interface OwnedTile { id: string; set: string; cn: string; lang: string; finish: string; qty: number; added: string; name?: string; stacks: { key?: string; loc: string; place: string; kind: string; code: string; cond: string; traits: string; qty: number; /** Of these, set aside for decks. */ planned: number }[] }
/** Tiles are named by id: positions shift with every change, and a late answer would describe the wrong card. */
export interface OwnedFound {
  tiles: string[];
  /** With `group`: the tiles behind each entry, the one to show first, and their cheapest and dearest price. */
  groups: Record<string, { tiles: string[]; low: number | null; high: number | null }> | null;
  unknown: string[]; cards: number; value: number;
  /** If the search asks for certain piles, such as a condition or a place: their keys. The others of a tile do not count. */ piles: string[] | null }
/** Which cards of a deck match: tiles with a copy in it, and names of cards that are only on its list. */
export interface DeckFound { tiles: string[]; names: string[]; unknown: string[] }
export interface OwnedRow { id: string; o: number | null; p: number | null; name: string; local: string | null; type: string; sid: string; img: boolean; eur: number | null; flags: number }
export interface PrintInfo { p: number; o: number; name: string; setName: string; sid: string; rarity: string }

export interface PrintRow {
  p: number; sid: string; set: string; setName: string; cn: string; rarity: number; released: string; artist: string; flags: number; img: number;
  eur: number | null; eurFoil: number | null;
  /** Other languages this print exists in, with their own Scryfall id. */
  langs: { lang: string; sid: string; img: number }[];
}
export interface Card {
  o: number; oid: string; name: string; type: string; text: string; mana: string; pt: string; legal: string; gc: boolean;
  local: { lang: string; name: string; type: string; text: string }[];
  prints: PrintRow[]; tokens: { o: number; name: string; pt: string }[];
}
/** One line of the collection for statistics. */
export interface Line { id: string; o: number | null; p: number | null; name: string; local: string | null; type: string; colors: number; rarity: number; set: string; qty: number; free: number; eur: number | null }
export interface Browse { set?: string; tokens?: boolean; /** Every version on its own instead of one per card. */ each?: boolean; order?: Order<CatalogSort> }
export interface Found { /** Within a set: "set/number", several joined by "|" where one card stands for its versions. Tokens count from 1 again, so the number alone would be ambiguous. */ cns?: string[]; ids: number[]; prints: number[]; unknown: string[]; fuzzy: boolean }

const compare = (a: number, op: string, b: number) => (op === '=' ? a === b : op === '!=' ? a !== b : op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b);
const join = (c: Cond[]) => ({ sql: c.map((x) => x.sql).join(' AND '), args: c.flatMap((x) => x.args) });

export class Catalog {
  langs: string[] = [];
  private db: Database;
  private s: Sqlite3Static;
  private prices: { regular: Uint32Array; foil: Uint32Array } | null = null;

  constructor(s: Sqlite3Static, core: Uint8Array, patch?: CorePatch) {
    this.s = s;
    this.db = new s.oo1.DB();
    this.load('main', core, patch && ((db) => applyCore(db, patch)));
    // eur(print, finish); without a finish, whichever is cheaper.
    this.db.createFunction('eur', (_: number, p: unknown, finish: unknown) => (p === null ? null : this.price(Number(p), finish as string | null)), { arity: 2, deterministic: false });
    // SQLite itself knows capital letters only from A to Z, and no umlauts. Every name is folded once.
    const folded = new Map<string, string>();
    this.db.createFunction('fold', (_: number, x: unknown) => { if (typeof x !== 'string') return null; let y = folded.get(x); if (y === undefined) folded.set(x, y = fold(x).replace(/ \/\/ /g, ' ')); return y; }, { arity: 1, deterministic: true });
    this.db.exec(`ATTACH ':memory:' AS own;
      CREATE TABLE own.tile(i INTEGER PRIMARY KEY, id TEXT UNIQUE, p INTEGER, o INTEGER, lang TEXT, finish TEXT, qty INTEGER, added TEXT, name TEXT);
      CREATE TABLE own.stack(i INTEGER, loc TEXT, place TEXT, kind TEXT, code TEXT, cond TEXT, traits TEXT, qty INTEGER, planned INTEGER, k TEXT);
      CREATE INDEX own.stack_i ON stack(i);`);
  }

  /** With `ids`, the prices were sorted for another catalogue, see `packIds`. Prints that one no longer has are without a price. */
  setPrices(bytes: Uint8Array, ids?: Uint8Array) {
    const all = unpackPrices(bytes);
    if (!ids) { this.prices = all; return; }
    const at = unpackIds(ids), own = this.db.selectArrays('SELECT id, sid FROM main.print') as [number, string][], size = own.reduce((n, [p]) => Math.max(n, p), 0) + 1;
    const regular = new Uint32Array(size), foil = new Uint32Array(size);
    for (const [p, sid] of own) { const i = at.get(idKey(sid)); if (i !== undefined) { regular[p] = all.regular[i] ?? 0; foil[p] = all.foil[i] ?? 0; } }
    this.prices = { regular, foil };
  }

  /** Euro; null if Cardmarket has no price for this print in this finish. */
  price(p: number, finish: string | null): number | null {
    if (!this.prices) return null;
    const a = this.prices.regular[p] || 0, b = this.prices.foil[p] || 0;
    const c = finish === 'nonfoil' ? a : finish === 'foil' ? b : finish === 'etched' ? 0 : a && b ? Math.min(a, b) : a || b;
    return c ? c / 100 : null;
  }

  /** With `change`, there is some room behind the data. SQLite would otherwise double its size to make some, which phones do not have to spare. */
  private load(schema: string, bytes: Uint8Array, change?: (db: Db) => void) {
    const { wasm, capi } = this.s, size = bytes.length + (change ? 6 * 1024 * 1024 : 0);
    const p = wasm.alloc(size);
    wasm.heap8u().set(bytes, Number(p));
    this.db.checkRc(capi.sqlite3_deserialize(this.db.pointer!, schema, p, bytes.length, size, capi.SQLITE_DESERIALIZE_FREEONCLOSE | (change ? capi.SQLITE_DESERIALIZE_RESIZEABLE : capi.SQLITE_DESERIALIZE_READONLY)));
    if (!change) return;
    const known = new Map<string, PreparedStatement>(), get = (sql: string) => { let st = known.get(sql); if (!st) known.set(sql, st = this.db.prepare(sql)); return st; };
    this.db.exec('BEGIN');
    try {
      change({
        run: (sql, args) => { get(sql).bind(args).stepReset(); },
        all: (sql, args = []) => { const st = get(sql), out: (string | number | null)[][] = []; if (args.length) st.bind(args); while (st.step()) out.push(st.get([]) as (string | number | null)[]); st.reset(); return out; },
      });
      this.db.exec('COMMIT');
    } finally { for (const st of known.values()) st.finalize(); }
  }

  addLanguage(code: string, bytes: Uint8Array, patch?: LangPatch) {
    if (!/^[a-z]{2,3}$/.test(code)) throw new Error('language');
    this.db.exec(`ATTACH ':memory:' AS ${code}`);
    this.load(code, bytes, patch && ((db) => applyLang(db, code, patch)));
    this.langs.push(code);
  }

  close() { this.db.close(); }
  private all<T>(sql: string, args: Param[] = []): T[] { return this.db.selectObjects(sql, args) as T[]; }

  /** All hits as bare numbers; the list fetches what it shows. */
  search(text: string, prefer: string, o: Browse = {}): Found {
    const q = parse(text, this.langs);
    // Names have colons, too. What is no filter is looked for as a name before it is dropped.
    if (q.unknown.some((x) => /[:=<>]/.test(x))) { const loose = this.find(text, parse(text, this.langs, false, { loose: true }), prefer, o); if (loose.ids.length && !loose.fuzzy) return loose; }
    return this.find(text, q, prefer, o);
  }
  private find(text: string, q: Parsed, prefer: string, o: Browse): Found {
    const { set, tokens, each, order: { by: sort, desc } = orderBy(set ? 'number' : 'popular') } = o;
    const conds = [...q.card];
    if (tokens) conds.push({ sql: 'o.kind = 1', args: [] });
    else if (!q.kinds) conds.push({ sql: 'o.kind = 0', args: [] });
    // Tokens have a set code of their own, but nobody thinks of them as another set.
    if (set) q.print.push(tokens ? { sql: 'p.set_ IN (?, ?)', args: [set, `t${set}`] } : { sql: 'p.set_ = ?', args: [set] });
    // Of one set, or with every version on its own, what is not wanted is a matter of the print. Otherwise of the whole card.
    const single = each || q.print.length > 0;
    if (single) q.print.push(...q.without.map((c) => ({ sql: `NOT (${c.sql})`, args: c.args }))); else conds.push(...this.without(q.without));
    const print = join(q.print);
    const lang = this.langs.includes(prefer) ? prefer : null;
    const n = fold(q.name).replace(/ \/\/ /g, ' '), like = n.replace(/[%_\\]/g, '\\$&');
    const names = ['o.name', ...this.langs.map((l) => `${l}c.name`)];
    const byName = `fold(${lang ? `ifnull(${lang}c.name, o.name)` : 'o.name'})`;
    const d = desc ? 'DESC' : 'ASC', number = byNumber('ASC');
    const orders: Record<CatalogSort, string> = {
      // Rank 1 is the most popular. Cards without a rank or a price come last either way.
      popular: `o.rank = 999999, o.rank ${desc ? 'ASC' : 'DESC'}, o.name`, name: `${byName} ${d}`, price: `eur(p.id, NULL) ${d} NULLS LAST, o.rank`,
      mv: `o.mv ${d}, o.rank`, new: `p.released ${d}, p.set_, ${number}`, number: `p.set_ ${d}, ${byNumber(d)}`, rarity: `p.rarity ${d}, o.rank`,
    };
    const joins = this.langs.map((l) => `LEFT JOIN ${l}.card ${l}c ON ${l}c.o = o.id`).join(' ');
    // Without conditions on the print, the choice was made when the catalogue was built.
    const pick = !print.sql ? (lang ? `ifnull((SELECT b.p FROM ${lang}.best b WHERE b.o = o.id), o.best)` : 'o.best') : `(SELECT p.id FROM main.print p ${lang ? `LEFT JOIN ${lang}.lprint l ON l.p = p.id AND l.img > 0` : ''}
      WHERE p.o = o.id AND ${print.sql} ORDER BY ${lang ? 'l.p IS NULL,' : ''} p.ord LIMIT 1)`;
    // Within a set, a card standing for its versions says how many there are.
    const all = set && !each ? `(SELECT group_concat(p.set_ || '/' || p.cn, '|') FROM main.print p WHERE p.o = o.id AND ${print.sql})` : "p.set_ || '/' || p.cn";
    const run = (where: Cond[], order: string, orderArgs: Param[] = []) => {
      const w = join(where);
      const rows = this.db.selectArrays(each
        ? `SELECT o.id, p.id, ${all} FROM main.print p JOIN main.oracle o ON o.id = p.o ${joins} WHERE ${[w.sql, print.sql].filter(Boolean).join(' AND ')} ORDER BY ${order}`
        : `SELECT o.id, p.id, ${all} FROM main.oracle o JOIN main.print p ON p.id = ${pick} ${joins} WHERE ${w.sql} ORDER BY ${order}`,
        [...(each ? [...w.args, ...print.args] : [...(set ? print.args : []), ...print.args, ...w.args]), ...orderArgs]) as [number, number, string][];
      return { ids: rows.map((x) => x[0]), prints: rows.map((x) => x[1]), ...(set ? { cns: rows.map((x) => x[2]) } : {}) };
    };
    const order = n
      ? [`(${names.map((x) => `fold(${x}) IS ?`).join(' OR ')}) DESC`, `(${names.map((x) => `ifnull(fold(${x}) LIKE ? ESCAPE '\\',0)`).join(' OR ')}) DESC`, orders[sort]].join(', ')
      : orders[sort];
    const hits = run(conds, order, n ? [...names.map(() => n), ...names.map(() => `${like}%`)] : []);
    if (hits.ids.length || !n || q.name.length < 3) return { ...hits, unknown: q.unknown, fuzzy: false };

    // Nothing found: maybe a slip of the finger. Every other filter still applies.
    const near = this.near(q.name, 40);
    if (!near.length) return { ids: [], prints: [], unknown: q.unknown, fuzzy: false };
    const rest = parse(text, this.langs, false, { names: false }), place = new Map(near.map((x, i) => [x.o, i]));
    const allowed = run([...rest.card, ...(single ? [] : this.without(rest.without)), { sql: q.kinds || tokens ? '1' : 'o.kind = 0', args: [] }, { sql: `o.id IN (${near.map((x) => x.o).join(',')})`, args: [] }], 'o.id');
    const at = allowed.ids.map((id, i) => ({ id, i })).sort((a, b) => place.get(a.id)! - place.get(b.id)! || a.i - b.i);
    return { ids: at.map((x) => x.id), prints: at.map((x) => allowed.prints[x.i]!), ...(allowed.cns ? { cns: at.map((x) => allowed.cns![x.i]!) } : {}), unknown: q.unknown, fuzzy: at.length > 0 };
  }

  private without = (l: Cond[]): Cond[] => l.map((c) => ({ sql: `NOT EXISTS (SELECT 1 FROM main.print p WHERE p.o = o.id AND ${c.sql})`, args: c.args }));

  /** Names in any installed language that look like the given one, closest first. */
  near(name: string, limit = 10): { o: number; name: string; lang: string; off: number }[] {
    // Longer than any card is called. It would take ages and find nothing.
    if (name.length > 160) return [];
    const match = trigrams(name);
    if (!match) return [];
    const best = new Map<number, { o: number; name: string; lang: string; off: number }>();
    for (const d of ['main', ...this.langs]) {
      const rows = this.all<{ o: number; name: string; kind: number }>(
        `SELECT t.o, c.name, k.kind FROM (SELECT rowid o FROM ${d}.tri WHERE tri MATCH ? ORDER BY rank LIMIT 150) t JOIN ${d === 'main' ? 'main.oracle c ON c.id' : `${d}.card c ON c.o`} = t.o JOIN main.oracle k ON k.id = t.o`, [match]);
      for (const r of rows) {
        // Art cards and other oddities carry the names of real cards and are hardly ever meant.
        const off = Math.min(...[r.name, ...r.name.split(' // ')].map((x) => dissimilar(name, x))) + (r.kind === 2 ? 0.02 : 0);
        if (off <= 0.4 && off < (best.get(r.o)?.off ?? 1)) best.set(r.o, { ...r, lang: d === 'main' ? 'en' : d, off });
      }
    }
    return [...best.values()].sort((a, b) => a.off - b.off).slice(0, limit);
  }

  rows(ids: number[], prints: number[], prefer: string): Row[] {
    const l = this.langs.includes(prefer) ? prefer : null;
    const st = this.db.prepare(`SELECT o.id o, o.name, ${l ? 'c.name' : 'NULL'} local, o.type, ${l ? 'c.type' : 'NULL'} localType, o.mana, p.id p, p.set_ "set", p.cn,
      ${l ? 'CASE WHEN l.img > 0 THEN l.sid ELSE p.sid END' : 'p.sid'} sid, ${l ? `CASE WHEN l.img > 0 THEN '${l}' ELSE 'en' END` : "'en'"} lang,
      (p.img > 0 ${l ? 'OR ifnull(l.img,0) > 0' : ''}) img, p.flags, eur(p.id, NULL) eur, CASE WHEN eur(p.id, NULL) IS NULL THEN (SELECT min(eur(x.id, NULL)) FROM main.print x WHERE x.o = o.id) END "eurAny"
      FROM main.oracle o JOIN main.print p ON p.id = ? ${l ? `LEFT JOIN ${l}.card c ON c.o = o.id LEFT JOIN ${l}.lprint l ON l.p = p.id` : ''} WHERE o.id = ?`);
    try {
      return ids.flatMap((id, i) => {
        st.bind([prints[i]!, id]);
        const r = st.step() ? (st.get({}) as unknown as Row) : null;
        st.reset();
        return r ? [{ ...r, img: !!r.img }] : [];
      });
    } finally { st.finalize(); }
  }

  card(o: number): Card | null {
    const c = this.all<Omit<Card, 'local' | 'prints' | 'tokens'>>('SELECT id o, oid, name, type, text, mana, pt, legal, gc FROM main.oracle WHERE id = ?', [o])[0];
    if (!c) return null;
    const prints = this.all<Omit<PrintRow, 'langs' | 'eur' | 'eurFoil'>>(`SELECT p.id p, p.sid, p.set_ "set", s.name setName, p.cn, p.rarity, p.released, p.artist, p.flags, p.img
      FROM main.print p JOIN main.sets s ON s.code = p.set_ WHERE p.o = ? ORDER BY p.released DESC, p.set_, length(p.cn), p.cn`, [o]);
    const more = new Map<number, PrintRow['langs']>();
    for (const l of this.langs) {
      for (const x of this.all<{ p: number; sid: string; img: number }>(`SELECT l.p, l.sid, l.img FROM ${l}.lprint l JOIN main.print p ON p.id = l.p WHERE p.o = ?`, [o])) {
        more.set(x.p, [...(more.get(x.p) ?? []), { lang: l, sid: x.sid, img: x.img }]);
      }
    }
    return {
      ...c, gc: !!c.gc,
      local: this.langs.flatMap((lang) => this.all<{ name: string; type: string; text: string }>(`SELECT name, type, text FROM ${lang}.card WHERE o = ?`, [o]).map((x) => ({ lang, ...x }))),
      prints: prints.map((p) => ({ ...p, eur: this.price(p.p, 'nonfoil'), eurFoil: this.price(p.p, 'foil'), langs: more.get(p.p) ?? [] })),
      tokens: this.all('SELECT t.id o, t.name, t.pt FROM main.makes m JOIN main.oracle t ON t.id = m.token WHERE m.o = ? ORDER BY t.name', [o]),
    };
  }

  /* ---------- the user's own cards ---------- */

  /** Print row of a set and number. Upper and lower case differ between apps. */
  private print(set: string, cn: string): { p: number; o: number } | null {
    return this.all<{ p: number; o: number }>('SELECT id p, o FROM main.print WHERE set_ = ? AND cn = ? COLLATE NOCASE', [set, cn])[0] ?? null;
  }

  setOwned(tiles: OwnedTile[]) {
    this.db.exec('BEGIN; DELETE FROM own.tile; DELETE FROM own.stack;');
    const find = this.db.prepare('SELECT id, o FROM main.print WHERE set_ = ? AND cn = ?');
    const tile = this.db.prepare('INSERT INTO own.tile VALUES(?,?,?,?,?,?,?,?,?)');
    const stack = this.db.prepare('INSERT INTO own.stack VALUES(?,?,?,?,?,?,?,?,?,?)');
    try {
      tiles.forEach((t, i) => {
        find.bind([t.set, t.cn]);
        const [p, o] = find.step() ? (find.get([]) as [number, number]) : [null, null];
        find.reset();
        tile.bind([i, t.id, p, o, t.lang, t.finish, t.qty, t.added, t.name ?? null]).stepReset();
        for (const x of t.stacks) stack.bind([i, x.loc, fold(x.place), x.kind, x.code.toLowerCase(), x.cond, x.traits, x.qty, x.planned, x.key ?? '']).stepReset();
      });
    } finally { for (const st of [find, tile, stack]) st.finalize(); this.db.exec('COMMIT'); }
  }

  /** `place` narrows to one location; its copies alone then count. */
  searchOwned(text: string, place: string | null, { by: sort, desc }: Order<Sort>, prefer: string, group = false): OwnedFound {
    const q = parse(text, this.langs, true);
    // One pile has to meet all that is asked of piles, and only such piles count.
    const mine = join([{ sql: 'y.i = x.i', args: [] }, ...(place ? [{ sql: 'y.loc = ?', args: [place] }] : []), ...q.stack]), some = !!place || q.stack.length > 0;
    const qty = some ? `(SELECT sum(y.qty) FROM own.stack y WHERE ${mine.sql})` : 'x.qty';
    const n = fold(q.name);
    // Sorted by the name that is shown, which is that of the card at hand.
    const local = `CASE x.lang ${this.langs.map((l) => `WHEN '${l}' THEN ifnull(${l}c.name, o.name)`).join(' ')} WHEN '' THEN o.name ELSE ifnull(o.name, x.name) END`;
    const d = desc ? 'DESC' : 'ASC';
    const order: Record<Sort, string> = {
      added: `x.added ${d}, x.i`, name: `fold(${local}) ${d}, p.set_`, value: `eur(p.id, x.finish) ${d} NULLS LAST, x.i`, qty: `n ${d}, x.i`,
      set: `s.released ${d} NULLS LAST, p.set_, ${byNumber('ASC')}`, number: `p.set_ ${d} NULLS LAST, ${byNumber(d)}`,
    };
    const run = (conds: Cond[], first = '', firstArgs: Param[] = []) => {
      const w = join(some ? [...conds, { sql: `EXISTS (SELECT 1 FROM own.stack y WHERE ${mine.sql})`, args: mine.args }] : conds);
      return this.db.selectArrays(`SELECT x.id, ${qty} n, eur(p.id, x.finish), (SELECT ifnull(sum(y.qty),0) FROM own.stack y WHERE ${mine.sql} AND y.traits LIKE '%proxy%'), x.o, x.lang = ?, p.ord FROM own.tile x LEFT JOIN main.print p ON p.id = x.p LEFT JOIN main.oracle o ON o.id = x.o
        LEFT JOIN main.sets s ON s.code = p.set_ ${this.langs.map((l) => `LEFT JOIN ${l}.card ${l}c ON ${l}c.o = x.o`).join(' ')}
        ${w.sql && `WHERE ${w.sql}`} ORDER BY ${first} ${order[sort]}`, [...(some ? mine.args : []), ...mine.args, prefer, ...w.args, ...firstArgs]) as [string, number, number | null, number, number | null, number, number | null][];
    };
    const names = ['o.name', ...this.langs.map((l) => `${l}c.name`)];
    const conds = [...q.card, ...q.without.map((c) => ({ sql: `NOT (${c.sql})`, args: c.args }))];
    let hits = run(conds, n ? `(${names.map((x) => `ifnull(fold(${x}) LIKE ? ESCAPE '\\',0)`).join(' OR ')}) DESC,` : '', n ? names.map(() => `${n.replace(/[%_\\]/g, '\\$&')}%`) : []);
    if (!hits.length && q.name.length > 2) {
      const near = this.near(q.name, 60);
      if (near.length) hits = run([...parse(text, this.langs, true, { names: false }).card, { sql: `x.o IN (${near.map((x) => x.o).join(',')})`, args: [] }]);
    }
    if (q.qty.length) {
      // With all versions of a card on one pile, that pile is counted.
      const sums = new Map<string, number>(), key = (h: (typeof hits)[number]) => (group && h[4] !== null ? `o${h[4]}` : h[0]);
      for (const h of hits) sums.set(key(h), (sums.get(key(h)) ?? 0) + h[1]);
      hits = hits.filter((h) => q.qty.every((c) => compare(sums.get(key(h))!, c.op, c.n) !== c.neg));
    }
    const found = new Set(q.stack.length ? hits.map((h) => h[0]) : []);
    const piles = q.stack.length ? (this.db.selectArrays(`SELECT x.id, y.k FROM own.tile x JOIN own.stack y ON y.i = x.i WHERE ${mine.sql}`, mine.args) as [string, string][]).flatMap(([id, k]) => (found.has(id) ? [k] : [])) : null;
    let cards = 0, value = 0;
    // Proxies are cards, but worth nothing.
    for (const [, k, eur, proxies] of hits) { cards += k; value += Math.max(0, k - proxies) * (eur ?? 0); }
    if (!group) return { tiles: hits.map((x) => x[0]), groups: null, unknown: q.unknown, cards, value, piles };

    const by = new Map<string, typeof hits>();
    for (const h of hits) { const id = h[4] === null ? h[0] : `name|${h[4]}`; const g = by.get(id); if (g) g.push(h); else by.set(id, [h]); }
    const sum = (g: typeof hits) => g.reduce((k, h) => k + h[1], 0);
    // Groups stand where their first card stood; only the number of copies has to be added up first.
    const entries = sort === 'qty' ? [...by].sort((a, b) => (desc ? 1 : -1) * (sum(b[1]) - sum(a[1]))) : [...by];
    const groups: NonNullable<OwnedFound['groups']> = {};
    for (const [id, g] of entries) {
      const eur = g.map((h) => h[2]).filter((x) => x !== null);
      // The picture must not change with every copy added, so it depends on language and printing alone.
      const shown = [...g].sort((a, b) => b[5] - a[5] || (a[6] ?? 1e9) - (b[6] ?? 1e9) || (a[0] < b[0] ? -1 : 1));
      groups[id] = { tiles: shown.map((h) => h[0]), low: eur.length ? Math.min(...eur) : null, high: eur.length ? Math.max(...eur) : null };
    }
    return { tiles: entries.map(([id]) => id), groups, unknown: q.unknown, cards, value, piles };
  }

  /** Cards of a deck that match. Copies lying in it are looked at as they are; for cards that are not there, by name in `away`, any printing will do. */
  searchDeck(text: string, place: string, away: string[]): DeckFound {
    const own = parse(text, this.langs, true), ids = this.exactly(away), at = new Map(away.flatMap((n): [number, string][] => { const o = ids(n); return o === null ? [] : [[o, n]]; }));
    const run = (words: string, near?: number[]) => {
      const m = parse(words, this.langs, true, { names: !near }), here = join([{ sql: 'y.i = x.i AND y.loc = ?', args: [place] }, ...m.stack]);
      const mine = join([...m.card, ...m.without.map((c) => ({ sql: `NOT (${c.sql})`, args: c.args })), { sql: `EXISTS (SELECT 1 FROM own.stack y WHERE ${here.sql})`, args: here.args }, ...m.qty.map((c) => ({ sql: `${c.neg ? 'NOT ' : ''}((SELECT sum(y.qty) FROM own.stack y WHERE ${here.sql}) ${c.op} ?)`, args: [...here.args, c.n] })), ...(near ? [{ sql: `x.o IN (${near.join()})`, args: [] }] : [])]);
      const tiles = this.db.selectValues(`SELECT x.id FROM own.tile x LEFT JOIN main.print p ON p.id = x.p LEFT JOIN main.oracle o ON o.id = x.o WHERE ${mine.sql}`, mine.args.length ? mine.args : undefined) as string[];
      const some = asksCopies(words) ? [] : [...at.keys()].filter((o) => !near || near.includes(o));
      if (!some.length) return { tiles, names: [] };
      const q = parse(words, this.langs, false, { names: !near }), print = join(q.print), card = join([...q.card, ...this.without(q.without), { sql: `o.id IN (${some.join()})`, args: [] }, ...(print.sql ? [{ sql: `EXISTS (SELECT 1 FROM main.print p WHERE p.o = o.id AND ${print.sql})`, args: print.args }] : [])]);
      return { tiles, names: (this.db.selectValues(`SELECT o.id FROM main.oracle o WHERE ${card.sql}`, card.args.length ? card.args : undefined) as number[]).map((o) => at.get(o)!) };
    };
    let hits = run(text);
    if (!hits.tiles.length && !hits.names.length && own.name.length > 2) {
      const near = this.near(own.name, 60);
      if (near.length) hits = run(text, near.map((x) => x.o));
    }
    return { ...hits, unknown: own.unknown };
  }

  /** Names and pictures in the language of the actual card, not of the interface. */
  ownedRows(ids: string[]): (OwnedRow | null)[] {
    if (!ids.length) return [];
    const list = ids.map(() => '?').join(',');
    const base = new Map(this.all<Omit<OwnedRow, 'img'> & { img: number; lang: string }>(`SELECT x.id, x.o, x.p, x.lang, ifnull(o.name, ifnull(x.name, '?')) name, NULL local, ifnull(o.type,'') type, ifnull(p.sid,'') sid, ifnull(p.img,0) img, eur(p.id, x.finish) eur, ifnull(p.flags,0) flags
      FROM own.tile x LEFT JOIN main.print p ON p.id = x.p LEFT JOIN main.oracle o ON o.id = x.o WHERE x.id IN (${list})`, ids).map((r) => [r.id, r]));
    for (const l of this.langs) {
      for (const r of this.all<{ id: string; name: string | null; type: string | null; sid: string | null; img: number | null }>(`SELECT x.id, c.name, c.type, l.sid, l.img FROM own.tile x LEFT JOIN ${l}.card c ON c.o = x.o LEFT JOIN ${l}.lprint l ON l.p = x.p
        WHERE x.lang = '${l}' AND x.id IN (${list})`, ids)) {
        const b = base.get(r.id)!;
        b.local = r.name;
        if (r.type) b.type = r.type;
        if (r.img) { b.sid = r.sid!; b.img = r.img; }
      }
    }
    return ids.map((id) => { const b = base.get(id); if (!b) return null; const { lang: _, ...row } = b; return { ...row, img: row.img > 0 }; });
  }

  private named = new Map<string, number | null>();
  /** Cards by their exact name; a token only if nothing else is called that. There is no index for names, so every search reads the whole catalogue: once for all names, not once for each. */
  private exactly(names: string[]): (name: string) => number | null {
    const open = [...new Set(names)].filter((n) => !this.named.has(n));
    for (let i = 0; i < open.length; i += 500) {
      const some = open.slice(i, i + 500);
      for (const n of some) this.named.set(n, null);
      for (const [name, o] of this.db.selectArrays(`SELECT name, id FROM main.oracle WHERE name IN (${some.map(() => '?').join()}) ORDER BY kind DESC, id DESC`, some) as [string, number][]) this.named.set(name, o);
    }
    return (n) => this.named.get(n) ?? null;
  }

  /** What a deck needs to know about its cards. */
  facts(names: string[], prefer: string): Facts[] {
    const l = this.langs.includes(prefer) ? prefer : null;
    const st = this.db.prepare(`SELECT o.id o, o.name, o.type, o.text, o.kw, o.mana, o.mv, o.ci, o.colors, o.legal, o.gc, o.commander, ${l ? 'c.name' : 'NULL'} local, ${l ? 'c.type' : 'NULL'} localType,
      ${l ? 'ifnull(b.p, o.best)' : 'o.best'} p FROM main.oracle o ${l ? `LEFT JOIN ${l}.card c ON c.o = o.id LEFT JOIN ${l}.best b ON b.o = o.id` : ''} WHERE o.id = ? AND o.kind < 2`);
    try {
      const id = this.exactly(names), found = names.flatMap((name): Facts[] => {
        st.bind([id(name)]);
        const r = st.step() ? (st.get({}) as unknown as { o: number; name: string; type: string; text: string; kw: string; mana: string; mv: number; ci: number; colors: number; legal: string; gc: number; commander: number; local: string | null; localType: string | null; p: number }) : null;
        st.reset();
        if (!r) return [];
        const eur = (this.db.selectValues('SELECT id FROM main.print WHERE o = ?', [r.o]) as number[]).map((p) => this.price(p, null)).filter((x) => x !== null);
        const some = /A deck can have up to (\w+) cards named/.exec(r.text)?.[1];
        return [{
          name: r.name, local: r.local, type: r.type, localType: r.localType, mana: r.mana, mv: r.mv, ci: r.ci, colors: r.colors, roles: rolesOf(r), legal: r.legal, gc: !!r.gc, leads: !!r.commander,
          partner: sharing(r.type, r.text), changeling: /\bchangeling\b/i.test(r.kw), denies: deniesLands(r.text), turns: givesTurns(r.text),
          limit: /A deck can have any number of cards named/.test(r.text) ? Infinity : some ? ({ seven: 7, nine: 9 }[some] ?? 1) : 1,
          o: r.o, p: r.p, sid: '', eur: eur.length ? Math.min(...eur) : null,
          tokens: this.all('SELECT t.name, t.pt FROM main.makes m JOIN main.oracle t ON t.id = m.token WHERE m.o = ? ORDER BY t.name', [r.o]),
        }];
      });
      // All pictures with one statement instead of preparing one for each card.
      const sids = new Map(this.rows(found.map((x) => x.o), found.map((x) => x.p), prefer).map((r) => [r.o, r.sid]));
      return found.map((x) => ({ ...x, sid: sids.get(x.o) ?? '' }));
    } finally { st.finalize(); }
  }

  /** For exports. */
  printInfo(prints: [set: string, cn: string][]): (PrintInfo | null)[] {
    const st = this.db.prepare('SELECT p.id p, p.o, o.name, s.name setName, p.sid, p.rarity FROM main.print p JOIN main.oracle o ON o.id = p.o JOIN main.sets s ON s.code = p.set_ WHERE p.set_ = ? AND p.cn = ?');
    try {
      return prints.map(([set, cn]) => {
        st.bind([set, cn]);
        const r = st.step() ? (st.get({}) as unknown as PrintInfo & { rarity: number }) : null;
        st.reset();
        return r && { ...r, rarity: RARITIES[r.rarity] ?? '' };
      });
    } finally { st.finalize(); }
  }

  /** Finds the prints a list means, from the surest sign to the vaguest. */
  resolve(rows: Lookup[]): Resolved[] {
    const cache = new Map<string, Resolved>();
    return rows.map((r) => {
      const k = JSON.stringify([r.sid, r.set, r.setName, r.cn, r.name, r.finish]);
      let x = cache.get(k);
      if (!x) cache.set(k, x = this.resolveOne(r));
      return x;
    });
  }

  private match(ids: number[]): Match[] {
    if (!ids.length) return [];
    return this.all<Match & { flags: number }>(`SELECT p.set_ "set", p.cn, o.name, s.name setName, p.released, p.flags & 7 finishes FROM main.print p JOIN main.oracle o ON o.id = p.o JOIN main.sets s ON s.code = p.set_
      WHERE p.id IN (${ids.join(',')}) ORDER BY p.ord, p.id`);
  }

  private resolveOne(r: Lookup): Resolved {
    const sure = (p: number, problem: Resolved['problem'] = null, lang?: string): Resolved => {
      const m = this.match([p])[0]!;
      const lacks = !(m.finishes & FLAG[r.finish]);
      return { match: m, problem: problem ?? (lacks ? 'finish' : null), options: [m], ...(lang ? { lang } : {}) };
    };
    // 1. The id. Many exports give the English one for every language, so it never decides the language.
    if (r.sid) {
      for (const [db, sql] of [['main', 'SELECT id p FROM main.print WHERE sid = ?'], ...this.langs.map((l) => [l, `SELECT p FROM ${l}.lprint WHERE sid = ?`])] as const) {
        const hit = this.all<{ p: number }>(sql, [r.sid])[0];
        if (hit) return sure(hit.p, null, r.lang || db === 'main' ? undefined : db);
      }
    }
    // The List goes by two codes, and some columns called "expansion" hold the code after all.
    const set = (r.set === 'plist' ? 'plst' : r.set) || (r.setName ? this.all<{ code: string }>('SELECT code FROM main.sets WHERE name = ?1 COLLATE NOCASE OR code = lower(?1) LIMIT 1', [r.setName])[0]?.code ?? '' : '');
    // Shops write the version behind the name: "(Borderless)", "Token". What follows a dash may be a remark, but the whole comes first.
    const bare = r.name.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+Token$/i, '').trim() || r.name;
    let exact = this.byName(r.name), name = r.name;
    if (!exact.length && bare !== r.name) { exact = this.byName(bare); name = bare; if (/\sToken\b/i.test(r.name)) exact.sort((a, b) => Number(b.kind === 1) - Number(a.kind === 1)); }
    if (!exact.length && r.short) { exact = this.byName(r.short); if (exact.length) name = r.short; }
    // 2. Set and number, as long as the name does not contradict.
    if (set && r.cn) {
      const hit = this.print(set, r.cn);
      if (hit && (!r.name || exact.some((x) => x.o === hit.o))) return sure(hit.p, null, exact.find((x) => x.o === hit.o)?.lang);
      // A name nobody knows says less than set and number, unless it is that of another card.
      if (hit && !exact.length) return sure(hit.p, 'spelling');
    }
    // 3. The name, first within the set.
    const of = (cards: { o: number; lang: string }[], problem: Resolved['problem']): Resolved | null => {
      if (!cards.length) return null;
      const o = cards.map((x) => x.o).join(',');
      let ids = set ? this.all<{ id: number }>(`SELECT id FROM main.print WHERE o IN (${o}) AND set_ = ?`, [set]) : [];
      const inSet = ids.length > 0;
      if (!inSet) ids = this.all<{ id: number }>(`SELECT id FROM main.print WHERE o IN (${o})`);
      const options = this.match(ids.map((x) => x.id)).sort((a, b) => Number(!(a.finishes & FLAG[r.finish])) - Number(!(b.finishes & FLAG[r.finish])));
      const clear = options.length === 1 && (inSet || !set);
      return { match: options[0]!, problem: clear ? problem : problem === 'spelling' && options.length === 1 ? problem : 'several', options: options.slice(0, 200), ...(cards[0]!.lang !== 'en' ? { lang: cards[0]!.lang } : {}) };
    };
    const like = exact.length ? [] : this.near(name, 1), found = of(exact.slice(0, 1), null) ?? of(like, 'spelling');
    return (found && like.length ? { ...found, guessed: true } : found) ?? { match: null, problem: 'missing', options: [] };
  }

  /** Exact names in any language, also just the front of a double-faced card. */
  private byName(name: string): { o: number; lang: string; kind: number }[] {
    const words = (name.match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
    if (!words) return [];
    const n = fold(name);
    return ['main', ...this.langs].flatMap((d) =>
      this.all<{ o: number; name: string; kind: number }>(`SELECT o.id o, ${d === 'main' ? 'o.name' : 'c.name'} name, o.kind FROM main.oracle o ${d === 'main' ? '' : `JOIN ${d}.card c ON c.o = o.id`} WHERE o.id IN (SELECT rowid FROM ${d}.fts WHERE fts MATCH ?) ORDER BY o.kind, o.rank`, [`name : "${words}"`])
        .filter((x) => fold(x.name) === n || fold(x.name.split(' // ')[0]!) === n || fold(x.name.replace(' // ', '/')) === n).map((x) => ({ o: x.o, lang: d === 'main' ? 'en' : d, kind: x.kind }))).sort((a, b) => a.kind - b.kind);
  }

  /** Card of every look, in the order of the scanner's file. */
  lookCards(): Int32Array { return Int32Array.from(this.db.selectValues('SELECT o FROM main.look ORDER BY id') as number[]); }

  /** The same with one number per name. An art card shows the picture of the card it is named after, and the two must not stand in each other's way. */
  lookNames(): Int32Array {
    const ids = new Map<string, number>();
    return Int32Array.from(this.db.selectValues('SELECT c.name FROM main.look l JOIN main.oracle c ON c.id = l.o ORDER BY l.id') as string[], (n) => {
      const [a, b] = n.split(' // '), name = a === b ? a! : n;
      if (!ids.has(name)) ids.set(name, ids.size + 1);
      return ids.get(name)!;
    });
  }

  /** The prints that look alike, most ordinary first. The camera cannot decide between them. */
  look(id: number, prefer: string): { o: number; name: string; type: string; local: string | null; prints: PrintRow[]; others: number } | null {
    const o = this.db.selectValue('SELECT o FROM main.look WHERE id = ?', [id]) as number | undefined;
    if (!o) return null;
    const c = this.card(o)!;
    const rank = new Map((this.db.selectArrays('SELECT id, ord FROM main.print WHERE look = ?', [id]) as [number, number][]));
    const prints = c.prints.filter((p) => rank.has(p.p)).sort((a, b) => rank.get(a.p)! - rank.get(b.p)!);
    return { o, name: c.name, type: c.type, local: c.local.find((l) => l.lang === prefer)?.name ?? null, prints, others: c.prints.length - prints.length };
  }

  /** All printings of the card a print belongs to, those with the same picture first. */
  private counts: Map<string, number> | null = null;
  private sizes() { return (this.counts ??= new Map(this.db.selectArrays("SELECT set_, max(CAST(cn AS INTEGER)) FROM main.print WHERE cn NOT GLOB '*[^0-9]*' GROUP BY set_") as [string, number][])); }
  versions(set: string, cn: string, prefer: string): { o: number; name: string; local: string | null; prints: (PrintRow & { same: boolean; /** Cards in its set, as old cards print it. */ of: number })[] } | null {
    const at = this.print(set, cn);
    if (!at) return null;
    const c = this.card(at.o)!;
    const same = new Set(this.db.selectValues('SELECT id FROM main.print WHERE look = (SELECT look FROM main.print WHERE id = ?)', [at.p]) as number[]);
    same.add(at.p);
    const prints = c.prints.map((p) => ({ ...p, same: same.has(p.p), of: this.sizes().get(p.set) ?? 0 })).sort((a, b) => Number(b.same) - Number(a.same));
    return { o: at.o, name: c.name, local: c.local.find((l) => l.lang === prefer)?.name ?? null, prints };
  }

  /** What the deck doctor reads: the given cards, or everything in the collection that is legal somewhere. */
  infos(names: string[] | null, prefer: string): Info[] {
    const l = this.langs.includes(prefer) ? prefer : null;
    const free = `SELECT x.o, min(x.p) p, sum(CASE WHEN y.kind IN ('deck','lent') OR y.traits LIKE '%proxy%' THEN 0 ELSE max(0, y.qty - y.planned) END) free FROM own.tile x JOIN own.stack y ON y.i = x.i WHERE x.o IS NOT NULL GROUP BY x.o`;
    const sql = `SELECT o.id o, ifnull(f.p, o.best) p, o.name, ${l ? 'c.name' : 'NULL'} local, o.type, ${l ? 'c.type' : 'NULL'} "localType", o.text, o.kw, o.mana, o.mv, o.ci, substr(o.legal,1,1) legal, o.gc, o.commander leads, o.rank, ifnull(f.free,0) free
      FROM main.oracle o ${l ? `LEFT JOIN ${l}.card c ON c.o = o.id` : ''} ${names ? 'LEFT ' : ''}JOIN (${free}) f ON f.o = o.id WHERE o.kind < 2`;
    const id = names && this.exactly(names), ids = names?.flatMap((n) => id!(n) ?? []);
    let rows = this.all<Info>(ids ? `${sql} AND o.id IN (${ids.join(',')})` : sql);
    if (ids) { const at = new Map(rows.map((r) => [r.o, r])); rows = ids.flatMap((o) => at.get(o) ?? []); }
    return rows.map((r) => ({ ...r, gc: !!r.gc, leads: !!r.leads }));
  }
  /** Worked out here, because it takes seconds for a large collection and the page would stand still. */
  ideas(busy: string[], prefer: string): Idea[] { return ideas(this.infos(null, prefer), new Set(busy)); }
  /** For the wish list: the printing asked for, or else the cheapest one of the card. */
  offers(list: { name: string; set?: string; cn?: string }[], prefer: string): (Row & { owned: number })[] {
    const id = this.exactly(list.map((x) => x.name));
    return list.flatMap((x) => {
      const o = id(x.name);
      if (!o) return [];
      const exact = x.set && x.cn ? this.print(x.set, x.cn) : null;
      const p = exact?.o === o ? exact.p : (this.db.selectValue('SELECT p.id FROM main.print p WHERE p.o = ? ORDER BY eur(p.id, NULL) NULLS LAST, p.ord LIMIT 1', [o]) as number);
      const owned = this.db.selectValue('SELECT ifnull(sum(qty), 0) FROM own.tile WHERE o = ?', [o]) as number;
      return this.rows([o], [p], prefer).map((r) => ({ ...r, owned }));
    });
  }
  lines(prefer: string): Line[] {
    const l = this.langs.includes(prefer) ? prefer : null;
    return this.all(`SELECT x.id, x.o, x.p, ifnull(o.name, ifnull(x.name,'?')) name, ${l ? 'c.name' : 'NULL'} local, ifnull(o.type,'') type, ifnull(o.colors,0) colors, ifnull(p.rarity,0) rarity, ifnull(p.set_,'') "set", x.qty, eur(p.id, x.finish) eur,
      (SELECT ifnull(sum(CASE WHEN y.kind IN ('deck','lent') OR y.traits LIKE '%proxy%' THEN 0 ELSE max(0, y.qty - y.planned) END),0) FROM own.stack y WHERE y.i = x.i) free
      FROM own.tile x LEFT JOIN main.print p ON p.id = x.p LEFT JOIN main.oracle o ON o.id = x.o ${l ? `LEFT JOIN ${l}.card c ON c.o = x.o` : ''} WHERE x.qty > 0`);
  }

  /** Sets that hold cards, with how many printings. Token sets count towards the set they belong to. */
  setSizes(): { code: string; name: string; released: string; n: number; tokens: number }[] {
    const tokens = new Map(this.db.selectArrays("SELECT p.set_, count(*) FROM main.print p JOIN main.oracle o ON o.id = p.o WHERE o.kind = 1 GROUP BY p.set_") as [string, number][]);
    return this.all<{ code: string; name: string; released: string; n: number }>("SELECT s.code, s.name, s.released, count(*) n FROM main.print p JOIN main.oracle o ON o.id = p.o JOIN main.sets s ON s.code = p.set_ WHERE o.kind = 0 AND s.name NOT LIKE '% Tokens' GROUP BY s.code ORDER BY s.released DESC, s.name")
      .map((x) => ({ ...x, tokens: (tokens.get(`t${x.code}`) ?? 0) + (tokens.get(x.code) ?? 0) }));
  }
  sets(): { code: string; name: string; released: string }[] { return this.all('SELECT code, name, released FROM main.sets ORDER BY released DESC, name'); }
}
