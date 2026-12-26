/**
 * Builds the card catalogue the app downloads, from Scryfall's daily bulk files.
 *   npm run catalog                     download (cached for 20 h in .cache) and build all languages
 *   npm run catalog -- de fr            only these besides English
 *   npm run catalog -- --reuse URL      keep the catalogue published at URL while it is under a week old
 *                                       and refresh the prices only, so users do not load 26 MB every day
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
import { SCHEMA, packIds, packPrices, packScan, unpackScan } from '../src/data/schema.ts';
import type { CatalogFile, Manifest } from '../src/data/schema.ts';
import { RECIPE, WORDS } from '../scanner/hash.ts';
import { CoreBuilder, LangBuilder } from './convert.ts';
import { fetchCombos } from './combos.ts';
import { fingerprints } from './scan.ts';
import type { SfCard } from './convert.ts';
import { PRECONS_URL, lookup, precons } from './precons.ts';
import type { RawDeck } from './precons.ts';

const headers = { 'User-Agent': 'manahoard-catalog/1.0', Accept: 'application/json;q=0.9,*/*;q=0.8' };
const OUT = 'public/data';
const TMP = '.cache';
const SCAN_CACHE = `${TMP}/scan-${RECIPE}.bin`;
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

/** Fetches what is online now; null if there is nothing usable or it is time for a new catalogue. */
async function published(site: string): Promise<Manifest | null> {
  const base = new URL('data/', site.endsWith('/') ? site : `${site}/`);
  try {
    const r = await fetch(new URL('manifest.json', base), { headers });
    if (!r.ok) return null;
    const m = (await r.json()) as Manifest;
    const same = [...m.langs.map((l) => l.lang)].sort().join() === [...langs].sort().join();
    if (m.schema !== SCHEMA || !same || Date.now() - Date.parse(m.built) > 6.5 * 864e5) return null;
    for (const f of [m.core, ...m.langs]) {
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
async function knownFingerprints(): Promise<Map<string, Uint32Array>> {
  const out = new Map<string, Uint32Array>();
  const take = (b: Uint8Array) => { const { sids, hashes } = unpackScan(b); sids().forEach((s, i) => out.set(s, hashes.subarray(i * WORDS, (i + 1) * WORDS))); };
  if (existsSync(SCAN_CACHE)) take(readFileSync(SCAN_CACHE));
  else if (reuse) {
    try {
      const base = new URL('data/', reuse.endsWith('/') ? reuse : `${reuse}/`);
      const m = (await (await fetch(new URL('manifest.json', base), { headers })).json()) as Manifest;
      if (m.scan?.recipe === RECIPE) take(gunzipSync(Buffer.from(await (await fetch(new URL(m.scan.name, base), { headers })).arrayBuffer())));
    } catch { /* first build, or an older format */ }
  }
  return out;
}

/** A file of the copy that is online, by its place in the manifest. */
async function online(key: 'decks' | 'combos'): Promise<CatalogFile | undefined> {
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
async function comboBook(core: DatabaseSync): Promise<CatalogFile | undefined> {
  const kept = old && await online('combos');
  if (kept) return kept;
  try {
    const path = `${TMP}/combos.json`;
    if (!existsSync(path) || Date.now() - statSync(path).mtimeMs > 72e6) {
      const book = await fetchCombos(core, headers);
      if (book.combos.length < 5000) throw new Error(`only ${book.combos.length} combos are usable`);
      writeFileSync(path, JSON.stringify(book));
      console.log(`${book.combos.length} combos of ${book.cards.length} cards`);
    }
    return publish('combos', readFileSync(path));
  } catch (e) {
    console.warn(`::warning::No new combos: ${e instanceof Error ? e.message : e}`);
    return online('combos');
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
let base: Pick<Manifest, 'built' | 'source' | 'core' | 'langs'>;
if (old) {
  base = old;
  writeFileSync(db('core'), gunzipSync(readFileSync(`${OUT}/${old.core.name}`)));
  console.log(`Kept the catalogue of ${old.built}`);
} else {
  const all = await bulk('all_cards');
  const core = new CoreBuilder(db('core'));
  for await (const c of lines(cards.path)) core.add(c);
  core.finish().close();
  if (core.count < 90_000) throw new Error(`Only ${core.count} prints; something is wrong with the source`);
  const builders = new Map(langs.map((l) => [l, new LangBuilder(core, db(`lang-${l}`))]));
  for await (const c of lines(all.path, new RegExp(`"lang":"(${langs.join('|')})"`))) builders.get(c.lang)?.add(c);
  builders.forEach((b) => b.finish().close());
  builders.forEach((b, l) => console.log(`${l}: ${b.count} prints, ${b.missing} without a counterpart`));
  base = {
    built: new Date().toISOString(), source: cards.updated,
    core: publish('core', readFileSync(`${TMP}/core.sqlite`)), langs: langs.map((l) => publish(`lang-${l}`, readFileSync(`${TMP}/lang-${l}.sqlite`), l)),
  };
}

const file = new DatabaseSync(`${TMP}/core.sqlite`, { readOnly: true });
const rows = file.prepare('SELECT id, sid FROM print').all() as { id: number; sid: string }[];
const looks = (file.prepare('SELECT sid FROM look ORDER BY id').all() as { sid: string }[]).map((r) => r.sid);
const decks = await sold(file), combos = await comboBook(file);
file.close();
const at = new Map(rows.map((r) => [r.sid, r.id])), sids = Array.from({ length: rows.length + 1 }, () => '');
for (const r of rows) sids[r.id] = r.sid;
const regular = new Uint32Array(rows.length + 1), foil = new Uint32Array(rows.length + 1);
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
const hashes = await fingerprints(looks, known, headers);
const scan = packScan(looks, hashes);
writeFileSync(SCAN_CACHE, scan);
const manifest: Manifest = { schema: SCHEMA, ...{ built: base.built, source: base.source, core: base.core, langs: base.langs }, prices: { ...publish('prices', packPrices(regular, foil)), asOf: cards.updated }, ids: publish('ids', packIds(sids)), scan: { ...publish('scan', scan), recipe: RECIPE }, ...(decks ? { decks } : {}), ...(combos ? { combos } : {}) };
writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 1));
for (const f of [manifest.core, ...manifest.langs, manifest.prices, manifest.ids!, manifest.scan!, ...(decks ? [decks] : []), ...(combos ? [combos] : [])]) console.log(`${f.name} ${(f.size / 1e6).toFixed(2)} MB`);
console.log(`${rows.length} prints, ${priced} with a price`);
