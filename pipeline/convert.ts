import { DatabaseSync } from 'node:sqlite';
import { TypeWords } from './types.ts';
import { CORE_INDEX_SQL, CORE_SQL, FLAG, FORMATS, LANG_INDEX_SQL, LANG_SQL, RARITIES, colorMask } from '../src/data/schema.ts';

export interface SfFace {
  name: string; /** Only here where both sides show the same card. */ cmc?: number; printed_name?: string; type_line?: string; printed_type_line?: string;
  oracle_text?: string; printed_text?: string; mana_cost?: string; colors?: string[];
  oracle_id?: string; power?: string; toughness?: string; loyalty?: string; defense?: string; image_uris?: object; artist?: string; illustration_id?: string;
}
export interface SfCard extends SfFace {
  id: string; lang: string; layout: string; set: string; set_name: string; set_type: string; collector_number: string;
  released_at: string; rarity: string; cmc?: number; color_identity: string[]; keywords?: string[]; legalities: Record<string, string>;
  game_changer?: boolean; edhrec_rank?: number; games: string[]; finishes: string[]; promo?: boolean; full_art?: boolean; reserved?: boolean;
  security_stamp?: string; promo_types?: string[];
  illustration_id?: string;
  image_status: string; border_color: string; frame: string; frame_effects?: string[]; variation?: boolean;
  prices?: { eur?: string | null; eur_foil?: string | null };
  card_faces?: SfFace[]; all_parts?: { id: string; component: string }[];
}

const JOIN = ' // ';
/** Some special printings show the same card on both sides ("Fox // Fox"). In the rules it is still that one card. */
const twin = (c: SfCard) => c.layout === 'reversible_card' && (c.card_faces?.length ?? 0) > 1 && c.card_faces!.at(-1)!.name === c.card_faces![0]!.name;
const faces = (c: SfCard): SfFace[] => twin(c) ? c.card_faces!.slice(0, -1) : c.card_faces?.length ? c.card_faces : [c];
const nameOf = (c: SfCard) => (c.layout === 'reversible_card' ? faces(c).map((f) => f.name).join(JOIN) : c.name);
export const oracleId = (c: SfCard) => c.oracle_id ?? c.card_faces?.[0]?.oracle_id ?? '';
/** 0 a real card, 1 a token or emblem, 2 other extras such as art cards. */
export const kindOf = (c: SfCard) =>
  /token|emblem/.test(c.layout) || /^(Token|Emblem)\b/.test(c.type_line ?? '') ? 1
    : ['art_series', 'vanguard', 'planar', 'scheme'].includes(c.layout) || c.set_type === 'memorabilia' ? 2 : 0;
/** 0 no picture, 1 low quality, 2 good scan. */
const imageOf = (c: SfCard) => (c.image_status === 'highres_scan' ? 2 : c.image_status === 'lowres' ? 1 : 0);

const numbers = (f: SfFace) => f.power !== undefined ? `${f.power}/${f.toughness}` : f.loyalty ?? f.defense ?? '';
const canLead = (c: SfCard) => {
  // The big half of two melded cards only exists on the battlefield.
  if (c.layout === 'meld' && c.all_parts?.some((p) => p.id === c.id && p.component === 'meld_result')) return false;
  const front = faces(c)[0]!;
  const type = front.type_line ?? c.type_line ?? '';
  return (/Legendary/.test(type) && (/Creature/.test(type) || (/Vehicle|Spacecraft/.test(type) && !!front.power)))
    || faces(c).some((f) => /can be your commander/.test(f.oracle_text ?? '')) || /Background/.test(type)
    // Grist is a creature wherever it matters.
    || (/Legendary/.test(type) && faces(c).some((f) => /isn['’]t on the battlefield, it['’]s an? [^.]*creature/i.test(f.oracle_text ?? '')));
};

/** Plain, readable versions first: they represent the card until someone picks another print. */
function plainness(c: SfCard): number {
  let n = 0;
  if (imageOf(c) === 0) n += 100;
  if (c.promo || c.set_type === 'promo') n += 20;
  if (c.border_color === 'borderless') n += 10;
  if (c.full_art && !/^Basic/.test(c.type_line ?? '')) n += 10;
  if (c.frame_effects?.some((e) => ['showcase', 'extendedart', 'inverted', 'etched'].includes(e))) n += 10;
  if (['masterpiece', 'box', 'memorabilia', 'spellbook', 'from_the_vault', 'premium_deck'].includes(c.set_type)) n += 10;
  // Guests from other worlds only stand in for a card that has no Magic version.
  if (c.security_stamp === 'triangle' || c.promo_types?.includes('universesbeyond')) n += 8;
  if (c.set === 'plst' || c.set === 'sld') n += 10;
  if (!c.finishes.includes('nonfoil')) n += 5;
  if (/\D/.test(c.collector_number)) n += 5;
  if (c.frame !== '2015') n += 4;
  if (c.border_color === 'white') n += 2;
  return n;
}

