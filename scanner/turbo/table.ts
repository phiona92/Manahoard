/**
 * Remembers which card lies where on the table, so that each one counts once, no matter how many pictures show it.
 * Places are kept in millimetres. A new picture is fitted to the table by the cards both have in common.
 */
import type { Quad } from '../image.ts';
import type { Find, Known, Shot } from './find.ts';
import { CARD_H, CARD_W, at, mul, pose } from './plane.ts';
import type { Mat } from './plane.ts';

type Place = [number, number, number];
/** Millimetres within which a card is still the same one, and radians. */
const NEAR = 12, TURN = 0.2;
/** The same for one without a name, whose outline is less certain. */
const SPOT = 28;
/** A card this clear counts at once if the table is known already. Others have to be seen twice. */
const CLEAR = 600;
/**
 * What does not fit this well on average is only a guess. Every wrong name in the tests was below, mostly those of
 * drawings with a few smooth shapes, but also some right ones of cards that are covered for the most part.
 */
const SOLID = 380;
/** Pictures in a row in which a card that should be there is not, until it is taken for gone. */
const GONE = 3;
/** Pictures in which something nameless has to be seen before it is shown. */
const DOUBTED = 3;
const TABLES = 12;
/** Different cards two tables must share in the same arrangement to be one, and how far apart those may be. */
const SHARED = 3, APART = 18;

export interface Item { key: number; look: number; rival: boolean; card: number; t: Place; v: number; /** The same on average. */ fit: number; hits: number; misses: number; counted: boolean; /** Where it is in the latest picture. */ q: Quad | null; seen: number; foot: boolean }
export interface Unnamed { key: number; looks: number[]; t: Place; hits: number; misses: number; shown: boolean; q: Quad | null }
interface Table { items: Item[]; doubts: Unnamed[]; pictures: number; /** The cards of the table before, in case they have only been laid out anew. */ before: Item[] }
export interface News { /** Cards that count from now on. */ cards: Item[]; /** Places where a person has to help. */ doubts: Unnamed[]; /** Such places that have been named after all. */ solved: { doubt: number; item: number }[]; /** Two entries that turned out to be the same card. */ twins: { gone: number; kept: number }[] }

/** Table -> picture's own table: turned by `a`, then moved. */
type Rigid = [number, number, number];
const move = ([a, x, y]: Rigid, t: Place): Place => { const c = Math.cos(a), s = Math.sin(a); return [c * t[0] - s * t[1] + x, s * t[0] + c * t[1] + y, t[2] + a]; };
const back = ([a, x, y]: Rigid, t: Place): Place => { const c = Math.cos(a), s = Math.sin(a), u = t[0] - x, v = t[1] - y; return [c * u + s * v, -s * u + c * v, t[2] - a]; };
const turn = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
const close = (a: Place, b: Place, d = NEAR) => Math.hypot(a[0] - b[0], a[1] - b[1]) < d && turn(a[2] - b[2]) < TURN;

export class Tables {
  private all: Table[] = [];
  private now: Table | null = null;
  /** The table in the latest picture. */
  private at: Table | null = null;
  /** Seen for the first time, and maybe only a mistake. */
  private next: Table | null = null;
  /** Table -> latest picture, in pixels. */
  private view: Mat | null = null;
  private keys = 0;
  private size: [number, number] = [0, 0];

  /** Cards and nameless places in the latest picture. */
  get cards(): Item[] { return this.at?.items.filter((x) => x.q && x.counted) ?? []; }
  get doubts(): Unnamed[] { return this.at?.doubts.filter((x) => x.q && x.shown) ?? []; }
  /** How many cards of the current table have been counted. */
  get count(): number { return this.now?.items.filter((x) => x.counted).length ?? 0; }
  forget() { this.all = []; this.now = this.next = this.at = this.view = null; }
  /** Where the known cards should be, if the picture has moved like this since. */
  known(moved: Mat | null): Known[] {
    // A table seen only once has to be found once more without any help, or a mistake would confirm itself.
    if (!moved || !this.view || !this.at || this.at === this.next) return [];
    const m = mul(moved, this.view);
    return this.at.items.filter((x) => x.misses < GONE).map((x) => ({ key: x.key, look: x.look, m: mul(m, pose(...x.t)) }));
  }

