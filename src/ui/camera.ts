import { useCallback, useEffect, useRef, useState } from 'react';
import { homography, project } from '../../scanner/image.ts';
import type { Quad } from '../../scanner/image.ts';
import { catalogReady, scanIndex } from '../data/client.ts';
import type { OldImprint } from '../../scanner/copyright.ts';
import type { Imprint } from '../../scanner/line.ts';
import type { Answer, Seen, Strip, ToScanner } from '../data/scanWorker.ts';
import { TYPE_BOX, TYPE_WIDE } from '../../scanner/typeline.ts';
import { Steady } from '../domain/steady.ts';
import { Still } from '../domain/still.ts';

/** Long side of the picture the recognition works on. */
const WORK = 480;
/** Milliseconds between two glances while nothing happens. A hand is in the picture well before the card it brings. */
const GLANCE = 200;
/** Milliseconds without a new card or a touch until the camera goes off. */
const STANDBY = 60_000;
export type Trouble = 'camDenied' | 'camNone' | 'camBusy' | 'camLost' | 'scanNoIndex';
export interface Photo { seen: Seen; quad: Quad; frames: number; ms: number; line: ArrayBuffer; card: ArrayBuffer | null; frame: ArrayBuffer | null; video: [number, number]; camera: string; strip: Strip }
export type Read = (s: Strip, options: Imprint[], old: OldImprint[], type: string, langs: string[]) => Promise<Pick<Answer, 'read' | 'tongue'>>;

export const jpeg = (c: HTMLCanvasElement, q: number) => new Promise<ArrayBuffer>((ok, no) => c.toBlob((b) => (b ? b.arrayBuffer().then(ok, no) : no(new Error('jpeg'))), 'image/jpeg', q));
export const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/** Cuts a part of the card out of the full camera picture and straightens it. `part` is in shares of the card. */
export function cut(full: HTMLCanvasElement, q: Quad, part: [number, number, number, number], w: number, h: number): HTMLCanvasElement {
  const m = homography(1, 1, q);
  const at = (u: number, v: number) => project(m, part[0] + u * (part[2] - part[0]), part[1] + v * (part[3] - part[1]));
  const box = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)], xs = box.map((p) => p.x), ys = box.map((p) => p.y);
  const x0 = Math.min(full.width - 2, Math.max(0, Math.floor(Math.min(...xs)) - 2)), y0 = Math.min(full.height - 2, Math.max(0, Math.floor(Math.min(...ys)) - 2));
  const src = full.getContext('2d')!.getImageData(x0, y0, Math.max(2, Math.min(full.width, Math.ceil(Math.max(...xs)) + 2) - x0), Math.max(2, Math.min(full.height, Math.ceil(Math.max(...ys)) + 2) - y0));
  const out = canvas(w, h), ctx = out.getContext('2d')!, img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = at((x + 0.5) / w, (y + 0.5) / h);
    const fx = Math.min(src.width - 1.01, Math.max(0, p.x - x0)), fy = Math.min(src.height - 1.01, Math.max(0, p.y - y0));
    const ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy, i = (iy * src.width + ix) * 4, o = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) img.data[o + c] = (src.data[i + c]! * (1 - ax) + src.data[i + 4 + c]! * ax) * (1 - ay) + (src.data[i + src.width * 4 + c]! * (1 - ax) + src.data[i + src.width * 4 + 4 + c]! * ax) * ay;
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

