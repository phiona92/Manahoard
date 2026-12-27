/**
 * Builds the card catalogue the app downloads, from Scryfall's daily bulk files.
 *   npm run catalog                     download (cached for 20 h in .cache) and build all languages
 *   npm run catalog -- de fr            only these besides English
 *   npm run catalog -- --reuse URL      keep the catalogue published at URL while it is under four weeks old
 *                                       and only publish what is new, so users do not load 30 MB every time
 *
 * Files are read line by line, so the 200 MB archive never sits in memory.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, gunzipSync, gzipSync } from 'node:zlib';
import { SCHEMA, packHashes, packIds, packPrices, packScan, unpackHashes, unpackScan } from '../src/data/schema.ts';
import type { CatalogFile, Manifest } from '../src/data/schema.ts';
import { RECIPE, WORDS } from '../scanner/hash.ts';
import { TILE_BYTES, TILE_RECIPE } from '../scanner/turbo/kernel.ts';
import { applyCore } from '../src/data/patch.ts';
import type { CorePatch } from '../src/data/patch.ts';
import { CoreBuilder, LangBuilder } from './convert.ts';
import { asDb, diffCore, diffLang, isEmpty } from './diff.ts';
import { fetchCombos } from './combos.ts';
import { fingerprints } from './scan.ts';
import type { SfCard } from './convert.ts';
import { PRECONS_URL, lookup, precons } from './precons.ts';
import type { RawDeck } from './precons.ts';

const headers = { 'User-Agent': 'manahoard-catalog/1.0', Accept: 'application/json;q=0.9,*/*;q=0.8' };
const OUT = 'public/data';
const TMP = '.cache';
const SCAN_CACHE = `${TMP}/scan-${RECIPE}.bin`, TURBO_CACHE = `${TMP}/turbo-${TILE_RECIPE}.bin`;
const argv = process.argv.slice(2);
const reuse = argv.includes('--reuse') ? argv[argv.indexOf('--reuse') + 1] : undefined;
const langs = argv.filter((a) => /^[a-z]{2,3}$/.test(a));
if (!langs.length) langs.push('de', 'fr', 'it', 'es', 'pt', 'ja', 'ko', 'ru', 'zhs', 'zht');

async function bulk(type: string): Promise<{ path: string; updated: string }> {
  const path = `${TMP}/${type}.jsonl.gz`;
  const stamp = `${path}.txt`;
  if (existsSync(path) && existsSync(stamp) && Date.now() - statSync(path).mtimeMs < 72e6) return { path, updated: readFileSync(stamp, 'utf8') };
  const meta = await fetch(`https://api.scryfall.com/bulk-data/${type}`, { headers });
  if (!meta.ok) throw new Error(`Scryfall answered ${meta.status} for the bulk list`);
  const { jsonl_download_uri, updated_at } = (await meta.json()) as { jsonl_download_uri: string; updated_at: string };
  const file = await fetch(jsonl_download_uri, { headers });
  if (!file.ok || !file.body) throw new Error(`Scryfall answered ${file.status} for ${jsonl_download_uri}`);
  await pipeline(Readable.fromWeb(file.body as never), createWriteStream(`${path}.part`));
  renameSync(`${path}.part`, path);
  writeFileSync(stamp, updated_at);
  return { path, updated: updated_at };
}

async function* lines(path: string, wanted?: RegExp) {
  for await (const line of createInterface({ input: createReadStream(path).pipe(createGunzip()), crlfDelay: Infinity })) {
    // Looking before parsing skips nine tenths of the work in the file with all languages.
    if (line.trim() && (!wanted || wanted.test(line))) yield JSON.parse(line) as SfCard;
  }
}

/** The hash in the name lets browsers cache forever and keeps old and new files apart. */
function publish(name: string, content: Uint8Array, lang?: string): CatalogFile {
  const gz = gzipSync(content, { level: 9 });
  const sha256 = createHash('sha256').update(gz).digest('hex');
  const file = `${name}-${sha256.slice(0, 10)}.bin`; // not .gz, or some hosts would unpack it on the way
  writeFileSync(`${OUT}/${file}`, gz);
  return { name: file, size: gz.length, sha256, ...(lang ? { lang } : {}) };
}

/** The catalogue itself is only built this often; in between, a small patch carries what is new. Must not be longer than the slowest pace in src/domain/pace.ts expects. */
const BASE_DAYS = 27.5;
/** A patch this large is no patch any more. */
const PATCH_LIMIT = 3e6;

