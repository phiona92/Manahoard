/// <reference lib="webworker" />
import kernelUrl from '../../scanner/turbo/kernel.wasm?url';
import type { Quad } from '../../scanner/image.ts';
import { Finder } from '../../scanner/turbo/find.ts';
import { Kernel } from '../../scanner/turbo/kernel.ts';
import { mul } from '../../scanner/turbo/plane.ts';
import type { Mat } from '../../scanner/turbo/plane.ts';
import { Tables } from '../../scanner/turbo/table.ts';

export type ToTurbo = { type: 'index'; tiles: Uint8Array; cards: Int32Array } | { type: 'frame'; rgba: Uint8ClampedArray; w: number; h: number; /** How the picture has moved since the last one, in shares of its width. */ moved: Mat | null } | { type: 'forget' };
/** A card in the picture. Its key stays the same from picture to picture. */
export interface Mark { key: number; quad: Quad; /** The lowest line is in sight. */ foot: boolean }
export interface Glance {
  type: 'seen'; cards: Mark[]; doubts: Mark[];
  /** What has to be written down: new cards, new places without a name, and such places that have got one after all. */
  fresh: { key: number; look: number; /** Another printing looks much the same. */ rival: boolean; quad: Quad }[]; unnamed: { key: number; looks: number[]; quad: Quad }[]; solved: { doubt: number; item: number }[]; /** Written down twice, but only one card. */ twins: { gone: number; kept: number }[];
  /** Cards counted on this table. */ count: number; ms: number;
}
export type FromTurbo = Glance | { type: 'ready' } | { type: 'failed' };

/** Places read per picture once the table is known. What is left over has its turn in the next one. */
const BUDGET = 70;
let finder: Finder | null = null;
const tables = new Tables(), post = (m: FromTurbo) => self.postMessage(m);

self.onmessage = async ({ data }: MessageEvent<ToTurbo>) => {
  if (data.type === 'forget') return tables.forget();
  if (data.type === 'index') {
    try {
      const r = await fetch(kernelUrl);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      finder = new Finder(new Kernel(await WebAssembly.compile(await r.arrayBuffer()), data.tiles), data.cards);
      post({ type: 'ready' });
    } catch { post({ type: 'failed' }); }
    return;
  }
  const { rgba, w, h, moved } = data, d = new Uint8Array(w * h);
  for (let i = 0, k = 0; i < d.length; i++, k += 4) d[i] = (77 * rgba[k]! + 150 * rgba[k + 1]! + 29 * rgba[k + 2]!) >> 8;
  const px = moved && mul([w, 0, 0, 0, w, 0, 0, 0, 1], mul(moved, [1 / w, 0, 0, 0, 1 / w, 0, 0, 0, 1])), known = tables.known(px);
  const shot = finder!.run({ d, w, h }, { known, doubts: true, moved: px, ...(known.length ? { budget: BUDGET } : {}) }), news = tables.see(shot, w, h);
  post({
    type: 'seen', count: tables.count, ms: shot.ms, solved: news.solved, twins: news.twins,
    cards: tables.cards.map((x) => ({ key: x.key, quad: x.q!, foot: x.foot })), doubts: tables.doubts.map((x) => ({ key: x.key, quad: x.q!, foot: false })),
    fresh: news.cards.map((x) => ({ key: x.key, look: x.look + 1, rival: x.rival, quad: x.q! })), unnamed: news.doubts.map((x) => ({ key: x.key, looks: x.looks.map((l) => l + 1), quad: x.q! })),
  });
};