  /** Takes in what a picture of w x h shows. */
  see(shot: Shot, w: number, h: number): News {
    const news: News = { cards: [], doubts: [], solved: [], twins: [] };
    this.size = [w, h];
    for (const x of [...this.at?.items ?? [], ...this.at?.doubts ?? []]) x.q = null;
    this.at = this.view = null;
    if (!shot.plane || !shot.cards.length) return news;
    type Fit = { t: Table; r: Rigid; n: number; one: boolean };
    let best: Fit | null = null;
    const fits: Fit[] = [];
    for (const t of new Set([this.now, this.next, ...this.all])) {
      const r = t && this.fit(t, shot);
      if (r) fits.push({ t: t!, ...r });
      // Another table needs better reasons than the current one.
      if (r && (!best || r.n > best.n + 1)) best = { t: t!, ...r };
    }
    if (!best) {
      this.next = { items: [], doubts: [], pictures: 0, before: this.now?.items.filter((x) => x.counted) ?? [] };
      best = { t: this.next, r: [0, 0, 0], n: 0, one: false };
    }
    const { t, r } = best;
    // Whoever moves too fast gets a new table. Once a picture shows cards of both, they are one.
    for (const u of fits) if (u.t !== t && u.one) this.merge(t, r, u.t, u.r, news);
    t.pictures++;
    this.take(t, r, shot, news);
    if (t === this.next && t.items.some((x) => x.counted)) { this.next = null; this.all = [t, ...this.all].slice(0, TABLES); }
    if (t !== this.next) this.now = t;
    this.at = t;
    this.view = mul(shot.plane, [Math.cos(r[0]), -Math.sin(r[0]), r[1], Math.sin(r[0]), Math.cos(r[0]), r[2], 0, 0, 1]);
    return news;
  }

  /** Puts the cards of table `u` on table `t`. A card that lies there already is the same one. */
  private merge(t: Table, r: Rigid, u: Table, s: Rigid, news: News) {
    const near = <T extends { t: Place }>(l: T[], p: Place, max: number, fits: (x: T) => boolean) => l.filter((x) => fits(x) && Math.hypot(x.t[0] - p[0], x.t[1] - p[1]) < max).sort((a, b) => Math.hypot(a.t[0] - p[0], a.t[1] - p[1]) - Math.hypot(b.t[0] - p[0], b.t[1] - p[1]))[0];
    const items = [...t.items], doubts = [...t.doubts];
    for (const x of u.items) {
      const p = back(r, move(s, x.t)), y = near(items, p, APART, (z) => z.card === x.card);
      if (!y) { t.items.push(Object.assign(x, { t: p })); continue; }
      items.splice(items.indexOf(y), 1);
      if (!x.counted) continue;
      const [kept, gone] = !y.counted || x.key < y.key ? [x.key, y.key] : [y.key, x.key];
      if (y.counted) news.twins.push({ gone, kept });
      y.key = kept;
      y.counted = true;
    }
    for (const x of u.doubts) {
      const p = back(r, move(s, x.t)), y = near(doubts, p, SPOT, () => true);
      if (!y) { t.doubts.push(Object.assign(x, { t: p })); continue; }
      doubts.splice(doubts.indexOf(y), 1);
      if (!x.shown) continue;
      const [kept, gone] = !y.shown || x.key < y.key ? [x.key, y.key] : [y.key, x.key];
      if (y.shown) news.twins.push({ gone, kept });
      y.key = kept;
      y.shown = true;
    }
    this.all = this.all.filter((x) => x !== u);
    if (this.next === u) this.next = null;
  }

  private inView(plane: Mat, t: Place): boolean {
    const m = mul(plane, pose(...t)), p = at(m, CARD_W / 2, CARD_H * 0.35), [w, h] = this.size;
    return p.x > w * 0.03 && p.y > h * 0.03 && p.x < w * 0.97 && p.y < h * 0.97;
  }
  /** The movement that brings most cards of the table onto cards of the picture. */
  private fit(t: Table, shot: Shot): { r: Rigid; n: number; /** Beyond doubt: many cards in common, and hardly any missing. */ one: boolean } | null {
    const pairs: [Item, Find][] = [], keys = new Set(t.items.map((x) => x.key));
    for (const f of shot.cards) for (const x of t.items) if (f.key !== null && keys.has(f.key) ? f.key === x.key : f.card === x.card) pairs.push([x, f]);
    let best: { r: Rigid; on: [Item, Find][]; s: number } | null = null;
    const along = (x: Item, f: Find): Rigid => { const a = f.t[2] - x.t[2], [u, v] = move([a, 0, 0], x.t); return [a, f.t[0] - u, f.t[1] - v]; };
    for (const [x, f] of pairs.sort((a, b) => b[1].v - a[1].v).slice(0, 60)) {
      const r = along(x, f), on = pairs.filter(([y, g]) => close(move(r, y.t), g.t)), s = on.length + f.v / 1e5;
      if (!best || s > best.s) best = { r, on, s };
    }
    if (!best) return null;
    // All of them together know it better than one alone.
    let { r } = best;
    if (best.on.length > 1) {
      const n = best.on.length, mean = (g: (p: [Item, Find]) => number) => best.on.reduce((s, p) => s + g(p), 0) / n;
      const ux = mean(([x]) => x.t[0]), uy = mean(([x]) => x.t[1]), vx = mean(([, f]) => f.t[0]), vy = mean(([, f]) => f.t[1]);
      let c = 0, s = 0;
      for (const [x, f] of best.on) { const a = x.t[0] - ux, b = x.t[1] - uy, p = f.t[0] - vx, q = f.t[1] - vy; c += a * p + b * q; s += a * q - b * p; }
      const a = Math.atan2(s, c), [u, v] = move([a, 0, 0], [ux, uy, 0]);
      if (turn(a - r[0]) < TURN) r = [a, vx - u, vy - v];
    }
    const on = pairs.filter(([y, g]) => close(move(r, y.t), g.t)), here = new Set(on.map(([x]) => x));
    const absent = t.items.filter((x) => !here.has(x) && x.misses === 0 && x.counted && this.inView(shot.plane!, move(r, x.t))).length;
    // A single card in common may be a coincidence. It is, if others that should be in the picture as well are not.
    if (!on.length || (on.length < 2 && absent > 1)) return null;
    return { r, n: here.size, one: new Set([...here].map((x) => x.card)).size >= SHARED && absent * 3 <= here.size };
  }

