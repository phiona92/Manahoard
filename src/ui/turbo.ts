import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Follow, TINY, travel } from '../../scanner/turbo/follow.ts';
import { UNIT, inv, mul } from '../../scanner/turbo/plane.ts';
import type { Mat } from '../../scanner/turbo/plane.ts';
import type { Quad } from '../../scanner/image.ts';
import type { Bytes } from '../../scanner/turbo/find.ts';
import { catalogReady, turboIndex } from '../data/client.ts';
import type { FromTurbo, Glance, ToTurbo } from '../data/turboWorker.ts';
import type { Strip } from '../data/scanWorker.ts';
import { canvas, cut, jpeg, strips } from './camera.ts';

/** Long side of the picture the cards are looked for in. */
const WORK = 1280;
/** Pixels a card has to be wide in the camera picture before its small print can be read. */
const LEGIBLE = 330;
/** Shares of the width the picture may move between two glimpses. Faster than that it is blurred. */
const FAST = 0.012;
/** Pictures without anything new until it slows down, and milliseconds between two pictures then. */
const QUIET = 6, REST = 400;

export interface News { fresh: Glance['fresh']; solved: Glance['solved']; twins: Glance['twins']; unnamed: (Glance['unnamed'][number] & { photo: ArrayBuffer })[] }
export type Small = { key: number; line: ArrayBuffer; strip: Strip };
/** Whether the small print of a card is still wanted. Has to be quick, as it is asked for every card in every picture. */
type Wanted = (key: number) => boolean;
const width = (q: Quad) => (Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y) + Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y)) / 2;

/**
 * Many cards at once. A worker looks for them as fast as it can, and in between this follows how the picture moves, so
 * the marks stick to their cards. `layer` is what the marks are drawn in; it is moved directly, without React.
 */