/** Fetches what is online now; null if there is nothing usable or it is time for a new catalogue. */
async function published(site: string): Promise<Manifest | null> {
  const base = new URL('data/', site.endsWith('/') ? site : `${site}/`);
  try {
    const r = await fetch(new URL('manifest.json', base), { headers });
    if (!r.ok) return null;
    const m = (await r.json()) as Manifest;
    const same = [...m.langs.map((l) => l.lang)].sort().join() === [...langs].sort().join();
    if (m.schema !== SCHEMA || !same || Date.now() - Date.parse(m.built) > BASE_DAYS * 864e5) return null;
    for (const f of [m.core, ...m.langs, ...(m.patch ? [m.patch.core] : [])]) {
      const b = new Uint8Array(await (await fetch(new URL(f.name, base), { headers })).arrayBuffer());
      if (createHash('sha256').update(b).digest('hex') !== f.sha256) return null;
      writeFileSync(`${OUT}/${f.name}`, b);
    }
    return m;
  } catch (e) {
    console.warn(`Nothing to reuse: ${e instanceof Error ? e.message : e}`);
    return null;
  }
}

/** Fingerprints made earlier, here or for the published copy, so only new pictures have to be loaded. */
async function knownFingerprints(): Promise<{ hash: Map<string, Uint32Array>; tiles: Map<string, Uint8Array> }> {
  const out = new Map<string, Uint32Array>(), tiles = new Map<string, Uint8Array>();
  const take = (b: Uint8Array) => { const { sids, hashes } = unpackScan(b); sids().forEach((s, i) => out.set(s, hashes.subarray(i * WORDS, (i + 1) * WORDS))); };
  const takeTiles = (sids: string[], b: Uint8Array) => sids.forEach((s, i) => { if ((i + 1) * TILE_BYTES <= b.length) tiles.set(s, b.subarray(i * TILE_BYTES, (i + 1) * TILE_BYTES)); });
  if (existsSync(TURBO_CACHE)) { const x = unpackScan(readFileSync(TURBO_CACHE)); takeTiles(x.sids(), new Uint8Array(x.hashes.buffer)); }
  if (existsSync(SCAN_CACHE)) take(readFileSync(SCAN_CACHE));
  else if (reuse) {
    try {
      const base = new URL('data/', reuse.endsWith('/') ? reuse : `${reuse}/`);
      const m = (await (await fetch(new URL('manifest.json', base), { headers })).json()) as Manifest;
      if (m.scan?.recipe === RECIPE) {
        const get = async (f: CatalogFile) => gunzipSync(Buffer.from(await (await fetch(new URL(f.name, base), { headers })).arrayBuffer()));
        take(await get(m.scan));
        // The tiles stand in the same order, so they do not repeat which picture they belong to.
        if (m.turbo?.recipe === TILE_RECIPE) takeTiles(unpackScan(await get(m.scan)).sids(), await get(m.turbo));
        if (m.patch) { const p = JSON.parse((await get(m.patch.core)).toString()) as CorePatch, h = unpackHashes(p.hashes); p.look.forEach((r, i) => out.set(r[1] as string, h.subarray(i * WORDS, (i + 1) * WORDS))); if (m.turbo?.recipe === TILE_RECIPE && m.turboNew) takeTiles(p.look.map((r) => r[1] as string), await get(m.turboNew)); }
      }
    } catch { /* first build, or an older format */ }
  }
  return { hash: out, tiles };
}

/** A file of the copy that is online, by its place in the manifest. */
async function online(key: 'decks' | 'combos' | 'steps'): Promise<CatalogFile | undefined> {
  if (!reuse) return undefined;
  try {
    const base = new URL('data/', reuse.endsWith('/') ? reuse : `${reuse}/`);
    const f = ((await (await fetch(new URL('manifest.json', base), { headers })).json()) as Manifest)[key];
    if (!f) return undefined;
    const b = new Uint8Array(await (await fetch(new URL(f.name, base), { headers })).arrayBuffer());
    if (createHash('sha256').update(b).digest('hex') !== f.sha256) return undefined;
    writeFileSync(`${OUT}/${f.name}`, b);
    return f;
  } catch { return undefined; }
}

