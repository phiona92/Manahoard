/**
 * Builds the card catalogue the app downloads, from Scryfall's daily bulk files.
 *   npm run catalog                 download (cached for 24 h in .cache) and build English plus German
 *   npm run catalog -- de fr        choose the extra languages
 *
 * Files are read line by line, so the 200 MB archive never sits in memory.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, gzipSync } from 'node:zlib';
import { SCHEMA } from '../src/data/schema.ts';
import type { CatalogFile, Manifest } from '../src/data/schema.ts';
import { CoreBuilder, LangBuilder } from './convert.ts';
import type { SfCard } from './convert.ts';

const headers = { 'User-Agent': 'manahoard-catalog/1.0', Accept: 'application/json;q=0.9,*/*;q=0.8' };
const OUT = 'public/data';
const TMP = '.cache';
const langs = process.argv.slice(2).filter((a) => /^[a-z]{2,3}$/.test(a));
if (!langs.length) langs.push('de');

async function bulk(type: string): Promise<{ path: string; updated: string }> {
  const path = `${TMP}/${type}.jsonl.gz`;
  const stamp = `${path}.txt`;
  if (existsSync(path) && existsSync(stamp) && Date.now() - statSync(path).mtimeMs < 864e5) return { path, updated: readFileSync(stamp, 'utf8') };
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

mkdirSync(TMP, { recursive: true });
mkdirSync(OUT, { recursive: true });
const [cards, all] = await Promise.all([bulk('default_cards'), bulk('all_cards')]);

const db = (name: string) => { const p = `${TMP}/${name}.sqlite`; rmSync(p, { force: true }); return p; };
const core = new CoreBuilder(db('core'));
for await (const c of lines(cards.path)) core.add(c);
core.finish().close();
const builders = new Map(langs.map((l) => [l, new LangBuilder(core, db(`lang-${l}`))]));
for await (const c of lines(all.path, new RegExp(`"lang":"(${langs.join('|')})"`))) builders.get(c.lang)?.add(c);
builders.forEach((b) => b.finish().close());

if (core.count < 90_000) throw new Error(`Only ${core.count} prints; something is wrong with the source`);

/** The hash in the name lets browsers cache forever and keeps old and new files apart. */
function publish(name: string, lang?: string): CatalogFile {
  const gz = gzipSync(readFileSync(`${TMP}/${name}.sqlite`), { level: 9 });
  const sha256 = createHash('sha256').update(gz).digest('hex');
  const file = `${name}-${sha256.slice(0, 10)}.bin`; // not .gz, or some hosts would unpack it on the way
  writeFileSync(`${OUT}/${file}`, gz);
  return { name: file, size: gz.length, sha256, ...(lang ? { lang } : {}) };
}
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const manifest: Manifest = {
  schema: SCHEMA, version: new Date().toISOString(), source: cards.updated,
  core: publish('core'), langs: langs.map((l) => publish(`lang-${l}`, l)),
};
writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 1));
console.log(`${core.count} prints, core ${(manifest.core.size / 1e6).toFixed(1)} MB`);
manifest.langs.forEach((f) => { const b = builders.get(f.lang!)!; console.log(`${f.lang}: ${b.count} prints, ${b.missing} without a counterpart, ${(f.size / 1e6).toFixed(1)} MB`); });
