import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { CARD_H, CARD_W, WORDS, hashCard, ones } from '../scanner/hash.ts';
import { shrink, toGray } from '../scanner/image.ts';
import { Kernel, TILE_BYTES } from '../scanner/turbo/kernel.ts';
import { RASTER_H, RASTER_W } from '../scanner/turbo/plane.ts';

interface Prints { hash: Uint32Array; tiles: Uint8Array }

/**
 * Looks that seem to be everywhere: joke cards, blank ones and drawings of cards within cards. In tests on artificial
 * tables they were by far the most frequent wrong answer for places where no card was, so finding many cards at once
 * leaves them out. Scanning one by one knows them.
 */
const EVERYWHERE = new Set(`
02a14c29-0b59-45ce-96b6-ca12f8bdf234 03ece5ca-bf16-4738-a9cf-89c43f8d4262 058d4706-b581-4f9f-a096-8061419893da
070d99d0-29c4-4bd6-9c7a-6635122d84b9 19720530-eaf8-4252-9ded-a3b7dc6e19e4 1f92b36d-b723-4d07-9c93-5954e7559d25
2067d653-57bf-45f0-9e91-9e2f4d4c9d02 22c26e44-e129-4c4d-b552-3cc8774ce1a4 2e3425e9-d369-4e26-b9fb-4193bf5d3e5a
3471b267-4ca0-4fbc-bb81-4cfcce0ed2e4 35c52c52-7749-48c7-be46-cd3914ee3e97 38f2371f-fc9f-4fe9-b6a0-43c966289066
3d9ffb14-ff9d-4caf-a6ab-1d4d601555e8 4a44bec7-23ec-464f-8e98-f90b06068cdf 4a514c27-865f-48f2-baea-f8f159e2addc
7510da0f-bf8b-479a-8343-f7d1200dce2c 75e3523c-7cd0-4b7f-b39c-4326ae4641cf 844a97dc-cbf9-4b9b-9b49-10113197e563
8625b50d-474d-46dd-af84-0b267ed5fab3 8cef2ecb-4c23-4af8-940e-86a381e92330 8f8c96b0-48fc-4564-9efa-476f969634ff
9870a34b-8d14-4e5c-a540-ba11e9d9537f 9f20754e-14be-4fed-bdc8-af973c3fc626 a6b2155b-b875-4ca4-9eca-1baf6e9a37c7
b2ab2d15-c0c6-44b8-a5e0-b5c91938097a b9ccd6f1-7a0a-413d-aed9-533eddcd074a bcfdcd78-bba0-4b0b-b72f-fe8c918756e8
be3293bf-a5f7-4cfc-9b31-cc8272639b14 c2d79e5d-f5f4-49ec-8d34-ddb71026156b cabb2974-e10b-4ef5-a390-52a8092d9c40
cb02f45f-6b44-4cc1-a42d-40dd51639c32 cb38c0dc-c945-447f-9bca-62af1dc1f2c3 d7e00b12-ffb5-458b-8f32-4a320e5fe888
dabbc86d-4881-4713-b901-0b89cb324218 eb41631e-3545-4dc3-861e-1dbe3d82898b effd421c-f791-41de-8272-955f7f963f9d
f00d01be-4fa5-4fb1-8c0e-d6ea9ef726af fa81d58e-2157-46e1-8c22-2ca59ccd230c fc3191cb-7213-41d6-98d8-0330dbc86449
fd836214-3995-4912-a527-4ddfa975bb91 ffe217cd-6773-48b8-851e-46bdb6c48346
`.trim().split(/\s+/));

/**
 * Two kinds of fingerprint per look, for one card and for many at once, made from Scryfall's small pictures. Those come
 * from its file server, which has no request limit. Known fingerprints are kept, so later runs only load what is new.
 */
export async function fingerprints(sids: string[], known: { hash: Map<string, Uint32Array>; tiles: Map<string, Uint8Array> }, headers: Record<string, string>): Promise<{ hashes: Uint32Array; tiles: Uint8Array }> {
  const kernel = new Kernel(new WebAssembly.Module(readFileSync(new URL('../scanner/turbo/kernel.wasm', import.meta.url))), new Uint8Array(0));
  const make = async (s: string): Promise<Prints> => {
    for (let left = 2; ; left--) {
      try {
        const r = await fetch(`https://cards.scryfall.io/thumb/front/${s[0]}/${s[1]}/${s}.webp`, { headers, signal: AbortSignal.timeout(20_000) });
        if (!r.ok) throw new Error(String(r.status));
        const { data, info } = await sharp(Buffer.from(await r.arrayBuffer())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        // The same size as a straightened photo, so both lose the same detail.
        const g = toGray(data, info.width, info.height, info.channels);
        const card = shrink(g, CARD_W, CARD_H);
        return { hash: hashCard(card), tiles: kernel.tilesOf(shrink(card, RASTER_W, RASTER_H).d.map(Math.round)) };
      } catch (e) { if (!left) throw e; }
    }
  };
  const out = new Uint32Array(sids.length * WORDS), tiles = new Uint8Array(sids.length * TILE_BYTES);
  const todo: number[] = [], kept: number[] = [];
  sids.forEach((s, i) => {
    const k = known.hash.get(s), t = known.tiles.get(s), a = !!k?.some((x) => x), b = EVERYWHERE.has(s) || !!t?.some((x) => x);
    if (a) out.set(k!, i * WORDS);
    if (b && t) tiles.set(t, i * TILE_BYTES);
    if (a && b) kept.push(i); else todo.push(i);
  });

  // Kept ones are passed on from build to build, so a mistake in them would never go away by itself.
  if (kept.length) {
    const sample = Array.from({ length: 40 }, () => kept[Math.floor(Math.random() * kept.length)]!);
    const off = await Promise.all(sample.map(async (i) => { const m = await make(sids[i]!); return Math.max(m.hash.reduce((n, w, k) => n + ones(w ^ out[i * WORDS + k]!), 0), EVERYWHERE.has(sids[i]!) ? 0 : m.tiles.reduce((n, b, k) => n + ones(b ^ tiles[i * TILE_BYTES + k]!), 0) / 3); }));
    const wrong = off.filter((n) => n > 60).length;
    console.log(`${kept.length} fingerprints kept, ${wrong} of ${sample.length} samples differ`);
    if (wrong > 4) throw new Error('The kept fingerprints do not match the pictures');
  }

  let next = 0, failed = 0;
  const work = async () => {
    while (next < todo.length) {
      const i = todo[next++]!;
      try { const m = await make(sids[i]!); out.set(m.hash, i * WORDS); if (!EVERYWHERE.has(sids[i]!)) tiles.set(m.tiles, i * TILE_BYTES); } catch { failed++; }
      if (next % 10_000 === 0) console.log(`${next} of ${todo.length} pictures`);
    }
  };
  await Promise.all(Array.from({ length: 24 }, work));
  console.log(`${todo.length} new fingerprints, ${failed} failed`);
  if (failed > sids.length * 0.02) throw new Error(`${failed} pictures could not be loaded`);
  return { hashes: out, tiles };
}
