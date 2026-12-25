import { RECTS, findCards, outline, turned } from './corners.ts';
import { HashIndex, hashPhoto } from './hash.ts';
import type { Hit } from './hash.ts';
import type { Gray, Quad } from './image.ts';

export interface Recognition {
  quad: Quad;
  hits: Hit[];
  /** Score of the best look and its lead over the next look that belongs to another card. */
  score: number; lead: number;
  upsideDown: boolean;
  ms: { corners: number; hash: number; search: number };
}

/** Measured in docs/DECISIONS.md: with this lead no wrong card was accepted. */
export const SURE = { score: 0.42, lead: 0.1 };
export const isSure = (r: Recognition) => r.score >= SURE.score && r.lead >= SURE.lead;

/** Both ends the search early: sure, and so similar that no other rectangle needs a try. */
const isPlain = (r: Recognition) => isSure(r) && r.score > 0.55;

/**
 * `cardOf` tells which card a look belongs to; other printings of the same card are no rivals. `known` is where a card
 * lay a moment ago. If it still does, that saves most of the work, but the corners are then only roughly right.
 */
export function recognise(photo: Gray, index: HashIndex, cardOf: ArrayLike<number>, known?: Pick<Recognition, 'quad' | 'upsideDown'> | null, now: () => number = () => performance.now()): Recognition | null {
  const ms = { corners: 0, hash: 0, search: 0 };
  let best: Recognition | null = null;
  const look = (quad: Quad, poses?: number) => {
    const t1 = now();
    const h = hashPhoto(photo, quad, poses);
    const t2 = now();
    const hits = index.find(h, poses ? 1 : 12);
    ms.hash += t2 - t1;
    ms.search += now() - t2;
    return hits;
  };
  const attempt = (quad: Quad, upsideDown: boolean) => {
    const hits = look(quad);
    const [first] = hits;
    if (!first) return;
    const rival = hits.find((x) => cardOf[x.look] !== cardOf[first.look]);
    if (!best || first.score > best.score) best = { quad, hits, score: first.score, lead: first.score - (rival?.score ?? 0.2), upsideDown, ms };
  };
  if (known) {
    attempt(known.quad, known.upsideDown);
    if (best && isPlain(best)) return best;
    best = null;
  }
  const t0 = now(), found = findCards(photo, 10);
  ms.corners = now() - t0;
  // A quick look at everything each rectangle could be; then a thorough one at the most promising.
  const ideas = found.flatMap((f, i) => RECTS.slice(0, i < 6 ? RECTS.length : 2).map((r) => ({ quad: outline(f.quad, r), upsideDown: false })));
  const rate = (list: typeof ideas) => {
    const out: ((typeof ideas)[0] & { score: number })[] = [];
    for (const x of list) {
      const score = look(x.quad, 1)[0]?.score ?? 0;
      out.push({ ...x, score });
      // That clear a match cannot be chance; no need to try the rest.
      if (score > 0.66) break;
    }
    return out.sort((a, b) => b.score - a.score);
  };
  let ranked = rate(ideas);
  if (ranked[0] && ranked[0].score < 0.5) ranked = [...ranked, ...rate(ideas.slice(0, RECTS.length * 3).map((x) => ({ quad: turned(x.quad), upsideDown: true })))].sort((a, b) => b.score - a.score);
  for (const x of ranked.slice(0, 5)) {
    attempt(x.quad, x.upsideDown);
    if (best && isPlain(best)) break;
  }
  if (!best && found[0]) return { quad: found[0].quad, hits: [], score: 0, lead: 0, upsideDown: false, ms };
  return best;
}
