/**
 * Combos from commanderspellbook.com. The site publishes all of them as one file and asks for credit and a link back,
 * see backend.commanderspellbook.com/schema. Unpacked that is more than 800 MB, so it is read piece by piece.
 */
import type { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { OUTCOMES, outcomeOf } from '../src/domain/combos.ts';
import type { Book, Guide } from '../src/domain/combos.ts';

export const COMBOS_URL = 'https://json.commanderspellbook.com/variants.json.gz';
/** So rarely played that nobody would miss them; with two cards all count, because the brackets ask for those. */
const PLAYED = 60;

export interface RawCombo { id: string; status: string; spoiler?: boolean; popularity?: number | null; bracket?: number | null; legalities: { commander?: boolean };
  uses: { card: { name: string; oracleId: string }; quantity: number; mustBeCommander: boolean; zoneLocations?: string[]; battlefieldCardState?: string; exileCardState?: string; graveyardCardState?: string; libraryCardState?: string }[]; requires: { template: { name: string } }[]; produces: { feature: { name: string; status: string } }[];
  description?: string; easyPrerequisites?: string; notablePrerequisites?: string; manaNeeded?: string }

/** The objects of the first list called `key`, one by one, without ever holding the whole file. */
export async function* itemsOf<T>(chunks: AsyncIterable<Uint8Array>, key: string): AsyncGenerator<T> {
  const mark = Buffer.from(`"${key}"`);
  let rest: Buffer = Buffer.alloc(0), inside = false, i = 0, start = -1, depth = 0, quoted = false, skip = false;
  for await (const c of chunks) {
    rest = rest.length ? Buffer.concat([rest, c]) : Buffer.from(c);
    if (!inside) {
      const at = rest.indexOf(mark), open = at < 0 ? -1 : rest.indexOf(0x5b, at);
      if (open < 0) { if (at < 0) rest = rest.subarray(-mark.length); continue; }
      inside = true;
      i = open + 1;
    }
    for (; i < rest.length; i++) {
      const b = rest[i]!;
      if (skip) skip = false;
      else if (quoted) { if (b === 0x5c) skip = true; else if (b === 0x22) quoted = false; } else if (b === 0x22) quoted = true;
      else if (b === 0x7b) { if (!depth++) start = i; } else if (b === 0x7d) { if (!--depth) { yield JSON.parse(rest.toString('utf8', start, i + 1)) as T; start = -1; } } else if (b === 0x5d && !depth) return;
    }
    // Keep the unfinished object only.
    const from = start < 0 ? rest.length : start;
    rest = rest.subarray(from);
    i -= from;
    if (start >= 0) start = 0;
  }
}

/** The file as text. Depending on who asks, its server packs it once or says so in a header, and then `fetch` has unpacked it already. */
export async function* unpacked(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  const it = chunks[Symbol.asyncIterator](), first = await it.next();
  if (first.done) return;
  const all = async function* () { yield first.value; for (let x = await it.next(); !x.done; x = await it.next()) yield x.value; };
  yield* first.value[0] === 0x1f && first.value[1] === 0x8b ? Readable.from(all()).pipe(createGunzip()) as AsyncIterable<Uint8Array> : all();
}

const lines = (...s: (string | undefined)[]) => s.flatMap((x) => (x ?? '').split('\n')).map((x) => x.trim()).filter(Boolean).join('\n');
/** How it works, as the site tells it. */
const howOf = (v: RawCombo): Guide[string] => [
  lines(v.description), lines(v.easyPrerequisites, v.notablePrerequisites, ...v.uses.flatMap((u) => [u.battlefieldCardState, u.exileCardState, u.graveyardCardState, u.libraryCardState].map((x) => x && `${u.card.name} ${x}.`))),
  (v.manaNeeded ?? '').trim(), v.uses.map((u) => (u.zoneLocations ?? []).join('')),
];

/** Keeps what a Commander deck of our catalogue can use, the most played first. */
export async function condense(raw: AsyncIterable<RawCombo>, known: (oracleId: string) => { name: string; ci: number } | undefined, at: string): Promise<{ book: Book; guide: Guide }> {
  const book: Book = { at, cards: [], needs: [], combos: [] }, cards = new Map<string, number>(), needs = new Map<string, number>(), all: { played: number; c: Book['combos'][0] }[] = [], guide: Guide = {};
  for await (const v of raw) {
    const pair = v.uses.length === 2 && !v.requires.length;
    // The site marks as "standalone" what wins or nearly does. For two cards, endless triggers and locks matter to the brackets as well.
    const ends = (f: (name: string, status: string) => boolean) => v.produces.filter((p) => f(p.feature.name, p.feature.status)).map((p) => outcomeOf(p.feature.name)), main = ends((_, s) => s === 'S');
    const results = [...main, ...(!pair ? [] : [...(main.length ? [] : ends((n) => /infinite/i.test(n))), ...ends((n) => ['lock', 'lands'].includes(outcomeOf(n)))])].map((o) => OUTCOMES.indexOf(o));
    if (v.status !== 'OK' || v.spoiler || !v.legalities.commander || !results.length || v.uses.length < 2 || v.uses.length > 5 || v.uses.some((u) => u.quantity > 1)) continue;
    if (!pair && (v.popularity ?? 0) < PLAYED) continue;
    const found = v.uses.map((u) => ({ u, k: known(u.card.oracleId) }));
    if (found.some((x) => !x.k)) continue;
    const place = <K>(m: Map<K, number>, k: K, add: () => void) => { let n = m.get(k); if (n === undefined) { m.set(k, n = m.size); add(); } return n; };
    const ids = found.map(({ k }) => place(cards, k!.name, () => book.cards.push([k!.name, k!.ci])));
    guide[v.id] = howOf(v);
    all.push({ played: v.popularity ?? 0, c: [v.id, ids, results.reduce((m, r) => m | (1 << r), 0), v.requires.map((r) => place(needs, r.template.name, () => book.needs.push(r.template.name))), ids.filter((_, i) => v.uses[i]!.mustBeCommander), ...(pair && v.bracket != null ? [v.bracket] as [number] : [] as [])] });
  }
  book.combos = all.sort((a, b) => b.played - a.played || (a.c[0] < b.c[0] ? -1 : 1)).map((x) => x.c);
  return { book, guide };
}

export async function fetchCombos(core: DatabaseSync, headers: Record<string, string>): Promise<{ book: Book; guide: Guide }> {
  const r = await fetch(COMBOS_URL, { headers });
  if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
  const cards = new Map((core.prepare('SELECT oid, name, ci FROM oracle WHERE kind = 0').all() as { oid: string; name: string; ci: number }[]).map((x) => [x.oid, x]));
  return condense(itemsOf<RawCombo>(unpacked(Readable.fromWeb(r.body as never)), 'variants'), (id) => cards.get(id), new Date().toISOString());
}