/** The parts of the full picture that tell the printing: the line at the bottom as a photo, and what the reader needs. */
export function strips(full: HTMLCanvasElement, quad: Quad): { line: HTMLCanvasElement; strip: Strip; tall: number } {
  const side = (a: 0 | 1 | 2 | 3, b: 0 | 1 | 2 | 3) => Math.hypot(quad[a].x - quad[b].x, quad[a].y - quad[b].y);
  // The line at the bottom is tiny, so it is kept in full sharpness on its own.
  const wide = Math.max(100, Math.min(1600, Math.round(side(2, 3) * 1.1))), tall = Math.max(88, Math.min(1300, Math.round(side(0, 3))));
  const line = cut(full, quad, [0, 0.9, 1, 1], wide, Math.round((wide * 8.8) / 63));
  // Newer cards have their number at the left, older ones in the middle. The edge is sometimes found on the inner frame, so the reader gets a bit more all around.
  const margin = 0.05, half = 0.93, bits = cut(full, quad, [-margin, 0.87, half, 1.06], Math.round(wide * (half + margin)), Math.round((wide * 0.19 * 88) / 63));
  const [a, b, c1, d] = TYPE_BOX, kind = cut(full, quad, TYPE_BOX, Math.round((c1 - a) * TYPE_WIDE), Math.round(((d - b) * TYPE_WIDE * 88) / 63));
  return { line, tall, strip: { kind: { rgba: kind.getContext('2d')!.getImageData(0, 0, kind.width, kind.height).data, w: kind.width, h: kind.height, perCard: TYPE_WIDE }, rgba: bits.getContext('2d')!.getImageData(0, 0, bits.width, bits.height).data, w: bits.width, h: bits.height, perCard: wide, margin } };
}

