/**
 * What paired devices share: one secret, from which everything else is derived. The server gets a name for the
 * letterbox and a token to open it, but never the secret or the key, so it cannot read what lies inside.
 */
import { PARTS } from './sync.ts';
import type { State } from './sync.ts';

/* ---------- the code ---------- */

/** No I, L, O or U, which are easily mixed up or make words. */
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const SECRET = 16;
/** Catches typing mistakes. */
const check = (b: Uint8Array) => { let h = 0x811c9dc5; for (const x of b) h = Math.imul(h ^ x, 0x01000193) >>> 0; return (h ^ (h >>> 15)) & 4095; };

/** 16 bytes and 12 bits to check them make 28 letters. */
export function toCode(secret: Uint8Array): string {
  let bits = 0n;
  for (const x of secret) bits = (bits << 8n) | BigInt(x);
  bits = (bits << 12n) | BigInt(check(secret));
  let s = '';
  for (let i = 0; i < 28; i++) { s = ABC[Number(bits & 31n)] + s; bits >>= 5n; }
  return s.match(/.{4}/g)!.join('-');
}
export function fromCode(text: string): Uint8Array | null {
  const s = (linkIn(text) ?? text).toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (s.length !== 28 || [...s].some((c) => !ABC.includes(c))) return null;
  let bits = 0n;
  for (const c of s) bits = (bits << 5n) | BigInt(ABC.indexOf(c));
  const sum = Number(bits & 4095n), b = new Uint8Array(SECRET);
  bits >>= 12n;
  for (let i = SECRET - 1; i >= 0; i--) { b[i] = Number(bits & 255n); bits >>= 8n; }
  return bits === 0n && check(b) === sum ? b : null;
}
/** As a link, so that a phone's own camera opens Manahoard instead of searching the web for the secret. What follows # never reaches a server. */
export const linkIn = (text: string): string | null => /#pair=([\w-]+)/.exec(text)?.[1] ?? null;
export const newSecret = () => crypto.getRandomValues(new Uint8Array(SECRET));

/* ---------- keys ---------- */

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
export interface Keys { box: string; token: string; key: CryptoKey; /** Name of this device, only good for counting within the pairing. */ tag: string }
export async function keysOf(secret: Uint8Array, device: string): Promise<Keys> {
  const root = await crypto.subtle.importKey('raw', secret as BufferSource, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const how = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: new TextEncoder().encode(`manahoard ${info}`) });
  const bits = async (info: string, n: number) => hex(new Uint8Array(await crypto.subtle.deriveBits(how(info), root, n)));
  const [box, token, tag, key] = await Promise.all([bits('box', 128), bits('token', 256), bits(`device ${device}`, 64),
    crypto.subtle.deriveKey(how('key'), root, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])]);
  return { box, token, tag, key };
}

/* ---------- parts ---------- */

/** First byte of a part. A newer app would write another number. */
const FORMAT = 1;
const pipe = async (b: Uint8Array, s: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(s as never)).arrayBuffer());

export async function seal(s: State, k: Keys): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12)), text = await pipe(new TextEncoder().encode(JSON.stringify(s)), new CompressionStream('gzip'));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(`${FORMAT} ${k.box}`) }, k.key, text as BufferSource));
  const out = new Uint8Array(13 + body.length);
  out[0] = FORMAT; out.set(iv, 1); out.set(body, 13);
  return out;
}
export async function unseal(b: Uint8Array, k: Keys): Promise<State> {
  if (b[0] !== FORMAT) throw new Error('version');
  const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(1, 13), additionalData: new TextEncoder().encode(`${FORMAT} ${k.box}`) }, k.key, b.slice(13));
  const d = JSON.parse(new TextDecoder().decode(await pipe(new Uint8Array(text), new DecompressionStream('gzip')))) as State;
  if (!PARTS.every((p) => Array.isArray(d[p]))) throw new Error('format');
  return d;
}

/** Entries per part. Keeps each well below what the server takes in one piece. */
const SLICE = 8000;
type Entry = { id: string; at: string };
export function slices(s: State): State[] {
  const n = Math.max(1, Math.ceil(Math.max(...PARTS.map((k) => s[k].length)) / SLICE));
  return Array.from({ length: n }, (_, i) => ({ ...Object.fromEntries(PARTS.map((k) => [k, s[k].slice(i * SLICE, (i + 1) * SLICE)])) as unknown as State, ...(s.resetAt ? { resetAt: s.resetAt } : {}) }));
}
/** Puts parts together without judging what counts; only `merge` with everything at hand can do that. */
export function gather(parts: State[]): State {
  const out: Record<string, Entry[]> = {};
  for (const k of PARTS) {
    const all = new Map<string, Entry>();
    for (const p of parts) for (const x of p[k] as Entry[]) { const y = all.get(x.id); if (!y || x.at > y.at) all.set(x.id, x); }
    out[k] = [...all.values()];
  }
  const resetAt = parts.map((p) => p.resetAt ?? '').sort().at(-1);
  return { ...out as unknown as State, ...(resetAt ? { resetAt } : {}) };
}

/** What the letterbox is known to hold: each entry with its time. */
export type Known = Map<string, string>;
export function learn(known: Known, s: State): Known {
  for (const k of PARTS) for (const x of s[k] as Entry[]) { const id = `${k} ${x.id}`, at = known.get(id); if (!at || x.at > at) known.set(id, x.at); }
  if (s.resetAt && s.resetAt > (known.get('reset') ?? '')) known.set('reset', s.resetAt);
  return known;
}
/** What is new here, or null if nothing is. After a reset everything is written anew, so that the old is really gone. */
export function news(s: State, known: Known): State | 'all' | null {
  if ((s.resetAt ?? '') !== (known.get('reset') ?? '')) return 'all';
  const out = Object.fromEntries(PARTS.map((k) => [k, (s[k] as Entry[]).filter((x) => x.at > (known.get(`${k} ${x.id}`) ?? ''))])) as unknown as State;
  const n = PARTS.reduce((a, k) => a + out[k].length, 0);
  return !n ? null : n > SLICE ? 'all' : { ...out, ...(s.resetAt ? { resetAt: s.resetAt } : {}) };
}