/** Everything collectors look for beyond the plain version. */
export function styleOf(c: SfCard): number {
  const fx = c.frame_effects ?? [], promo = c.promo_types ?? [];
  let n = 0;
  if (c.border_color === 'borderless') n |= FLAG.borderless;
  if (fx.includes('showcase')) n |= FLAG.showcase;
  if (fx.includes('extendedart')) n |= FLAG.extended;
  // Old frames count only where they are a choice, not where they were the only one.
  if (['1993', '1997'].includes(c.frame) && c.released_at >= '2019-06') n |= FLAG.retro;
  if (promo.some((x) => /foil$|^(textured|doublerainbow|embossed|gilded|neonink|oilslick|stepandcompleat|doubleexposure)$/.test(x))) n |= FLAG.specialFoil;
  if (promo.includes('serialized')) n |= FLAG.serialized;
  if (promo.some((x) => ['headliner', 'japanshowcase', 'imagine'].includes(x))) n |= FLAG.chase;
  if (!n && !c.full_art && promo.includes('boosterfun')) n |= FLAG.other;
  return n;
}

export class CoreBuilder {
  db: DatabaseSync;
  private oracle = new Map<string, number>();
  readonly types = new Map<number, string>();
  /** Scryfall id of any print to oracle row, to resolve "makes this token". */
  private bySid = new Map<string, number>();
  private prints = new Map<number, { id: number; plain: number; released: string }[]>();
  /** Everything the camera could tell apart, to the prints that look like that. */
  private looks = new Map<string, { id: number; o: number; img: number }[]>();
  /** "set/number" to print row; the same in every language. */
  byNumber = new Map<string, number>();
  private kinds = new Map<number, number>();
  private parts: [number, string][] = [];
  private sets = new Map<string, [string, string]>();
  /** Print row to its place among the prints of its card, once finished. */
  order = new Map<number, number>();
  count = 0;

  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA page_size=8192;');
    this.db.exec(CORE_SQL);
    this.db.exec('BEGIN');
  }

  add(c: SfCard) {
    if (!c.games.includes('paper')) return;
    const oid = oracleId(c);
    let o = this.oracle.get(oid);
    const f = faces(c);
    if (!o) {
      o = this.oracle.size + 1;
      this.oracle.set(oid, o);
      const type = (c.layout === 'reversible_card' ? undefined : c.type_line) ?? f.map((x) => x.type_line ?? '').join(JOIN);
      this.types.set(o, type);
      const text = f.map((x) => x.oracle_text ?? '').join('\n//\n');
      const colors = c.colors ?? f.flatMap((x) => x.colors ?? []);
      const legal = FORMATS.map((k) => (c.legalities[k] ?? 'not_legal')[0]).join('');
      this.db.prepare('INSERT INTO oracle VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)').run(
        o, oid, nameOf(c), type, text, f.map((x) => x.mana_cost ?? '').filter(Boolean).join(JOIN), c.cmc ?? f[0]!.cmc ?? 0,
        colorMask(colors), colorMask(c.color_identity), (c.keywords ?? []).join('|'), legal, c.game_changer ? 1 : 0, canLead(c) ? 1 : 0,
        kindOf(c), c.edhrec_rank ?? 999999, f.map(numbers).filter(Boolean).join(JOIN));
      this.db.prepare('INSERT INTO fts(rowid,name,type,text) VALUES(?,?,?,?)').run(o, nameOf(c), type, text);
      this.db.prepare('INSERT INTO tri(rowid,name) VALUES(?,?)').run(o, nameOf(c));
      for (const p of c.all_parts ?? []) if (p.component === 'token' && p.id !== c.id) this.parts.push([o, p.id]);
    }
    // A real card stays one even if its first listed print is a collector's oddity.
    this.kinds.set(o, Math.min(this.kinds.get(o) ?? 2, kindOf(c)));
    const id = ++this.count;
    let flags = 0;
    for (const x of c.finishes) flags |= FLAG[x as 'foil'] ?? 0;
    if (c.promo) flags |= FLAG.promo;
    if (c.full_art) flags |= FLAG.fullart;
    if (c.reserved) flags |= FLAG.reserved;
    if (c.card_faces?.[1]?.image_uris) flags |= FLAG.backFace;
    flags |= styleOf(c);
    this.db.prepare('INSERT INTO print VALUES(?,?,?,?,?,?,?,?,?,?,0,NULL)').run(
      id, c.id, o, c.set, c.collector_number, RARITIES.indexOf(c.rarity as 'rare'), c.released_at, c.artist ?? f[0]!.artist ?? '', flags, imageOf(c));
    const art = c.illustration_id ?? f[0]!.illustration_id;
    const look = [o, art ?? c.id, c.frame, c.border_color, !!c.full_art, [...(c.frame_effects ?? [])].sort().join('+'), c.layout].join('|');
    const same = this.looks.get(look);
    if (same) same.push({ id, o, img: imageOf(c) }); else this.looks.set(look, [{ id, o, img: imageOf(c) }]);
    this.bySid.set(c.id, o);
    this.byNumber.set(`${c.set}/${c.collector_number}`, id);
    const list = this.prints.get(o) ?? [];
    list.push({ id, plain: plainness(c), released: c.released_at });
    this.prints.set(o, list);
    if (!this.sets.has(c.set)) this.sets.set(c.set, [c.set_name, c.released_at]);
  }

  finish(): DatabaseSync {
    const ord = this.db.prepare('UPDATE print SET ord=? WHERE id=?');
    for (const list of this.prints.values()) {
      list.sort((a, b) => a.plain - b.plain || (a.released < b.released ? 1 : -1));
      list.forEach((p, i) => { ord.run(i, p.id); this.order.set(p.id, i); });
    }
    const card = this.db.prepare('UPDATE oracle SET kind=?, best=? WHERE id=?');
    for (const [o, kind] of this.kinds) card.run(kind, this.prints.get(o)![0]!.id, o);
    const setLook = this.db.prepare('UPDATE print SET look=? WHERE id=?');
    const addLook = this.db.prepare('INSERT INTO look SELECT ?, sid, o FROM print WHERE id=?');
    let look = 0;
    for (const group of this.looks.values()) {
      const shown = group.filter((p) => p.img > 0).sort((a, b) => b.img - a.img || a.id - b.id)[0];
      if (!shown) continue;
      addLook.run(++look, shown.id);
      for (const p of group) setLook.run(look, p.id);
    }
    const makes = this.db.prepare('INSERT OR IGNORE INTO makes VALUES(?,?)');
    for (const [o, sid] of this.parts) {
      const token = this.bySid.get(sid);
      if (token) makes.run(o, token);
    }
    const set = this.db.prepare('INSERT INTO sets VALUES(?,?,?)');
    for (const [code, [name, released]] of this.sets) set.run(code, name, released);
    this.db.exec(CORE_INDEX_SQL);
    for (const t of ['fts', 'tri']) this.db.exec(`INSERT INTO ${t}(${t}) VALUES('optimize')`);
    this.db.exec('COMMIT; VACUUM');
    return this.db;
  }

  oracleRow(oid: string) { return this.oracle.get(oid); }
}