/** Runs camera and recognition. `onCard` is called once per card and may take its time. */
export function useScanner({ camera, paused, photos, onCard }: { camera: string | null; paused: boolean; photos: boolean; onCard: (p: Photo, repeat: boolean, read: Read) => Promise<void> }) {
  const video = useRef<HTMLVideoElement>(null);
  const [cam, setCam] = useState<{ stream: MediaStream; list: MediaDeviceInfo[]; id: string; torch: boolean } | null>(null);
  const [light, setLight] = useState(false);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [state, setState] = useState<'starting' | 'loading' | 'on' | 'off' | 'asleep'>('starting');
  const [seen, setSeen] = useState<Seen | null>(null);
  const [size, setSize] = useState<[number, number]>([3, 4]);
  /** Seconds since the last card, to know when help is due. */
  const [idle, setIdle] = useState(0);
  const steady = useRef(new Steady());
  const before = useRef<Seen | null>(null);
  const still = useRef(new Still());
  const worker = useRef<Worker | null>(null);
  const cards = useRef(new Int32Array());
  const busy = useRef(false), began = useRef(0), touched = useRef(0);
  const grab = useRef(canvas(2, 2)), small = useRef(canvas(2, 2));
  const now = useRef({ paused, photos, onCard });
  now.current = { paused, photos, onCard };
  const stream = useRef<MediaStream | null>(null);
  const alive = useRef(true), runs = useRef(0);

  const start = useCallback(async (id: string | null, relight = false) => {
    // Switched again before this one was ready, only the latest counts. The others are let go at once, or their cameras would stay on.
    const run = ++runs.current, over = () => !alive.current || run !== runs.current;
    setTrouble(null);
    setState('starting');
    stream.current?.getTracks().forEach((x) => x.stop());
    const fail = (x: Trouble) => { setTrouble(x); setState('off'); };
    if (!navigator.mediaDevices) return fail('camNone');
    const ask = (device: string | null) => navigator.mediaDevices.getUserMedia({ audio: false, video: { ...(device ? { deviceId: { exact: device } } : { facingMode: { ideal: 'environment' } }), width: { ideal: 3840 }, height: { ideal: 2160 } } });
    let s: MediaStream;
    try {
      // A remembered camera may be gone, for example after the browser renamed them.
      s = await ask(id).catch((e: Error) => { if (id && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) return ask(null); throw e; });
    } catch (e) {
      if (over()) return;
      const name = (e as Error).name;
      return fail(name === 'NotAllowedError' || name === 'SecurityError' ? 'camDenied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'camNone' : 'camBusy');
    }
    if (over()) return s.getTracks().forEach((x) => x.stop());
    stream.current = s;
    const track = s.getVideoTracks()[0]!;
    // Unplugged, or taken by another app. In the background phones do that, too; then coming back starts it again, see below.
    track.onended = () => { if (stream.current === s && document.visibilityState === 'visible') lost.current(); };
    const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    if (over()) return;
    setLight(false);
    setCam({ stream: s, list, id: track.getSettings().deviceId ?? '', torch: !!(track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch });
    const v = video.current;
    if (!v) return;
    v.srcObject = s;
    await v.play().catch(() => undefined);
    if (over()) return;
    if (relight) await track.applyConstraints({ advanced: [{ torch: true } as MediaTrackConstraintSet] }).then(() => setLight(true), () => undefined);
    if (!worker.current) {
      setState('loading');
      // On a first visit the catalogue may still be on its way.
      const ix = await catalogReady().then(scanIndex).catch(() => null);
      if (over()) return;
      if (!ix) { s.getTracks().forEach((x) => x.stop()); return fail('scanNoIndex'); }
      cards.current = new Int32Array(ix.cards);
      const w = new Worker(new URL('../data/scanWorker.ts', import.meta.url), { type: 'module' });
      w.postMessage({ type: 'index', hashes: ix.hashes, cards: ix.cards } satisfies ToScanner, [ix.hashes.buffer]);
      worker.current = w;
    }
    began.current = performance.now();
    setState('on');
  }, []);
  const lost = useRef(() => undefined as void);
  lost.current = () => { setSeen(null); setIdle(0); setTrouble('camLost'); setState('off'); };
  useEffect(() => {
    if (state !== 'on') return;
    const back = () => { if (document.visibilityState === 'visible' && stream.current?.getVideoTracks()[0]?.readyState === 'ended') void start(cam?.id || null, light); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [state, cam, light, start]);
  useEffect(() => {
    alive.current = true;
    void start(camera);
    return () => { alive.current = false; worker.current?.terminate(); worker.current = null; stream.current?.getTracks().forEach((x) => x.stop()); };
    // Only once; later changes go through start().
    // eslint-disable-next-line
  }, []);

  /** Copies the camera picture in full size. With 4K that is 33 MB, so only where the small one is not enough. */
  const sharp = useCallback(() => {
    const v = video.current!, full = grab.current;
    if (full.width !== v.videoWidth || full.height !== v.videoHeight) { full.width = v.videoWidth; full.height = v.videoHeight; }
    full.getContext('2d', { willReadFrequently: true })!.drawImage(v, 0, 0);
    return full;
  }, []);
  const take = useCallback(async (s: Seen): Promise<Photo> => {
    const full = grab.current, sm = small.current, k = full.width / sm.width;
    const quad = (s.quad ?? [{ x: 0, y: 0 }, { x: sm.width, y: 0 }, { x: sm.width, y: sm.height }, { x: 0, y: sm.height }]).map((p) => ({ x: p.x * k, y: p.y * k })) as Quad;
    const { line: photo, strip, tall } = strips(full, quad), line = jpeg(photo, 0.92);
    let card: Promise<ArrayBuffer | null> = Promise.resolve(null), frame = card;
    if (now.current.photos) {
      const f = 960 / Math.max(full.width, full.height), mini = canvas(Math.round(full.width * f), Math.round(full.height * f));
      mini.getContext('2d')!.drawImage(full, 0, 0, mini.width, mini.height);
      card = jpeg(cut(full, quad, [0, 0, 1, 1], Math.round((tall * 63) / 88), tall), 0.86);
      frame = jpeg(mini, 0.8);
    }
    const [l, c, f] = await Promise.all([line, card, frame]);
    return { seen: s, quad, frames: steady.current.frames, ms: Math.round(performance.now() - began.current), line: l, card: c, frame: f, video: [full.width, full.height], camera: stream.current?.getVideoTracks()[0]?.label ?? '', strip };
  }, []);
  const read: Read = useCallback((strip, options, old, type, langs) => new Promise((ok) => {
    const w = worker.current, id = Math.random();
    if (!w) return ok({ read: null, tongue: null });
    const stop = (r: Pick<Answer, 'read' | 'tongue'>) => { clearTimeout(late); w.removeEventListener('message', hear); ok(r); };
    const hear = ({ data }: MessageEvent<Answer | Seen>) => { if ('type' in data && data.id === id) stop(data); };
    // Reading is a bonus; scanning must go on without it.
    const late = setTimeout(() => stop({ read: null, tongue: null }), 4000);
    w.addEventListener('message', hear);
    w.postMessage({ type: 'read', id, strip, options, old, is: type, langs } satisfies ToScanner);
  }), []);

  useEffect(() => {
    const w = worker.current;
    if (state !== 'on' || !w) return;
    let live = true, timer: ReturnType<typeof setTimeout>, id = 0, looked = 0;
    still.current.forget();
    const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(next, ms); };
    const next = () => {
      if (!live) return;
      const v = video.current;
      if (busy.current || now.current.paused || !v?.videoWidth || document.visibilityState !== 'visible') { began.current = performance.now(); return later(120); }
      const s = small.current, k = WORK / Math.max(v.videoWidth, v.videoHeight), sw = Math.round(v.videoWidth * k), sh = Math.round(v.videoHeight * k);
      setSize((o) => (o[0] === v.videoWidth && o[1] === v.videoHeight ? o : [v.videoWidth, v.videoHeight]));
      if (s.width !== sw || s.height !== sh) { s.width = sw; s.height = sh; }
      // Explicitly not read often: the graphics chip shrinks the picture, and only the small result is fetched from it.
      const c = s.getContext('2d', { willReadFrequently: false })!;
      c.imageSmoothingQuality = 'high';
      // The picture that confirms a card is also the one its small print is read from, so both must be the same.
      c.drawImage(steady.current.close ? sharp() : v, 0, 0, sw, sh);
      const d = c.getImageData(0, 0, sw, sh), at = performance.now();
      if (!still.current.moved(d.data, sw, sh) && at - looked < steady.current.rest) { setIdle(Math.floor((at - began.current) / 1000)); return later(GLANCE); }
      still.current.keep();
      looked = at;
      busy.current = true;
      w.postMessage({ type: 'frame', id: ++id, rgba: d.data, w: sw, h: sh, known: steady.current.lies ? before.current : null } satisfies ToScanner, [d.data.buffer]);
    };
    w.onmessage = ({ data }: MessageEvent<Seen | Answer>) => {
      if ('type' in data) return;
      if (!live || now.current.paused) { busy.current = false; if (live) later(120); return; }
      setSeen(before.current = data);
      setIdle(Math.floor((performance.now() - began.current) / 1000));
      if (!steady.current.see(data, (l) => cards.current[l - 1]!)) {
        busy.current = false;
        // A short break between pictures saves battery and is not noticeable. Without any change it gets longer, see Steady.rest.
        return later(40);
      }
      touched.current = performance.now();
      const again = steady.current.repeat;
      void take(data).then((p) => now.current.onCard(p, again, read)).catch(() => undefined).finally(() => {
        steady.current.next();
        began.current = performance.now();
        setIdle(0);
        busy.current = false;
        later(0);
      });
    };
    next();
    return () => { live = false; clearTimeout(timer); };
  }, [state, take, read, sharp]);

  // A phone left lying would otherwise keep camera and screen on until the battery is empty.
  useEffect(() => {
    if (state !== 'on') return;
    let timer: ReturnType<typeof setTimeout>;
    const touch = () => { touched.current = performance.now(); };
    const check = () => {
      const left = touched.current + STANDBY - performance.now();
      if (left > 0) { timer = setTimeout(check, left); return; }
      stream.current?.getTracks().forEach((x) => x.stop());
      if (video.current) video.current.srcObject = null;
      setSeen(null);
      setIdle(0);
      setState('asleep');
    };
    touch();
    check();
    addEventListener('pointerdown', touch);
    addEventListener('keydown', touch);
    return () => { clearTimeout(timer); removeEventListener('pointerdown', touch); removeEventListener('keydown', touch); };
  }, [state]);

  // The screen must not go dark between two cards.
  useEffect(() => {
    if (state !== 'on' || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null, live = true;
    const ask = () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').then((l) => { if (live) lock = l; else void l.release(); }, () => undefined); };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { live = false; document.removeEventListener('visibilitychange', ask); void lock?.release(); };
  }, [state]);

  const torch = async () => { const on = !light; try { await cam!.stream.getVideoTracks()[0]!.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }); setLight(on); } catch { /* the camera changed its mind */ } };
  /** Goes on after standby, with the same camera and light. */
  const resume = () => start(cam?.id || null, light);
  return { video, cam, light, torch, resume, read, /** Something happened, so the camera stays on. */ touch: () => { touched.current = performance.now(); }, trouble, state, seen, size, idle, start, scale: small.current.width / size[0] || 1, tall: small.current.height, /** The current picture, for cards that are not recognised. */ snap: () => { if (!seen) return Promise.resolve(null); sharp(); return take(seen); }, /** Lets the same card count again. */ forget: () => steady.current.next(true) };
}
