/** Compares the catalogue that is online with one made today and writes down the difference, see src/data/patch.ts. */
import type { DatabaseSync } from 'node:sqlite';
import type { CorePatch, Db, LangPatch } from '../src/data/patch.ts';

type Cell = string | number | null;
export const asDb = (db: DatabaseSync): Db => {
  const known = new Map<string, ReturnType<DatabaseSync['prepare']>>(), get = (sql: string) => { let s = known.get(sql); if (!s) known.set(sql, s = db.prepare(sql)); return s; };
  return { run: (sql, args) => void get(sql).run(...args), all: (sql, args = []) => (get(sql).all(...args) as Record<string, Cell>[]).map((r) => Object.values(r)) };
};
const rows = (db: DatabaseSync, sql: string) => asDb(db).all(sql);
const same = (a: Cell[] | undefined, b: Cell[]) => !!a && a.every((x, i) => x === b[i]);
const ID = 0, SID = 1;
/** Columns of `oracle` and `print` that are compared on their own or not at all: popularity shifts every day and is only good for sorting. */
const O = { oid: 1, rank: 14, best: 16 }, P = { o: 2, set: 3, cn: 4, ord: 10, look: 11 };

/** Numbers of today's catalogue to those of the one online. */
export interface Numbers { o: Map<number, number>; p: Map<number, number> }

