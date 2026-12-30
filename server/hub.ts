import { join, split } from '../src/domain/frames.ts';
import { ADMIN_PAGE } from './admin.ts';

/**
 * A letterbox for paired devices. It keeps encrypted parts it cannot read and hands them to whoever knows the
 * token. Everything it stores can be lost without harm: each device holds the whole collection and brings it again.
 *
 * Runs wherever there is SQLite: see cloudflare.ts and node.ts.
 */
type Value = string | number | null | Uint8Array;
export interface Store {
  sql(query: string, ...values: Value[]): Record<string, unknown>[];
  /** All or nothing. */ atomic<T>(work: () => T): T;
}
export interface Settings {
  /** full: only existing pairings go on. paused: nobody, for now. ended: for good, the app stops asking. */
  mode: 'open' | 'full' | 'paused' | 'ended';
  /** Seconds between two questions of an app that is open. */ poll: number;
  /** Most pairings there may be. */ boxes: number;
  /** Requests the host allows per day; apps ask less often when it gets tight. */ daily: number;
}
export interface Options { store: Store; /** Password for the overview. Without one there is none. */ admin?: string; defaults?: Partial<Settings>; now?: () => number; /** Most bytes all pairings may take. */ space?: number }

export const LIMITS = {
  /** One pairing. */ box: 8e6, part: 1.8e6, parts: 64, devices: 20,
  /** New pairings from one address per day. */ fresh: 10,
  /** Cost per pairing and hour; reading costs 1, saving 3. */ hour: 3000,
  /** Days without a visit until a pairing is cleared. */ idle: 365,
};
const MODES = ['open', 'full', 'paused', 'ended'];
/** Below this many requests a day every one is counted, above only a sample, because counting costs a write. */
const EXACT = 1000, SAMPLE = 20;

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const random = () => hex(crypto.getRandomValues(new Uint8Array(8)).buffer);

