/** Read access to the card catalogue. Runs inside the worker and, for tests, in Node. */
import type { Database, Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { dissimilar, parse, trigrams } from '../domain/query.ts';
import type { Cond, Param } from '../domain/query.ts';

export interface Row {
  o: number; name: string; local: string | null; type: string; localType: string | null; mana: string;
  p: number; sid: string; set: string; cn: string; lang: string;
  /** False if Scryfall has no picture at all. */
  img: boolean;
}
export interface PrintRow {
  p: number; sid: string; set: string; setName: string; cn: string; rarity: number; released: string; artist: string; flags: number; img: number;
  /** Other languages this print exists in, with their own Scryfall id. */
  langs: { lang: string; sid: string; img: number }[];
}
export interface Card {
  o: number; oid: string; name: string; type: string; text: string; mana: string; pt: string; legal: string; gc: boolean;
  local: { lang: string; name: string; type: string; text: string }[];
  prints: PrintRow[]; tokens: { o: number; name: string; pt: string }[];
}
export interface Found { ids: number[]; prints: number[]; unknown: string[]; fuzzy: boolean }

const join = (c: Cond[]) => ({ sql: c.map((x) => x.sql).join(' AND '), args: c.flatMap((x) => x.args) });

export class Catalog {
  langs: string[] = [];
  private db: Database;
  private s: Sqlite3Static;

  constructor(s: Sqlite3Static, core: Uint8Array) {
    this.s = s;
    this.db = new s.oo1.DB();
    this.load('main', core);
  }

  private load(schema: string, bytes: Uint8Array) {
    const { wasm, capi } = this.s;
    const p = wasm.alloc(bytes.length);
    wasm.heap8u().set(bytes, Number(p));
    this.db.checkRc(capi.sqlite3_deserialize(this.db.pointer!, schema, p, bytes.length, bytes.length, capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_READONLY));
  }

  addLanguage(code: string, bytes: Uint8Array) {
    if (!/^[a-z]{2,3}$/.test(code)) throw new Error('language');
    this.db.exec(`ATTACH ':memory:' AS ${code}`);
    this.load(code, bytes);
    this.langs.push(code);
  }

  close() { this.db.close(); }
  private all<T>(sql: string, args: Param[] = []): T[] { return this.db.selectObjects(sql, args) as T[]; }

  /** All hits as bare numbers; the list fetches what it shows. */
  search(text: string, prefer: string): Found {
    const q = parse(text, this.langs);
    const conds = [...q.card];
    if (!q.kinds) conds.push({ sql: 'o.kind = 0', args: [] });
    const print = join(q.print);
    const lang = this.langs.includes(prefer) ? prefer : null;
    // Without conditions on the print, the choice was made when the catalogue was built.
    const pick = !print.sql ? (lang ? 'ifnull(b.p, o.best)' : 'o.best') : `(SELECT p.id FROM main.print p ${lang ? `LEFT JOIN ${lang}.lprint l ON l.p = p.id AND l.img > 0` : ''}
      WHERE p.o = o.id AND ${print.sql} ORDER BY ${lang ? 'l.p IS NULL,' : ''} p.ord LIMIT 1)`;
    const run = (where: Cond[], order: string, orderArgs: Param[] = []) => {
      const w = join(where);
      const rows = this.db.selectArrays(
        `SELECT o.id, ${pick} pid FROM main.oracle o ${this.langs.map((l) => `LEFT JOIN ${l}.card ${l}c ON ${l}c.o = o.id`).join(' ')} ${lang && !print.sql ? `LEFT JOIN ${lang}.best b ON b.o = o.id` : ''}
         WHERE ${w.sql} ${print.sql ? 'AND pid IS NOT NULL' : ''} ORDER BY ${order}`,
        [...print.args, ...w.args, ...orderArgs]) as [number, number][];
      return { ids: rows.map((x) => x[0]), prints: rows.map((x) => x[1]) };
    };
    const names = ['o.name', ...this.langs.map((l) => `${l}c.name`)];
    const n = q.name.toLowerCase();
    const like = n.replace(/[%_\\]/g, '\\$&');
    const order = n
      ? [`(${names.map((x) => `lower(${x}) IS ?`).join(' OR ')}) DESC`, `(${names.map((x) => `ifnull(${x} LIKE ? ESCAPE '\\',0)`).join(' OR ')}) DESC`, 'o.rank', 'o.name'].join(', ')
      : 'o.rank, o.name';
    const hits = run(conds, order, n ? [...names.map(() => n), ...names.map(() => `${like}%`)] : []);
    if (hits.ids.length || !n || q.name.length < 3) return { ...hits, unknown: q.unknown, fuzzy: false };

    // Nothing found: maybe a slip of the finger. Every other filter still applies.
    const near = this.near(q.name, 40);
    if (!near.length) return { ids: [], prints: [], unknown: q.unknown, fuzzy: false };
    const rest = parse(this.withoutNames(text), this.langs);
    const allowed = run([...rest.card, { sql: q.kinds ? '1' : 'o.kind = 0', args: [] }, { sql: `o.id IN (${near.map((x) => x.o).join(',')})`, args: [] }], 'o.id');
    const at = new Map(allowed.ids.map((id, i) => [id, allowed.prints[i]!]));
    const ids = near.map((x) => x.o).filter((id) => at.has(id));
    return { ids, prints: ids.map((id) => at.get(id)!), unknown: q.unknown, fuzzy: ids.length > 0 };
  }

  private withoutNames(text: string) {
    return (text.match(/-?[\p{L}]+(?::|<=|>=|!=|=|<|>)(?:"[^"]*"?|[^\s"]+)/gu) ?? []).join(' ');
  }

  /** Names in any installed language that look like the given one, closest first. */
  near(name: string, limit = 10): { o: number; name: string; lang: string; off: number }[] {
    const match = trigrams(name);
    if (!match) return [];
    const best = new Map<number, { o: number; name: string; lang: string; off: number }>();
    for (const d of ['main', ...this.langs]) {
      const rows = this.all<{ o: number; name: string }>(
        `SELECT t.o, c.name FROM (SELECT rowid o FROM ${d}.tri WHERE tri MATCH ? ORDER BY rank LIMIT 150) t JOIN ${d === 'main' ? 'main.oracle c ON c.id' : `${d}.card c ON c.o`} = t.o`, [match]);
      for (const r of rows) {
        const off = Math.min(...[r.name, ...r.name.split(' // ')].map((x) => dissimilar(name, x)));
        if (off <= 0.4 && off < (best.get(r.o)?.off ?? 1)) best.set(r.o, { ...r, lang: d === 'main' ? 'en' : d, off });
      }
    }
    return [...best.values()].sort((a, b) => a.off - b.off).slice(0, limit);
  }

  rows(ids: number[], prints: number[], prefer: string): Row[] {
    const l = this.langs.includes(prefer) ? prefer : null;
    const st = this.db.prepare(`SELECT o.id o, o.name, ${l ? 'c.name' : 'NULL'} local, o.type, ${l ? 'c.type' : 'NULL'} localType, o.mana, p.id p, p.set_ "set", p.cn,
      ${l ? 'CASE WHEN l.img > 0 THEN l.sid ELSE p.sid END' : 'p.sid'} sid, ${l ? `CASE WHEN l.img > 0 THEN '${l}' ELSE 'en' END` : "'en'"} lang,
      (p.img > 0 ${l ? 'OR ifnull(l.img,0) > 0' : ''}) img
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
    const prints = this.all<Omit<PrintRow, 'langs'>>(`SELECT p.id p, p.sid, p.set_ "set", s.name setName, p.cn, p.rarity, p.released, p.artist, p.flags, p.img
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
      prints: prints.map((p) => ({ ...p, langs: more.get(p.p) ?? [] })),
      tokens: this.all('SELECT t.id o, t.name, t.pt FROM main.makes m JOIN main.oracle t ON t.id = m.token WHERE m.o = ? ORDER BY t.name', [o]),
    };
  }

  sets(): { code: string; name: string; released: string }[] { return this.all('SELECT code, name, released FROM main.sets ORDER BY released DESC, name'); }
}
