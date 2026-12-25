/// <reference lib="webworker" />
import { toGray } from '../../scanner/image.ts';
import type { Quad } from '../../scanner/image.ts';
import { HashIndex } from '../../scanner/hash.ts';
import { isOldRead, readCopyright } from '../../scanner/copyright.ts';
import type { OldImprint } from '../../scanner/copyright.ts';
import { isRead, readLine } from '../../scanner/line.ts';
import type { Imprint, Reading } from '../../scanner/line.ts';
import { isClear, readTongue } from '../../scanner/typeline.ts';
import { isSure, recognise } from '../../scanner/recognise.ts';

/** The bottom of the card in full sharpness, a little more than the card itself. */
export interface Strip { rgba: Uint8ClampedArray; w: number; h: number; /** Pixels to a full card width. */ perCard: number; margin: number;
  /** The type line, see typeline.ts. */ kind: { rgba: Uint8ClampedArray; w: number; h: number; perCard: number } }
export type ToScanner = { type: 'read'; id: number; strip: Strip; options: Imprint[]; old: OldImprint[]; /** The card's English type and the languages it may be in. */ is: string; langs: string[] } | { type: 'index'; hashes: Uint32Array; cards: Int32Array } | { type: 'frame'; id: number; rgba: Uint8ClampedArray; w: number; h: number; /** Where the card already counted was last seen. */ known: Pick<Seen, 'quad' | 'upsideDown'> | null };
export interface Seen {
  id: number; quad: Quad | null; look: number | null; score: number; lead: number; sure: boolean; upsideDown: boolean;
  /** Milliseconds spent on corners, fingerprint and search. */
  ms: [number, number, number];
  hits: { look: number; score: number }[];
}
export interface Answer { type: 'read'; id: number; read: Settled | null; /** Languages whose words are on the type line; several can say the same. */ tongue: string[] | null }
/** `sure` is false where the reading is only the best guess. */
export type Settled = Reading & { sure: boolean };
let index: HashIndex | null = null;
let cards = new Int32Array();

self.onmessage = ({ data }: MessageEvent<ToScanner>) => {
  if (data.type === 'index') { index = new HashIndex(data.hashes); cards = data.cards as Int32Array<ArrayBuffer>; return; }
  if (data.type === 'read') {
    const { rgba, w, h, perCard, margin } = data.strip;
    let read: Settled | null = null;
    try {
      const g = toGray(rgba, w, h), now = readLine(g, perCard, data.options, margin);
      if (now) read = { ...now, sure: isRead(now) };
      if (!read?.sure) { const old = readCopyright(g, perCard, data.old, margin); if (old && (isOldRead(old) || old.score >= 0.5)) read = { ...old, sure: isOldRead(old) }; }
    } catch { /* then the user has to look */ }
    let tongue: string[] | null = null;
    if (!read?.lang) try { const k = data.strip.kind, r = readTongue(toGray(k.rgba, k.w, k.h), k.perCard, data.is, data.langs); if (r && isClear(r, data.langs.length)) tongue = r.ranked[0]!.langs; } catch { /* the setting decides */ }
    return self.postMessage({ type: 'read', id: data.id, read, tongue } satisfies Answer);
  }
  if (!index) return;
  const { known } = data;
  const r = recognise(toGray(data.rgba, data.w, data.h), index, cards, known?.quad ? { quad: known.quad, upsideDown: known.upsideDown } : null);
  const seen: Seen = r ? {
    // Looks are numbered from 1 in the catalogue.
    id: data.id, quad: r.quad, look: r.hits[0] ? r.hits[0].look + 1 : null, score: r.score, lead: r.lead, sure: isSure(r), upsideDown: r.upsideDown,
    ms: [r.ms.corners, r.ms.hash, r.ms.search], hits: r.hits.slice(0, 5).map((h) => ({ look: h.look + 1, score: Math.round(h.score * 1000) / 1000 })),
  } : { id: data.id, quad: null, look: null, score: 0, lead: 0, sure: false, upsideDown: false, ms: [0, 0, 0], hits: [] };
  self.postMessage(seen);
};