  private take(t: Table, r: Rigid, shot: Shot, news: News) {
    const plane = shot.plane!, free = new Set(t.items);
    const late: Find[] = [];
    const meet = (x: Item, f: Find) => {
      free.delete(x);
      const k = Math.max(0.2, 1 / (x.hits + 1)), p = back(r, f.t);
      x.t = close(x.t, p) ? [x.t[0] + (p[0] - x.t[0]) * k, x.t[1] + (p[1] - x.t[1]) * k, x.t[2] + Math.atan2(Math.sin(p[2] - x.t[2]), Math.cos(p[2] - x.t[2])) * k] : p;
      if (f.v >= x.v) { x.look = f.look; x.rival = f.rival; x.v = f.v; }
      x.fit += (f.v - x.fit) * k;
      Object.assign(x, { hits: x.hits + 1, misses: 0, q: f.q, seen: f.seen, foot: f.foot });
    };
    for (const f of shot.cards) {
      const x = [...free].find((y) => (f.key === y.key || y.card === f.card) && close(move(r, y.t), f.t));
      if (x) meet(x, f); else late.push(f);
    }
    for (const f of late) {
      // The same card in another place, while its old place is empty: it was moved, not laid down a second time.
      const x = [...free].find((y) => y.card === f.card && (y.misses > 0 || this.inView(plane, move(r, y.t))));
      if (x) { meet(x, f); continue; }
      const p = back(r, f.t), e: Item = { key: ++this.keys, look: f.look, rival: f.rival, card: f.card, t: p, v: f.v, fit: f.v, hits: 1, misses: 0, counted: false, q: f.q, seen: f.seen, foot: f.foot };
      t.items.push(e);
    }
    for (const x of free) if (this.inView(plane, move(r, x.t))) x.misses++;
    t.items = t.items.filter((x) => x.counted || x.misses < GONE);

    const ripe = t.items.filter((x) => !x.counted && x.q && x.fit >= SOLID && (x.hits > 1 || (t.pictures > 2 && x.v >= CLEAR)));
    // Mostly the cards of the table before? Then somebody has only laid them out anew.
    const old = [...t.before], same = ripe.filter((x) => old.some((y) => y.card === x.card)).length;
    if (t.items.some((x) => x.counted) ? false : ripe.length < 3 || same < 0.6 * ripe.length) t.before = [];
    for (const x of ripe) {
      x.counted = true;
      const i = t.before.findIndex((y) => y.card === x.card);
      if (i >= 0) { x.key = t.before[i]!.key; t.before.splice(i, 1); } else news.cards.push(x);
    }

    // The same nameless card can be taken for two different ones, one the right way up and one upside down.
    const left = new Set(t.doubts), done: Unnamed[] = [], flat = (a: Place, b: Place) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const weak = t.items.filter((x) => !x.counted && x.q && x.hits > 1 && x.fit < SOLID).map((x) => ({ q: x.q!, looks: [x.look], p: x.t }));
    for (const { q, looks, p } of [...weak, ...shot.doubts.map((x) => ({ q: x.q, looks: x.looks, p: back(r, x.t) }))]) {
      const twin = done.find((y) => flat(y.t, p) < SPOT);
      if (twin) { twin.looks = [...new Set([...twin.looks, ...looks])].slice(0, 4); continue; }
      let x = [...left].find((y) => flat(y.t, p) < SPOT) ?? [...left].find((y) => y.shown && y.misses > 0 && y.looks[0] === looks[0]);
      if (x) left.delete(x); else t.doubts.push(x = { key: ++this.keys, looks, t: p, hits: 0, misses: 0, shown: false, q: null });
      done.push(Object.assign(x, { t: p, looks, hits: x.hits + 1, misses: 0, q }));
    }
    for (const x of done) if (!x.shown && x.hits >= DOUBTED) { x.shown = true; news.doubts.push(x); }
    for (const x of left) if (this.inView(plane, move(r, x.t))) x.misses++;
    t.doubts = t.doubts.filter((x) => {
      const on = t.items.find((y) => y.counted && Math.hypot(y.t[0] - x.t[0], y.t[1] - x.t[1]) < 25 && y.q);
      if (on && x.shown) news.solved.push({ doubt: x.key, item: on.key });
      return !on && (x.shown || x.misses < GONE);
    });
  }
}