/** Combos are fetched as rarely as the catalogue is built: the file is large, and its owners pay for it. */
async function comboBook(core: DatabaseSync): Promise<{ combos?: CatalogFile; steps?: CatalogFile }> {
  const kept = async () => ({ combos: await online('combos'), steps: await online('steps') }), here = old && await kept();
  if (here?.combos && here.steps) return here;
  try {
    const path = `${TMP}/combos.json`, how = `${TMP}/steps.json`;
    if (!existsSync(path) || !existsSync(how) || Date.now() - statSync(path).mtimeMs > 72e6) {
      const { book, guide } = await fetchCombos(core, headers);
      if (book.combos.length < 5000) throw new Error(`only ${book.combos.length} combos are usable`);
      writeFileSync(how, JSON.stringify(guide));
      writeFileSync(path, JSON.stringify(book));
      console.log(`${book.combos.length} combos of ${book.cards.length} cards`);
    }
    return { combos: publish('combos', readFileSync(path)), steps: publish('steps', readFileSync(how)) };
  } catch (e) {
    console.warn(`::warning::No new combos: ${e instanceof Error ? e.message : e}`);
    return kept();
  }
}

/** Decks as they are sold. They are an extra: if the source is down, yesterday's stay, and prices still go out. */
async function sold(core: DatabaseSync): Promise<CatalogFile | undefined> {
  try {
    const path = `${TMP}/precons.json`;
    if (!existsSync(path) || Date.now() - statSync(path).mtimeMs > 72e6) {
      const r = await fetch(PRECONS_URL, { headers });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      writeFileSync(path, await r.text());
    }
    const { decks, dropped } = precons(JSON.parse(readFileSync(path, 'utf8')) as RawDeck[], lookup(core));
    if (decks.length < 700) throw new Error(`only ${decks.length} decks are usable`);
    console.log(`${decks.length} decks as sold, ${dropped.length} left out${dropped.length ? `: ${dropped.slice(0, 10).join(', ')}` : ''}`);
    return publish('decks', Buffer.from(JSON.stringify(decks)));
  } catch (e) {
    console.warn(`::warning::No new list of decks: ${e instanceof Error ? e.message : e}`);
  }
  return online('decks');
}

mkdirSync(TMP, { recursive: true });
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const old = reuse ? await published(reuse) : null;
const known = await knownFingerprints();
const cards = await bulk('default_cards');

const db = (name: string) => { const p = `${TMP}/${name}.sqlite`; rmSync(p, { force: true }); return p; };
// Today's catalogue is made in any case; either it replaces the one online, or only the difference goes out.
const all = await bulk('all_cards');
const core = new CoreBuilder(db('core'));
for await (const c of lines(cards.path)) core.add(c);
core.finish().close();
if (core.count < 90_000) throw new Error(`Only ${core.count} prints; something is wrong with the source`);
const builders = new Map(langs.map((l) => [l, new LangBuilder(core, db(`lang-${l}`))]));
for await (const c of lines(all.path, new RegExp(`"lang":"(${langs.join('|')})"`))) builders.get(c.lang)?.add(c);
builders.forEach((b) => b.finish().close());
builders.forEach((b, l) => console.log(`${l}: ${b.count} prints, ${b.missing} without a counterpart`));

const unzip = (f: CatalogFile) => gunzipSync(readFileSync(`${OUT}/${f.name}`));
const json = (x: unknown) => Buffer.from(JSON.stringify(x));
let base: Pick<Manifest, 'built' | 'source' | 'core' | 'langs' | 'patch'> | null = null;
/** The new looks of the patch, whose pictures still have to be read. */
let lookSids: string[] = [], patch: CorePatch | null = null;
/** The catalogue as devices will have it, patch included. */
let whole = `${TMP}/core.sqlite`;
if (old) {
  whole = db('whole');
  writeFileSync(whole, unzip(old.core));
  const online = new DatabaseSync(whole), today = new DatabaseSync(`${TMP}/core.sqlite`, { readOnly: true });
  const d = diffCore(online, today, old.patch ? JSON.parse(unzip(old.patch.core).toString()) as CorePatch : null);
  today.close();
  const parts = old.langs.map((f) => {
    writeFileSync(db('lang-online'), unzip(f));
    const a = new DatabaseSync(`${TMP}/lang-online.sqlite`), b = new DatabaseSync(`${TMP}/lang-${f.lang}.sqlite`, { readOnly: true }), x = diffLang(a, b, d.numbers);
    a.close(); b.close();
    return { lang: f.lang!, x };
  });
  const size = [d.patch, ...parts.map((p) => p.x)].reduce((n, x) => n + gzipSync(json(x)).length, 0);
  console.log(`Since ${old.built}: ${d.patch.oracle.length} cards and ${d.patch.print.length} prints new or changed, ${(size / 1e6).toFixed(2)} MB in all languages`);
  if (size < PATCH_LIMIT) {
    online.exec('PRAGMA journal_mode=OFF; BEGIN');
    applyCore(asDb(online), d.patch);
    online.exec('COMMIT');
    ({ patch, lookSids } = d);
    base = { built: old.built, source: old.source, core: old.core, langs: old.langs };
    if (!isEmpty(d.patch) || parts.some((p) => !isEmpty(p.x))) base.patch = { built: cards.updated, core: old.core, langs: parts.map((p) => publish(`patch-${p.lang}`, json(p.x), p.lang)) };
  } else whole = `${TMP}/core.sqlite`;
  online.close();
}
if (!base) {
  if (old) for (const f of [old.core, ...old.langs]) rmSync(`${OUT}/${f.name}`, { force: true });
  base = {
    built: new Date().toISOString(), source: cards.updated,
    core: publish('core', readFileSync(`${TMP}/core.sqlite`)), langs: langs.map((l) => publish(`lang-${l}`, readFileSync(`${TMP}/lang-${l}.sqlite`), l)),
  };
}
if (old?.patch) rmSync(`${OUT}/${old.patch.core.name}`, { force: true });