export const CORS = {
  'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Have, X-Base, X-Device',
  'Access-Control-Expose-Headers': 'Date, X-Rev, X-Full, X-Parts, X-Poll, X-Devices', 'Access-Control-Max-Age': '86400',
};
/** Answers that need no data, so the caller can give them without waking anything. `origins`: who may use this from a web page. */
export function doorman(req: Request, origins = '*'): { answer?: Response; dress: (r: Response) => Response } {
  const from = req.headers.get('Origin'), own = new URL(req.url).origin;
  const ok = origins === '*' || !from || from === own || origins.split(/[\s,]+/).includes(from);
  const dress = (r: Response) => {
    const out = new Response(r.body, r);
    if (ok && from) for (const [k, v] of Object.entries({ ...CORS, 'Access-Control-Allow-Origin': from, Vary: 'Origin' })) out.headers.set(k, v);
    out.headers.set('Cache-Control', 'no-store');
    out.headers.set('X-Content-Type-Options', 'nosniff');
    return out;
  };
  const path = new URL(req.url).pathname;
  if (!ok) return { answer: new Response(null, { status: 403 }), dress };
  if (req.method === 'OPTIONS') return { answer: new Response(null, { status: 204 }), dress };
  if (path === '/admin') return { answer: new Response(ADMIN_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" } }), dress };
  if (!path.startsWith('/v1/')) return { answer: new Response(path === '/' ? 'Manahoard' : null, { status: path === '/' ? 200 : 404 }), dress };
  return { dress };
}

interface Box { id: string; token: string; epoch: string; base: number; last: number; size: number; made: string; seen: string; gone: number }

export class Hub {
  private store: Store;
  private o: Options;
  private hour = 0;
  private spent = new Map<string, number>();
  constructor(o: Options) {
    this.o = o;
    this.store = o.store;
    for (const q of [
      'CREATE TABLE IF NOT EXISTS boxes (id TEXT PRIMARY KEY, token TEXT NOT NULL, epoch TEXT NOT NULL, base INTEGER NOT NULL, last INTEGER NOT NULL, size INTEGER NOT NULL, made TEXT NOT NULL, seen TEXT NOT NULL, gone INTEGER NOT NULL) WITHOUT ROWID',
      'CREATE TABLE IF NOT EXISTS parts (box TEXT NOT NULL, n INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (box, n))',
      'CREATE TABLE IF NOT EXISTS devices (box TEXT NOT NULL, tag TEXT NOT NULL, seen TEXT NOT NULL, PRIMARY KEY (box, tag)) WITHOUT ROWID',
      'CREATE TABLE IF NOT EXISTS days (day TEXT PRIMARY KEY, requests INTEGER NOT NULL DEFAULT 0, saves INTEGER NOT NULL DEFAULT 0, fresh INTEGER NOT NULL DEFAULT 0, gone INTEGER NOT NULL DEFAULT 0, active INTEGER, devices INTEGER) WITHOUT ROWID',
      'CREATE TABLE IF NOT EXISTS addresses (hash TEXT PRIMARY KEY, n INTEGER NOT NULL) WITHOUT ROWID',
      'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID',
    ]) this.store.sql(q);
  }

  private now() { return this.o.now?.() ?? Date.now(); }
  private day(back = 0) { return new Date(this.now() - back * 864e5).toISOString().slice(0, 10); }
  private setting(key: string) { return this.store.sql('SELECT value FROM settings WHERE key = ?', key)[0]?.value as string | undefined; }
  private set(key: string, value: string) { this.store.sql('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value); }
  private settings(): Settings {
    const s = { mode: 'open', poll: 30, boxes: 2000, daily: 100_000, ...this.o.defaults } as Settings;
    return { ...s, ...JSON.parse(this.setting('settings') ?? '{}') as Partial<Settings> };
  }

  /** First visit of a day: closes the books on the days before and clears what nobody has used for a year. */
  private morning(day: string) {
    if (this.store.sql('SELECT 1 FROM days WHERE day = ?', day).length) return;
    this.store.atomic(() => {
      const last = this.store.sql('SELECT day FROM days ORDER BY day DESC LIMIT 1')[0]?.day as string | undefined;
      if (last) this.store.sql('UPDATE days SET active = (SELECT COUNT(*) FROM boxes WHERE seen = ? AND gone = 0), devices = (SELECT COUNT(*) FROM devices WHERE seen = ?) WHERE day = ?', last, last, last);
      const old = this.day(LIMITS.idle);
      for (const { id } of this.store.sql('SELECT id FROM boxes WHERE seen < ?', old)) this.wipe(id as string, true);
      this.store.sql('DELETE FROM devices WHERE seen < ?', this.day(90));
      this.store.sql('DELETE FROM days WHERE day < ?', this.day(800));
      this.store.sql('DELETE FROM addresses');
      this.set('salt', random());
      this.store.sql('INSERT INTO days (day) VALUES (?)', day);
    });
  }
  private wipe(id: string, all: boolean) {
    this.store.sql('DELETE FROM parts WHERE box = ?', id);
    this.store.sql('DELETE FROM devices WHERE box = ?', id);
    if (all) this.store.sql('DELETE FROM boxes WHERE id = ?', id);
  }

  private count(day: string, requests: number, save: boolean) {
    const by = requests < EXACT ? 1 : Math.random() < 1 / SAMPLE ? SAMPLE : 0;
    if (by) this.store.sql('UPDATE days SET requests = requests + ?, saves = saves + ? WHERE day = ?', by, save ? by : 0, day);
  }
  private afford(id: string, cost: number) {
    const hour = Math.floor(this.now() / 36e5);
    if (hour !== this.hour) { this.hour = hour; this.spent.clear(); }
    const n = (this.spent.get(id) ?? 0) + cost;
    this.spent.set(id, n);
    return n <= LIMITS.hour;
  }

  async handle(req: Request, address: string): Promise<Response> {
    const url = new URL(req.url), day = this.day();
    this.morning(day);
    const requests = this.store.sql('SELECT requests FROM days WHERE day = ?', day)[0]!.requests as number;
    this.count(day, requests, req.method === 'PUT' || req.method === 'POST');
    if (url.pathname === '/v1/admin') return this.manage(req, address);

    const s = this.settings(), used = requests / s.daily;
    const poll = String(Math.round(s.poll * (used > .9 ? 20 : used > .75 ? 5 : used > .5 ? 2 : 1)));
    const say = (status: number, why?: string, more: Record<string, string> = {}, body?: Uint8Array) =>
      new Response(why ? JSON.stringify({ why }) : body ? body as BodyInit : null, { status, headers: { 'X-Poll': poll, 'Content-Type': why ? 'application/json' : 'application/octet-stream', ...more } });

    const m = /^\/v1\/box\/([0-9a-f]{32})(\/me)?$/.exec(url.pathname), key = /^Bearer ([\w-]{20,100})$/.exec(req.headers.get('Authorization') ?? '')?.[1];
    if (!m || !['GET', 'PUT', 'POST', 'DELETE'].includes(req.method)) return say(404, 'path');
    if (!key) return say(401, 'token');
    // Taking one's data back always works, even when nothing else does.
    if (s.mode === 'ended' && req.method !== 'DELETE') return say(410, 'ended');
    if (s.mode === 'paused' && req.method !== 'DELETE') return say(503, 'paused', { 'X-Poll': '300' });

    const id = m[1]!, saving = req.method === 'PUT' || req.method === 'POST';
    if (!this.afford(id, saving ? 3 : 1)) return say(429, 'often', { 'X-Poll': '600' });
    const token = await sha(key);
    let parts: Uint8Array[] | null = null;
    if (saving) {
      if (Number(req.headers.get('Content-Length') ?? 0) > LIMITS.box) return say(413, 'big');
      parts = split(new Uint8Array(await req.arrayBuffer()));
      if (!parts?.length) return say(400, 'parts');
      if (parts.some((p) => p.length > LIMITS.part) || parts.length > LIMITS.parts || parts.reduce((n, p) => n + p.length, 0) > LIMITS.box) return say(413, 'big');
    }
    const from = saving ? await sha(`${this.setting('salt')} ${address}`) : '';

    // From here on nothing waits, so no other request can come in between.
    const box = this.store.sql('SELECT * FROM boxes WHERE id = ?', id)[0] as unknown as Box | undefined;
    if (box && box.token !== token) return say(403, 'token');
    if (box?.gone) return say(410, 'gone');
    const tag = /^[0-9a-f]{8,32}$/.exec(req.headers.get('X-Device') ?? '')?.[0];

    if (req.method === 'DELETE') {
      if (!box) return say(204);
      if (m[2]) { if (tag) this.store.sql('DELETE FROM devices WHERE box = ? AND tag = ?', id, tag); return say(204); }
      this.store.atomic(() => {
        this.wipe(id, false);
        // The empty box stays for a year and tells the other devices.
        this.store.sql('UPDATE boxes SET gone = 1, size = 0, seen = ? WHERE id = ?', day, id);
        this.store.sql('UPDATE days SET gone = gone + 1 WHERE day = ?', day);
      });
      return say(204);
    }

    const base = req.headers.get('X-Base');
    if (!box) {
      if (req.method === 'GET' || base !== 'new') return say(404, 'none');
      const all = this.store.sql('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS size FROM boxes WHERE gone = 0')[0] as { n: number; size: number };
      if (s.mode === 'full' || all.n >= s.boxes || all.size > (this.o.space ?? Infinity)) return say(503, 'full');
      if (((this.store.sql('SELECT n FROM addresses WHERE hash = ?', from)[0]?.n as number | undefined) ?? 0) >= LIMITS.fresh) return say(429, 'often');
    } else if (saving && base !== `${box.epoch}-${box.last}`) return say(409, 'moved');

    if (saving) {
      const size = parts!.reduce((n, p) => n + p.length, 0), add = req.method === 'POST';
      if (add && (box!.size + size > LIMITS.box || box!.last - box!.base + 1 + parts!.length > LIMITS.parts)) return say(413, 'big');
      const first = (box?.last ?? 0) + 1, last = first + parts!.length - 1, epoch = box?.epoch ?? random();
      this.store.atomic(() => {
        if (box) {
          if (!add) this.store.sql('DELETE FROM parts WHERE box = ?', id);
          this.store.sql('UPDATE boxes SET base = ?, last = ?, size = ?, seen = ? WHERE id = ?', add ? box.base : first, last, add ? box.size + size : size, day, id);
        } else {
          this.store.sql('INSERT INTO boxes (id, token, epoch, base, last, size, made, seen, gone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)', id, token, epoch, first, last, size, day, day);
          this.store.sql('INSERT INTO addresses (hash, n) VALUES (?, 1) ON CONFLICT (hash) DO UPDATE SET n = n + 1', from);
          this.store.sql('UPDATE days SET fresh = fresh + 1 WHERE day = ?', day);
        }
        parts!.forEach((p, i) => this.store.sql('INSERT INTO parts (box, n, data) VALUES (?, ?, ?)', id, first + i, p));
      });
      return say(200, undefined, { 'X-Rev': `${epoch}-${last}`, 'X-Parts': String(last - (add ? box!.base : first) + 1), 'X-Devices': this.devices(id, tag, day) });
    }

    if (box!.seen !== day) this.store.sql('UPDATE boxes SET seen = ? WHERE id = ?', day, id);
    const head = { 'X-Rev': `${box!.epoch}-${box!.last}`, 'X-Parts': String(box!.last - box!.base + 1), 'X-Devices': this.devices(id, tag, day) };
    const [epoch, n] = (req.headers.get('X-Have') ?? '').split('-'), have = epoch === box!.epoch ? Number(n) : 0;
    if (have === box!.last) return say(204, undefined, head);
    // Whoever knows the state since it was last written as a whole only needs what came after.
    const full = !(have >= box!.base && have < box!.last);
    const rows = this.store.sql('SELECT data FROM parts WHERE box = ? AND n > ? ORDER BY n', id, full ? 0 : have);
    return say(200, undefined, { ...head, 'X-Full': full ? '1' : '0' }, join(rows.map((r) => new Uint8Array(r.data as ArrayBuffer | Uint8Array))));
  }

  /** Remembers the device and tells how many there are. A tag only means something within its pairing. */
  private devices(box: string, tag: string | undefined, day: string): string {
    const all = this.store.sql('SELECT tag, seen FROM devices WHERE box = ?', box), me = all.find((d) => d.tag === tag);
    if (!tag || me?.seen === day || (!me && all.length >= LIMITS.devices)) return String(all.length);
    this.store.sql('INSERT INTO devices (box, tag, seen) VALUES (?, ?, ?) ON CONFLICT (box, tag) DO UPDATE SET seen = excluded.seen', box, tag, day);
    return String(all.length + (me ? 0 : 1));
  }

  /* ---------- for the operator ---------- */

  private async manage(req: Request, address: string): Promise<Response> {
    const secret = this.o.admin;
    if (!secret || secret.length < 16) return Response.json({ why: 'off' }, { status: 404 });
    if (!this.afford(`admin ${address}`, 1) || (this.spent.get(`wrong ${address}`) ?? 0) > 20) return Response.json({ why: 'often' }, { status: 429 });
    if (await sha(req.headers.get('Authorization') ?? '') !== await sha(`Bearer ${secret}`)) { this.afford(`wrong ${address}`, 1); return Response.json({ why: 'token' }, { status: 403 }); }
    if (req.method === 'POST') {
      const wish = await req.json().catch(() => null) as (Partial<Settings> & { wipe?: boolean }) | null, s = this.settings();
      const fine = (n: unknown, min: number, max: number) => n === undefined || (typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max);
      if (!wish || (wish.mode !== undefined && !MODES.includes(wish.mode)) || !fine(wish.poll, 10, 3600) || !fine(wish.boxes, 0, 1e7) || !fine(wish.daily, 1000, 1e10)) return Response.json({ why: 'value' }, { status: 400 });
      if (wish.wipe) {
        if (s.mode !== 'ended') return Response.json({ why: 'mode' }, { status: 409 });
        this.store.atomic(() => { for (const x of ['parts', 'devices', 'boxes', 'addresses']) this.store.sql(`DELETE FROM ${x}`); });
      } else this.set('settings', JSON.stringify({ mode: wish.mode ?? s.mode, poll: wish.poll ?? s.poll, boxes: wish.boxes ?? s.boxes, daily: wish.daily ?? s.daily }));
    } else if (req.method !== 'GET') return new Response(null, { status: 405 });
    const one = (q: string, ...v: Value[]) => this.store.sql(q, ...v)[0]!, today = this.day();
    return Response.json({
      settings: this.settings(), space: Number.isFinite(this.o.space ?? Infinity) ? this.o.space : null,
      boxes: one('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS size, COALESCE(MAX(size), 0) AS largest FROM boxes WHERE gone = 0'),
      active: { today: one('SELECT COUNT(*) AS n FROM boxes WHERE seen = ? AND gone = 0', today).n, week: one('SELECT COUNT(*) AS n FROM boxes WHERE seen > ? AND gone = 0', this.day(7)).n, month: one('SELECT COUNT(*) AS n FROM boxes WHERE seen > ? AND gone = 0', this.day(30)).n },
      devices: this.store.sql('SELECT c AS devices, COUNT(*) AS boxes FROM (SELECT COUNT(*) AS c FROM devices GROUP BY box) GROUP BY c ORDER BY c'),
      days: this.store.sql('SELECT * FROM days ORDER BY day DESC LIMIT 60'),
    });
  }
}