export class LangBuilder {
  db: DatabaseSync;
  /** Newest translation wins, since older cards were often reworded. */
  private best = new Map<number, { released: string; name: string; type: string; text: string }>();
  /** Best print per card that has a picture in this language. */
  private top = new Map<number, number>();
  private core: CoreBuilder;
  missing = 0;
  count = 0;

  constructor(core: CoreBuilder, path = ':memory:') {
    this.core = core;
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA page_size=8192;');
    this.db.exec(LANG_SQL);
    this.db.exec('BEGIN');
  }

  add(c: SfCard) {
    if (!c.games.includes('paper')) return;
    const o = this.core.oracleRow(oracleId(c));
    const p = this.core.byNumber.get(`${c.set}/${c.collector_number}`);
    if (!o || !p) { this.missing++; return; }
    this.count++;
    this.db.prepare('INSERT OR REPLACE INTO lprint VALUES(?,?,?)').run(p, c.id, imageOf(c));
    const top = this.top.get(o);
    if (imageOf(c) && (!top || this.core.order.get(p)! < this.core.order.get(top)!)) this.top.set(o, p);
    const f = faces(c);
    const name = f.map((x) => x.printed_name ?? '').filter(Boolean).join(JOIN);
    if (!name) return;
    const type = f.map((x) => x.printed_type_line ?? '').filter(Boolean).join(JOIN);
    const text = f.map((x) => x.printed_text ?? '').join('\n//\n');
    const old = this.best.get(o);
    // Some entries lack the type line or text; an older print then fills the gap.
    const [a, b] = !old || c.released_at > old.released ? [{ released: c.released_at, name, type, text }, old] : [old, { type, text }];
    this.best.set(o, { ...a, type: a.type || b?.type || '', text: a.text.replace(/[\n/]/g, '') ? a.text : b?.text || a.text });
  }

  finish(): DatabaseSync {
    for (const [o, p] of this.top) this.db.prepare('INSERT INTO best VALUES(?,?)').run(o, p);
    // A German text under an English type looks like a mistake, so the missing ones are put together from the others.
    const { types } = this.core, known = new TypeWords();
    for (const [o, x] of this.best) if (x.type) known.learn(types.get(o) ?? '', x.type);
    for (const [o, x] of this.best) if (!x.type) x.type = known.translate(types.get(o) ?? '');
    for (const [o, x] of this.best) {
      this.db.prepare('INSERT INTO card VALUES(?,?,?,?)').run(o, x.name, x.type, x.text);
      this.db.prepare('INSERT INTO fts(rowid,name,type,text) VALUES(?,?,?,?)').run(o, x.name, x.type, x.text);
      this.db.prepare('INSERT INTO tri(rowid,name) VALUES(?,?)').run(o, x.name);
    }
    this.db.exec(LANG_INDEX_SQL);
    for (const t of ['fts', 'tri']) this.db.exec(`INSERT INTO ${t}(${t}) VALUES('optimize')`);
    this.db.exec('COMMIT; VACUUM');
    return this.db;
  }
}
