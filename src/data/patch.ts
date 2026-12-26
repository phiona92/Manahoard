/**
 * What has changed since a catalogue was built: new cards and printings, bans, corrections. Small enough to load every
 * day, while the catalogue itself weighs a hundred times as much. A patch always holds everything since its catalogue, so
 * only the latest counts, and what it adds keeps its number from one patch to the next.
 */
type Value = string | number | null;
type Row = Value[];
export interface CorePatch {
  /** Whole rows, new or changed, with the columns of the table. */ oracle: Row[]; print: Row[]; sets: Row[]; look: Row[]; makes: Row[];
  /** Print and its place among those of its card. */ ord: [number, number][];
  /** Card and the print that stands for it. */ best: [number, number][];
  /** Fingerprints of the new looks, in their order, as base64. */ hashes: string;
}
export interface LangPatch { card: Row[]; best: Row[]; lprint: Row[] }

/** The little that both databases have in common, the one that builds and the one in the browser. */
export interface Db { run(sql: string, args: Value[]): void; all(sql: string, args?: Value[]): Row[] }

const marks = (n: number) => Array(n).fill('?').join();
/** The search index keeps no text, so to forget a card it has to be told once more what it knew. */
function index(db: Db, schema: string, before: Row | undefined, row: Row) {
  const [id, name, type, text] = row as [number, string, string, string];
  if (before) {
    db.run(`INSERT INTO ${schema}.fts(fts, rowid, name, type, text) VALUES('delete',?,?,?,?)`, [id, ...before]);
    db.run(`INSERT INTO ${schema}.tri(tri, rowid, name) VALUES('delete',?,?)`, [id, before[0]!]);
  }
  db.run(`INSERT INTO ${schema}.fts(rowid, name, type, text) VALUES(?,?,?,?)`, [id, name, type, text]);
  db.run(`INSERT INTO ${schema}.tri(rowid, name) VALUES(?,?)`, [id, name]);
}

export function applyCore(db: Db, p: CorePatch) {
  for (const r of p.oracle) {
    const before = db.all('SELECT name, type, text FROM main.oracle WHERE id = ?', [r[0]!])[0];
    db.run(`INSERT OR REPLACE INTO main.oracle VALUES(${marks(r.length)})`, r);
    index(db, 'main', before, [r[0]!, r[2]!, r[3]!, r[4]!]);
  }
  for (const t of ['print', 'sets', 'look', 'makes'] as const) for (const r of p[t]) db.run(`INSERT OR REPLACE INTO main.${t} VALUES(${marks(r.length)})`, r);
  for (const [id, ord] of p.ord) db.run('UPDATE main.print SET ord = ? WHERE id = ?', [ord, id]);
  for (const [id, best] of p.best) db.run('UPDATE main.oracle SET best = ? WHERE id = ?', [best, id]);
}
export function applyLang(db: Db, schema: string, p: LangPatch) {
  for (const r of p.card) {
    const before = db.all(`SELECT name, type, text FROM ${schema}.card WHERE o = ?`, [r[0]!])[0];
    db.run(`INSERT OR REPLACE INTO ${schema}.card VALUES(${marks(r.length)})`, r);
    index(db, schema, before, r);
  }
  for (const t of ['best', 'lprint'] as const) for (const r of p[t]) db.run(`INSERT OR REPLACE INTO ${schema}.${t} VALUES(${marks(r.length)})`, r);
}
