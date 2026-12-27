/** The catalogue's tables. Shared by the pipeline that writes them and the tests that read them. */

/** Raise this when tables change; the app only opens files of its own version. */
export const SCHEMA = 5;

export const CORE_SQL = `
CREATE TABLE oracle(id INTEGER PRIMARY KEY, oid TEXT, name TEXT, type TEXT, text TEXT, mana TEXT, mv REAL,
  colors INTEGER, ci INTEGER, kw TEXT, legal TEXT, gc INTEGER, commander INTEGER, kind INTEGER, rank INTEGER, pt TEXT, best INTEGER);
CREATE TABLE print(id INTEGER PRIMARY KEY, sid TEXT, o INTEGER, set_ TEXT, cn TEXT, rarity INTEGER, released TEXT,
  artist TEXT, flags INTEGER, img INTEGER, ord INTEGER, look INTEGER);
CREATE TABLE look(id INTEGER PRIMARY KEY, sid TEXT, o INTEGER);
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
CREATE INDEX print_look ON print(look);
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
export const FLAG = { nonfoil: 1, foil: 2, etched: 4, promo: 8, fullart: 16, reserved: 32, backFace: 64,
  // What sets a version apart from the plain one in the booster.
  borderless: 128, showcase: 256, extended: 512, retro: 1024, specialFoil: 2048, serialized: 4096, chase: 8192, other: 16384 } as const;
/** Versions by how much they stand out, the rarest first. */
export const STYLES = ['serialized', 'chase', 'specialFoil', 'borderless', 'showcase', 'extended', 'retro', 'fullart', 'other', 'promo'] as const;
export type Style = (typeof STYLES)[number];
export const SPECIAL = STYLES.reduce((n, s) => n | FLAG[s], 0);
export const stylesOf = (flags: number): Style[] => STYLES.filter((s) => flags & FLAG[s]);

export interface CatalogFile { name: string; size: number; sha256: string; lang?: string }
/** Prices change daily, cards do not. They are a file of their own, in the order of the core file's prints. */
export interface PriceFile extends CatalogFile { asOf: string }
export interface Patch { /** When it was made. */ built: string; core: CatalogFile; langs: CatalogFile[] }
export interface Manifest { schema: number; built: string; source: string; core: CatalogFile; langs: CatalogFile[]; prices: PriceFile; /** Fingerprints for the scanner, loaded when it is first opened. */ scan?: CatalogFile & { recipe: number };
  /** Tiles for scanning many cards at once, in the order of the scanner's file, loaded by whoever switches that on. */ turbo?: CatalogFile & { recipe: number }; /** The same for the looks of the patch. */ turboNew?: CatalogFile;
  /** Decks as they are sold, loaded when somebody wants to pick one. */ decks?: CatalogFile; /** Combos, loaded when a deck is looked at closely. */ combos?: CatalogFile; /** How they work, loaded when somebody looks at one. */ steps?: CatalogFile;
  /** Which print stands where in the core file. Only for devices that keep an older catalogue: it tells them what the new prices belong to. */ ids?: CatalogFile;
  /** What has changed since the core was built, for it and for each language, see patch.ts. */ patch?: Patch;
  /** Never published, only kept on a device: the prices are sorted like the prints of this file instead of the core. */ priceIds?: CatalogFile }

/**
 * Scanner file: number of looks, then for each the 16 bytes of the print whose picture it was made from,
 * then twelve words of fingerprint each. Looks are numbered from 0, `look.id` in the core file from 1.
 */
export function packScan(sids: string[], hashes: Uint32Array): Uint8Array {
  const out = new Uint8Array(4 + sids.length * 16 + hashes.byteLength);
  new DataView(out.buffer).setUint32(0, sids.length, true);
  sids.forEach((s, i) => { const hex = s.replaceAll('-', ''); for (let k = 0; k < 16; k++) out[4 + i * 16 + k] = parseInt(hex.slice(2 * k, 2 * k + 2), 16); });
  out.set(new Uint8Array(hashes.buffer, hashes.byteOffset, hashes.byteLength), 4 + sids.length * 16);
  return out;
}
export function unpackScan(b: Uint8Array): { sids: () => string[]; hashes: Uint32Array } {
  const n = new DataView(b.buffer, b.byteOffset).getUint32(0, true);
  return {
    // Copied by hand: `slice` of a Node Buffer is no copy, and its `buffer` starts somewhere else.
    hashes: new Uint32Array(new Uint8Array(b.subarray(4 + n * 16)).buffer),
    sids: () => Array.from({ length: n }, (_, i) => { const x = Array.from(b.subarray(4 + i * 16, 20 + i * 16), (v) => v.toString(16).padStart(2, '0')).join(''); return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`; }),
  };
}

/** Fingerprints as text, for the few that travel within a patch. */
export function packHashes(h: Uint32Array): string { const b = new Uint8Array(h.length * 4), v = new DataView(b.buffer); h.forEach((x, i) => v.setUint32(i * 4, x, true)); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); }
export function unpackHashes(s: string): Uint32Array { const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), v = new DataView(b.buffer); return Uint32Array.from({ length: b.length / 4 }, (_, i) => v.getUint32(i * 4, true)); }

/** The last five bytes of each print's id, in the order of the core file; print 0 does not exist. More than enough to tell a hundred thousand apart. */
const ID = 5;
export function packIds(sids: string[]): Uint8Array {
  const out = new Uint8Array(sids.length * ID);
  sids.forEach((s, i) => { const hex = s.slice(-2 * ID); for (let k = 0; k < ID; k++) out[i * ID + k] = parseInt(hex.slice(2 * k, 2 * k + 2), 16) || 0; });
  return out;
}
/** Place of each id in such a file. The key is that of `idKey`. */
export function unpackIds(b: Uint8Array): Map<number, number> {
  const at = new Map<number, number>();
  for (let i = 1; i * ID < b.length; i++) { let n = 0; for (let k = 0; k < ID; k++) n = n * 256 + b[i * ID + k]!; at.set(n, i); }
  return at;
}
export const idKey = (sid: string) => parseInt(sid.slice(-2 * ID), 16);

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