export function useTurbo({ on, paused, video, layer, onNews, onSmall, wanted, touch }: { on: boolean; paused: boolean; video: RefObject<HTMLVideoElement | null>; layer: RefObject<SVGSVGElement | null>; onNews: (n: News) => Promise<void>; /** The small print of a card. Returns whether it was read. */ onSmall: (s: Small) => Promise<boolean>; wanted: Wanted; touch: () => void }) {
  const [state, setState] = useState<'loading' | 'on' | 'none' | 'failed'>('loading');
  const [seen, setSeen] = useState<Glance | null>(null);
  const [size, setSize] = useState<[number, number]>([4, 3]);
  /** Seconds without a single card in sight, and whether cards are too small to tell their printing. */
  const [idle, setIdle] = useState(0), [far, setFar] = useState(false);
  const worker = useRef<Worker | null>(null);
  const now = useRef({ paused, onNews, onSmall, wanted, touch });
  now.current = { paused, onNews, onSmall, wanted, touch };

  // Loaded when it is switched on, and gone again when it is switched off: it takes a few dozen megabytes.
  useEffect(() => {
    if (!on) return;
    let live = true;
    setState('loading');
    void catalogReady().then(turboIndex).then((ix) => {
      if (!live) return;
      if (!ix) return setState('none');
      const w = worker.current = new Worker(new URL('../data/turboWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }: MessageEvent<FromTurbo>) => { if (live && data.type !== 'seen') setState(data.type === 'ready' ? 'on' : 'failed'); };
      w.onerror = () => { if (live) setState('failed'); };
      w.postMessage({ type: 'index', tiles: ix.tiles, cards: ix.cards } satisfies ToTurbo, [ix.tiles.buffer, ix.cards.buffer]);
    }, () => { if (live) setState('failed'); });
    return () => { live = false; worker.current?.terminate(); worker.current = null; setSeen(null); };
  }, [on]);

  useEffect(() => {
    const w = worker.current, v = video.current;
    if (!on || state !== 'on' || !w || !v) return;
    let live = true, busy = false, sharp = false, quiet = 0, sent = 0, found = performance.now(), before: Mat = UNIT, handle = 0;
    const follow = new Follow(), work = canvas(2, 2), full = canvas(2, 2), tiny = canvas(2, 2);
    /** From the picture the worker has to the current one, and from the one whose marks are shown to that. Null if lost. */
    let drift: Mat | null = null, bridge: Mat | null = UNIT;
    const tries = new Map<number, { wide: number; n: number }>(), reading = new Set<number>();
    const fit = (c: HTMLCanvasElement, long: number) => { const k = long / Math.max(v.videoWidth, v.videoHeight), a = Math.round(v.videoWidth * k), b = Math.round(v.videoHeight * k); if (c.width !== a || c.height !== b) { c.width = a; c.height = b; } };
    const glimpse = (from: CanvasImageSource): Bytes => {
      fit(tiny, TINY);
      const c = tiny.getContext('2d', { willReadFrequently: true })!;
      c.drawImage(from, 0, 0, tiny.width, tiny.height);
      const p = c.getImageData(0, 0, tiny.width, tiny.height).data, d = new Uint8Array(tiny.width * tiny.height);
      for (let i = 0; i < d.length; i++) d[i] = (77 * p[4 * i]! + 150 * p[4 * i + 1]! + 29 * p[4 * i + 2]!) >> 8;
      return { d, w: tiny.width, h: tiny.height };
    };
    const move = () => {
      const el = layer.current;
      if (!el) return;
      const m = drift && bridge && mul(drift, bridge);
      el.style.opacity = m ? '' : '0';
      if (!m) return;
      // The layer covers its box like the video does, so shares of the picture's width become pixels of the box.
      const W = el.clientWidth, H = el.clientHeight, tall = v.videoHeight / v.videoWidth, k = Math.max(W, H / tall), a: Mat = [k, 0, (W - k) / 2, 0, k, (H - k * tall) / 2, 0, 0, 1], t = mul(a, mul(m, inv(a)));
      el.style.transform = `matrix3d(${[t[0], t[3], 0, t[6], t[1], t[4], 0, t[7], 0, 0, 1, 0, t[2], t[5], 0, t[8]].map((x) => x!.toFixed(8)).join()})`;
    };
    const ask = () => {
      const c = work.getContext('2d', { willReadFrequently: false })!;
      fit(work, WORK);
      c.imageSmoothingQuality = 'high';
      // The full picture is only copied while there is small print to read.
      if (sharp) { fit(full, Math.max(v.videoWidth, v.videoHeight)); full.getContext('2d', { willReadFrequently: true })!.drawImage(v, 0, 0); }
      c.drawImage(sharp ? full : v, 0, 0, work.width, work.height);
      const d = c.getImageData(0, 0, work.width, work.height);
      // The marks shown belong to the picture before this one, and cards are looked for where they have moved to.
      const moved = follow.track(glimpse(work));
      follow.keep();
      [bridge, drift, before] = [moved, UNIT, UNIT];
      busy = true;
      sent = performance.now();
      setSize((o) => (o[0] === work.width && o[1] === work.height ? o : [work.width, work.height]));
      w.postMessage({ type: 'frame', rgba: d.data, w: work.width, h: work.height, moved } satisfies ToTurbo, [d.data.buffer]);
    };
    const next = () => { if (live) handle = 'requestVideoFrameCallback' in v ? v.requestVideoFrameCallback(look) : requestAnimationFrame(look); };
    const look = () => {
      if (!live) return;
      if (now.current.paused || document.visibilityState !== 'visible' || !v.videoWidth) { found = performance.now(); setTimeout(next, 80); return; }
      const m = follow.track(glimpse(v)), fast = !m || travel(mul(m, inv(before)), v.videoHeight / v.videoWidth) > FAST, waited = performance.now() - sent;
      drift = m;
      if (m) before = m;
      if (!busy && (!fast || waited > 400) && (quiet < QUIET || waited > REST || !m || travel(m, 1) > FAST)) ask();
      move();
      next();
    };
    const hear = ({ data }: MessageEvent<FromTurbo>) => {
      if (data.type !== 'seen' || !live) return;
      const k = v.videoWidth / work.width, wide = (q: Quad) => width(q) * k, fresh = data.fresh.length + data.unnamed.length + data.solved.length + data.twins.length;
      quiet = fresh ? 0 : quiet + 1;
      if (data.cards.length) { found = performance.now(); setIdle(0); } else setIdle(Math.floor((performance.now() - found) / 1000));
      setSeen(data);
      bridge = UNIT;
      if (fresh) {
        now.current.touch();
        const from = sharp ? full : work, f = from.width / work.width;
        void Promise.all(data.unnamed.map(async (d) => ({ ...d, photo: await jpeg(cut(from, d.quad.map((p) => ({ x: p.x * f, y: p.y * f })) as Quad, [0, 0, 1, 1], 315, 440), 0.86) }))).then((unnamed) => now.current.onNews({ fresh: data.fresh, solved: data.solved, twins: data.twins, unnamed })).catch(() => undefined);
      }
      // Small print: the largest first, and only a few at a time, or the picture would stutter.
      const open = data.cards.filter((c) => now.current.wanted(c.key)), due = open.filter((c) => { const t = tries.get(c.key), px = wide(c.quad); return c.foot && !reading.has(c.key) && px >= LEGIBLE && (!t || t.n < 2 || px > t.wide * 1.25); }).sort((a, b) => width(b.quad) - width(a.quad));
      if (sharp) for (const c of due.slice(0, 2)) {
        const t = tries.get(c.key), px = wide(c.quad);
        tries.set(c.key, { wide: Math.max(px, t?.wide ?? 0), n: t && px <= t.wide * 1.25 ? t.n + 1 : 1 });
        const s = strips(full, c.quad.map((p) => ({ x: p.x * k, y: p.y * k })) as Quad);
        reading.add(c.key);
        void jpeg(s.line, 0.92).then((line) => now.current.onSmall({ key: c.key, line, strip: s.strip })).then((ok) => { if (ok) tries.set(c.key, { wide: Infinity, n: 2 }); }, () => undefined).finally(() => reading.delete(c.key));
      }
      sharp = due.length > 0 || data.fresh.length > 0;
      setFar(open.some((c) => tries.get(c.key)?.wide !== Infinity && wide(c.quad) < LEGIBLE));
      busy = false;
    };
    w.addEventListener('message', hear);
    next();
    return () => { live = false; w.removeEventListener('message', hear); if ('requestVideoFrameCallback' in v) v.cancelVideoFrameCallback(handle); else cancelAnimationFrame(handle); };
  }, [on, state, video, layer]);

  const forget = useCallback(() => { worker.current?.postMessage({ type: 'forget' } satisfies ToTurbo); }, []);
  return { state, seen, size, idle, far, forget };
}
