import sharp from 'sharp';
import { CARD_H, CARD_W, WORDS, hashCard, ones } from '../scanner/hash.ts';
import { shrink, toGray } from '../scanner/image.ts';

/**
 * One fingerprint per look, made from Scryfall's small pictures. Those come from its file server, which
 * has no request limit. Known fingerprints are kept, so later runs only load what is new.
 */
export async function fingerprints(sids: string[], known: Map<string, Uint32Array>, headers: Record<string, string>): Promise<Uint32Array> {
  const make = async (s: string): Promise<Uint32Array> => {
    for (let left = 2; ; left--) {
      try {
        const r = await fetch(`https://cards.scryfall.io/thumb/front/${s[0]}/${s[1]}/${s}.webp`, { headers, signal: AbortSignal.timeout(20_000) });
        if (!r.ok) throw new Error(String(r.status));
        const { data, info } = await sharp(Buffer.from(await r.arrayBuffer())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        // The same size as a straightened photo, so both lose the same detail.
        return hashCard(shrink(toGray(data, info.width, info.height, info.channels), CARD_W, CARD_H));
      } catch (e) { if (!left) throw e; }
    }
  };
  const out = new Uint32Array(sids.length * WORDS);
  const todo: number[] = [], kept: number[] = [];
  sids.forEach((s, i) => { const k = known.get(s); if (k?.some((x) => x)) { out.set(k, i * WORDS); kept.push(i); } else todo.push(i); });

  // Kept ones are passed on from build to build, so a mistake in them would never go away by itself.
  if (kept.length) {
    const sample = Array.from({ length: 40 }, () => kept[Math.floor(Math.random() * kept.length)]!);
    const off = await Promise.all(sample.map(async (i) => (await make(sids[i]!)).reduce((n, w, k) => n + ones(w ^ out[i * WORDS + k]!), 0)));
    const wrong = off.filter((n) => n > 60).length;
    console.log(`${kept.length} fingerprints kept, ${wrong} of ${sample.length} samples differ`);
    if (wrong > 4) throw new Error('The kept fingerprints do not match the pictures');
  }

  let next = 0, failed = 0;
  const work = async () => {
    while (next < todo.length) {
      const i = todo[next++]!;
      try { out.set(await make(sids[i]!), i * WORDS); } catch { failed++; }
      if (next % 10_000 === 0) console.log(`${next} of ${todo.length} pictures`);
    }
  };
  await Promise.all(Array.from({ length: 24 }, work));
  console.log(`${todo.length} new fingerprints, ${failed} failed`);
  if (failed > sids.length * 0.02) throw new Error(`${failed} pictures could not be loaded`);
  return out;
}