/** `before` is yesterday's patch, whose new cards keep their numbers. `lookSids` are the pictures behind the new looks, in their order. */
export function diffCore(base: DatabaseSync, today: DatabaseSync, before: CorePatch | null): { patch: CorePatch; numbers: Numbers; lookSids: string[] } {
  const patch: CorePatch = { oracle: [], print: [], sets: [], look: [], makes: [], ord: [], best: [], hashes: '' };
  const old = { o: rows(base, 'SELECT * FROM oracle ORDER BY id'), p: rows(base, 'SELECT * FROM print ORDER BY id'), l: rows(base, 'SELECT * FROM look ORDER BY id') };
  const now = { o: rows(today, 'SELECT * FROM oracle ORDER BY id'), p: rows(today, 'SELECT * FROM print ORDER BY id'), l: rows(today, 'SELECT * FROM look ORDER BY id') };
  const last = { o: old.o.at(-1)![ID] as number, p: old.p.at(-1)![ID] as number, l: old.l.at(-1)![ID] as number };
  const added = { o: (before?.oracle ?? []).filter((r) => (r[ID] as number) > last.o), p: (before?.print ?? []).filter((r) => (r[ID] as number) > last.p), l: before?.look ?? [] };
  const next = { o: Math.max(last.o, ...added.o.map((r) => r[ID] as number)), p: Math.max(last.p, ...added.p.map((r) => r[ID] as number)), l: Math.max(last.l, ...added.l.map((r) => r[ID] as number)) };

  const byOid = new Map([...old.o, ...added.o].map((r) => [r[O.oid], r])), bySid = new Map([...old.p, ...added.p].map((r) => [r[SID], r])), alive = new Set(now.p.map((r) => r[SID]));
  // Scryfall sometimes gives a printing a new id. Set and number tell that it is the same one.
  const byNumber = new Map([...old.p, ...added.p].filter((r) => !alive.has(r[SID]!)).map((r) => [`${r[P.set]}/${r[P.cn]}`, r]));
  const o = new Map<number, number>(), p = new Map<number, number>(), look = new Map<number, number>(), was = new Map<number, Cell[]>();
  for (const r of now.o) o.set(r[ID] as number, (byOid.get(r[O.oid]!)?.[ID] as number | undefined) ?? ++next.o);
  for (const r of now.p) { const x = bySid.get(r[SID]!) ?? byNumber.get(`${r[P.set]}/${r[P.cn]}`); if (x) was.set(r[ID] as number, x); p.set(r[ID] as number, (x?.[ID] as number | undefined) ?? ++next.p); }
  // A look is the same as before if a print shows it that did so before. Each old one is given away once.
  const members = new Map<number, number[]>(), taken = new Set<number>(), lookSids: string[] = [];
  for (const r of now.p) if (r[P.look] !== null) { const l = r[P.look] as number, m = members.get(l); if (m) m.push(r[ID] as number); else members.set(l, [r[ID] as number]); }
  const fresh: Cell[][] = [];
  for (const r of now.l) {
    const known = (members.get(r[ID] as number) ?? []).map((x) => was.get(x)?.[P.look] as number | null | undefined).find((x) => x && !taken.has(x));
    const id = known ?? ++next.l;
    taken.add(id);
    look.set(r[ID] as number, id);
    if (id > last.l) fresh.push([id, r[SID]!, o.get(r[2] as number)!]);
  }

  const oldO = new Map(old.o.map((r) => [r[ID], r])), oldP = new Map(old.p.map((r) => [r[ID], r])), oldSets = new Map(rows(base, 'SELECT * FROM sets').map((r) => [r[0], r]));
  for (const r of now.o) {
    const id = o.get(r[ID] as number)!, x = oldO.get(id), row = [...r];
    row[ID] = id;
    row[O.best] = p.get(r[O.best] as number) ?? 0;
    const calm = [...row];
    if (x) { calm[O.rank] = x[O.rank]!; calm[O.best] = x[O.best]!; }
    if (!same(x, calm)) patch.oracle.push(row);
    else if (x![O.best] !== row[O.best]) patch.best.push([id, row[O.best] as number]);
  }
  for (const r of now.p) {
    const id = p.get(r[ID] as number)!, x = oldP.get(id), row = [...r];
    row[ID] = id;
    row[P.o] = o.get(r[P.o] as number)!;
    row[P.look] = r[P.look] === null ? null : look.get(r[P.look] as number)!;
    const calm = [...row];
    if (x) calm[P.ord] = x[P.ord]!;
    if (!same(x, calm)) patch.print.push(row);
    else if (x![P.ord] !== row[P.ord]) patch.ord.push([id, row[P.ord] as number]);
  }
  for (const r of rows(today, 'SELECT * FROM sets')) if (!same(oldSets.get(r[0]!), r)) patch.sets.push(r);
  const makes = new Set(rows(base, 'SELECT o, token FROM makes').map((r) => r.join()));
  for (const [a, b] of rows(today, 'SELECT o, token FROM makes') as [number, number][]) { const r = [o.get(a)!, o.get(b)!]; if (!makes.has(r.join())) patch.makes.push(r); }
  // Whoever has scanned a card yesterday still has it, even if Scryfall has taken it out since.
  const keep = (list: Cell[][], from: Cell[][]) => { const has = new Set(list.map((r) => r[ID])); list.push(...from.filter((r) => !has.has(r[ID]!))); list.sort((a, b) => (a[ID] as number) - (b[ID] as number)); };
  keep(patch.oracle, added.o); keep(patch.print, added.p); keep(fresh, added.l);
  patch.look = fresh;
  lookSids.push(...fresh.map((r) => r[SID] as string));
  return { patch, numbers: { o, p }, lookSids };
}

export function diffLang(base: DatabaseSync, today: DatabaseSync, { o, p }: Numbers): LangPatch {
  const part = (table: string, change: (r: Cell[]) => Cell[]) => { const old = new Map(rows(base, `SELECT * FROM ${table}`).map((r) => [r[0], r])); return rows(today, `SELECT * FROM ${table}`).map(change).filter((r) => !same(old.get(r[0]!), r)); };
  return {
    card: part('card', (r) => [o.get(r[0] as number)!, ...r.slice(1)]),
    best: part('best', (r) => [o.get(r[0] as number)!, p.get(r[1] as number)!]),
    lprint: part('lprint', (r) => [p.get(r[0] as number)!, ...r.slice(1)]),
  };
}
export const isEmpty = (p: object) => Object.values(p).every((x: string | unknown[]) => !x.length);