const file = new DatabaseSync(whole, { readOnly: true });
const rows = file.prepare('SELECT id, sid FROM print').all() as { id: number; sid: string }[];
const looks = (file.prepare('SELECT sid FROM look ORDER BY id').all() as { sid: string }[]).map((r) => r.sid);
const decks = await sold(file), { combos, steps } = await comboBook(file);
file.close();
const count = rows.reduce((n, r) => Math.max(n, r.id), 0) + 1;
const at = new Map(rows.map((r) => [r.sid, r.id])), sids = Array.from({ length: count }, () => '');
for (const r of rows) sids[r.id] = r.sid;
const regular = new Uint32Array(count), foil = new Uint32Array(count);
const cents = (s?: string | null) => (s ? Math.round(Number(s) * 100) : 0);
let priced = 0;
for await (const c of lines(cards.path)) {
  const p = at.get(c.id);
  if (!p) continue;
  regular[p] = cents(c.prices?.eur);
  foil[p] = cents(c.prices?.eur_foil);
  if (regular[p] || foil[p]) priced++;
}
if (priced < rows.length / 2) throw new Error(`Only ${priced} prints have a price; something is wrong with the source`);
const { hashes, tiles } = await fingerprints(looks, known, headers);
writeFileSync(SCAN_CACHE, packScan(looks, hashes));
writeFileSync(TURBO_CACHE, packScan(looks, new Uint32Array(tiles.buffer)));
// The scanner's file stays that of the catalogue; the new looks travel with the patch.
const settled = looks.length - lookSids.length, scan = packScan(looks.slice(0, settled), hashes.subarray(0, settled * WORDS));
if (patch && base.patch) base.patch.core = publish('patch-core', json({ ...patch, hashes: packHashes(hashes.subarray(settled * WORDS)) }));
const manifest: Manifest = { schema: SCHEMA, ...{ built: base.built, source: base.source, core: base.core, langs: base.langs, ...(base.patch ? { patch: base.patch } : {}) }, prices: { ...publish('prices', packPrices(regular, foil)), asOf: cards.updated }, ids: publish('ids', packIds(sids)), scan: { ...publish('scan', scan), recipe: RECIPE }, turbo: { ...publish('turbo', tiles.subarray(0, settled * TILE_BYTES)), recipe: TILE_RECIPE }, ...(lookSids.length ? { turboNew: publish('turbo-new', tiles.subarray(settled * TILE_BYTES)) } : {}), ...(decks ? { decks } : {}), ...(combos ? { combos } : {}), ...(steps ? { steps } : {}) };
writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 1));
for (const f of [manifest.core, ...manifest.langs, ...(manifest.patch ? [manifest.patch.core, ...manifest.patch.langs] : []), manifest.prices, manifest.ids!, manifest.scan!, manifest.turbo!, ...(manifest.turboNew ? [manifest.turboNew] : []), ...(decks ? [decks] : []), ...(combos ? [combos] : []), ...(steps ? [steps] : [])]) console.log(`${f.name} ${(f.size / 1e6).toFixed(2)} MB`);
console.log(`${rows.length} prints, ${priced} with a price`);
