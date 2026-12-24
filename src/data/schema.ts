/** The catalogue's tables. Shared by the pipeline that writes them and the tests that read them. */

/** Raise this when tables change; the app only opens files of its own version. */
export const SCHEMA = 2;

export const CORE_SQL = `
CREATE TABLE oracle(id INTEGER PRIMARY KEY, oid TEXT, name TEXT, type TEXT, text TEXT, mana TEXT, mv REAL,
  colors INTEGER, ci INTEGER, kw TEXT, legal TEXT, gc INTEGER, commander INTEGER, kind INTEGER, rank INTEGER, pt TEXT, best INTEGER);
CREATE TABLE print(id INTEGER PRIMARY KEY, sid TEXT, o INTEGER, set_ TEXT, cn TEXT, rarity INTEGER, released TEXT,
  artist TEXT, flags INTEGER, img INTEGER, ord INTEGER);
CREATE TABLE sets(code TEXT PRIMARY KEY, name TEXT, released TEXT);
CREATE TABLE makes(o INTEGER, token INTEGER, PRIMARY KEY(o, token)) WITHOUT ROWID;
CREATE VIRTUAL TABLE fts USING fts5(name, type, text, content='', tokenize='unicode61 remove_diacritics 2');
CREATE VIRTUAL TABLE tri USING fts5(name, content='', tokenize='trigram remove_diacritics 1');
`;
export const CORE_INDEX_SQL = `
CREATE INDEX print_o ON print(o, ord);
CREATE INDEX print_set ON print(set_, cn);
CREATE INDEX print_sid ON print(sid);
CREATE INDEX makes_token ON makes(token);
`;

/** One file per extra language. \`o\` and \`p\` point into the core file of the same build. */
export const LANG_SQL = `
CREATE TABLE card(o INTEGER PRIMARY KEY, name TEXT, type TEXT, text TEXT);
CREATE TABLE best(o INTEGER PRIMARY KEY, p INTEGER);
CREATE TABLE lprint(p INTEGER PRIMARY KEY, sid TEXT, img INTEGER);
CREATE VIRTUAL TABLE fts USING fts5(name, type, text, content='', tokenize='unicode61 remove_diacritics 2');
CREATE VIRTUAL TABLE tri USING fts5(name, content='', tokenize='trigram remove_diacritics 1');
`;
export const LANG_INDEX_SQL = 'CREATE INDEX lprint_sid ON lprint(sid);';

/** Bit per colour, in the usual order. */
export const COLORS = 'WUBRG';
export const colorMask = (letters: Iterable<string>) => {
  let m = 0;
  for (const l of letters) {
    const i = COLORS.indexOf(l.toUpperCase());
    if (i >= 0) m |= 1 << i;
  }
  return m;
};

export const FORMATS = ['commander', 'standard', 'pioneer', 'modern', 'legacy', 'vintage', 'pauper', 'brawl', 'oathbreaker', 'premodern'] as const;
export const RARITIES = ['common', 'uncommon', 'rare', 'mythic', 'special', 'bonus'] as const;

/** print.flags */
export const FLAG = { nonfoil: 1, foil: 2, etched: 4, promo: 8, fullart: 16, reserved: 32, backFace: 64 } as const;

export interface CatalogFile { name: string; size: number; sha256: string; lang?: string }
/** Prices change daily, cards do not. They are a file of their own, in the order of the core file's prints. */
export interface PriceFile extends CatalogFile { asOf: string }
export interface Manifest { schema: number; built: string; source: string; core: CatalogFile; langs: CatalogFile[]; prices: PriceFile }

/** Two runs of euro cents, regular then foil; 0 means unknown. */
export function packPrices(regular: Uint32Array, foil: Uint32Array): Uint8Array {
  const out = new Uint32Array(regular.length * 2);
  out.set(regular);
  out.set(foil, regular.length);
  return new Uint8Array(out.buffer);
}
export function unpackPrices(b: Uint8Array): { regular: Uint32Array; foil: Uint32Array } {
  const all = new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const n = all.length / 2;
  return { regular: all.subarray(0, n), foil: all.subarray(n) };
}
