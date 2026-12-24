import { ArrowLeft, Flashlight, SwitchCamera } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { homography, project } from '../../scanner/image.ts';
import type { Quad } from '../../scanner/image.ts';
import { look as lookUp, scanIndex, useCatalog } from '../data/client.ts';
import type { Look } from '../data/client.ts';
import type { Seen, ToScanner } from '../data/scanWorker.ts';
import { db, openCollection } from '../data/db.ts';
import { UNSORTED } from '../domain/stock.ts';
import type { Finish } from '../domain/stock.ts';
import { Steady } from '../domain/steady.ts';
import { zip } from '../domain/zip.ts';
import { euro, num, t } from '../i18n.ts';
import { locale, show, usePrefs } from '../store.ts';
import { add, saveFile } from './actions.ts';
import { CardArt } from './CardArt.tsx';
import { Seg } from './controls.tsx';

/** Long side of the picture the recognition works on. */
const WORK = 480;
interface Taken { look: Look; seen: Seen; quad: Quad; frames: number; ms: number; card: ArrayBuffer; line: ArrayBuffer; frame: ArrayBuffer; video: [number, number]; cam: string }

const jpeg = (c: HTMLCanvasElement, q: number) => new Promise<ArrayBuffer>((ok, no) => c.toBlob((b) => (b ? b.arrayBuffer().then(ok, no) : no(new Error('jpeg'))), 'image/jpeg', q));
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/** Cuts a part of the card out of the full camera picture and straightens it. `part` is in shares of the card. */
function cut(full: HTMLCanvasElement, q: Quad, part: [number, number, number, number], w: number, h: number): HTMLCanvasElement {
  const xs = q.map((p) => p.x), ys = q.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - 2), y0 = Math.max(0, Math.floor(Math.min(...ys)) - 2);
  const bw = Math.min(full.width, Math.ceil(Math.max(...xs)) + 2) - x0, bh = Math.min(full.height, Math.ceil(Math.max(...ys)) + 2) - y0;
  const src = full.getContext('2d')!.getImageData(x0, y0, Math.max(2, bw), Math.max(2, bh));
  const out = canvas(w, h), ctx = out.getContext('2d')!, img = ctx.createImageData(w, h);
  const m = homography(1, 1, q);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = project(m, part[0] + ((x + 0.5) / w) * (part[2] - part[0]), part[1] + ((y + 0.5) / h) * (part[3] - part[1]));
    const fx = Math.min(src.width - 1.01, Math.max(0, p.x - x0)), fy = Math.min(src.height - 1.01, Math.max(0, p.y - y0));
    const ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy, i = (iy * src.width + ix) * 4, o = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) img.data[o + c] = (src.data[i + c]! * (1 - ax) + src.data[i + 4 + c]! * ax) * (1 - ay) + (src.data[i + src.width * 4 + c]! * (1 - ax) + src.data[i + src.width * 4 + 4 + c]! * ax) * ay;
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

export default function Scan() {
  const prefer = usePrefs((s) => s.cards);
  const ready = useCatalog((s) => s.state === 'ready');
  const video = useRef<HTMLVideoElement>(null);
  const [cam, setCam] = useState<{ stream: MediaStream; list: MediaDeviceInfo[]; id: string; torch: boolean } | null>(null);
  const [light, setLight] = useState(false);
  const [problem, setProblem] = useState<'camDenied' | 'camNone' | 'camBusy' | 'scanNoIndex' | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'on'>('idle');
  const [seen, setSeen] = useState<Seen | null>(null);
  const [size, setSize] = useState<[number, number]>([3, 4]);
  const [taken, setTaken] = useState<Taken | null>(null);
  const [stuck, setStuck] = useState(false);
  const [note, setNote] = useState('');
  const [shots, setShots] = useState<{ n: number; right: number; asked: number }>({ n: 0, right: 0, asked: 0 });
  const steady = useRef(new Steady());
  const worker = useRef<Worker | null>(null);
  const cards = useRef(new Int32Array());
  const busy = useRef(false);
  /** Exporting: no new card may take the panel away meanwhile. */
  const [hold, setHold] = useState(false);
  const held = useRef(false);
  held.current = hold;
  const latest = useRef<{ seen: Seen; full: HTMLCanvasElement } | null>(null);
  const began = useRef(0);
  const grab = useRef(canvas(2, 2)), small = useRef(canvas(2, 2));

  const count = useCallback(async () => {
    let n = 0, right = 0, asked = 0;
    await db.shots.each((s) => { n++; if (s.info.verdict !== 'missed') asked++; if (s.info.verdict === 'right') right++; });
    setShots({ n, right, asked });
  }, []);
  useEffect(() => { void openCollection().then(count); }, [count]);

  const start = async (id?: string) => {
    setProblem(null);
    setState('loading');
    cam?.stream.getTracks().forEach((x) => x.stop());
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...(id ? { deviceId: { exact: id } } : { facingMode: { ideal: 'environment' } }), width: { ideal: 3840 }, height: { ideal: 2160 } } });
    } catch (e) {
      const name = (e as Error).name;
      setProblem(!navigator.mediaDevices ? 'camNone' : name === 'NotAllowedError' || name === 'SecurityError' ? 'camDenied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'camNone' : 'camBusy');
      return setState('idle');
    }
    const track = stream.getVideoTracks()[0]!;
    const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    setLight(false);
    setCam({ stream, list, id: track.getSettings().deviceId ?? '', torch: !!(track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch });
    const v = video.current!;
    v.srcObject = stream;
    await v.play().catch(() => undefined);
    if (!worker.current) {
      const ix = await scanIndex().catch(() => null);
      if (!ix) { stream.getTracks().forEach((x) => x.stop()); setCam(null); setProblem('scanNoIndex'); return setState('idle'); }
      cards.current = new Int32Array(ix.cards);
      const w = new Worker(new URL('../data/scanWorker.ts', import.meta.url), { type: 'module' });
      w.postMessage({ type: 'index', hashes: ix.hashes, cards: ix.cards } satisfies ToScanner, [ix.hashes.buffer]);
      worker.current = w;
    }
    began.current = performance.now();
    setState('on');
  };
  useEffect(() => () => { worker.current?.terminate(); worker.current = null; }, []);
  useEffect(() => () => cam?.stream.getTracks().forEach((x) => x.stop()), [cam]);

  /** Everything worth keeping about the current picture. */
  const take = useCallback(async (s: Seen, full: HTMLCanvasElement, found: Look | null) => {
    const k = full.width / small.current.width;
    const quad = (s.quad ?? [{ x: 0, y: 0 }, { x: small.current.width, y: 0 }, { x: small.current.width, y: small.current.height }, { x: 0, y: small.current.height }]).map((p) => ({ x: p.x * k, y: p.y * k })) as Quad;
    const tall = Math.min(1300, Math.round(Math.hypot(quad[0].x - quad[3].x, quad[0].y - quad[3].y)));
    const mini = canvas(Math.round((960 * full.width) / Math.max(full.width, full.height)), Math.round((960 * full.height) / Math.max(full.width, full.height)));
    mini.getContext('2d')!.drawImage(full, 0, 0, mini.width, mini.height);
    // The line at the bottom is tiny, so it is kept in full sharpness on its own.
    const wide = Math.min(1600, Math.round(Math.hypot(quad[2].x - quad[3].x, quad[2].y - quad[3].y) * 1.1));
    const [card, line, frame] = await Promise.all([
      jpeg(cut(full, quad, [0, 0, 1, 1], Math.max(63, Math.round((tall * 63) / 88)), Math.max(88, tall)), 0.86),
      jpeg(cut(full, quad, [0, 0.9, 1, 1], Math.max(100, wide), Math.max(14, Math.round((wide * 8.8) / 63))), 0.92),
      jpeg(mini, 0.8),
    ]);
    const track = cam?.stream.getVideoTracks()[0];
    return { look: found, seen: s, quad, frames: steady.current.frames, ms: Math.round(performance.now() - began.current), card, line, frame, video: [full.width, full.height] as [number, number], cam: track?.label ?? '' };
  }, [cam]);

  useEffect(() => {
    const w = worker.current;
    if (state !== 'on' || !w || !cam) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    let id = 0;
    const next = () => {
      if (!live) return;
      const v = video.current;
      if (busy.current || held.current || steady.current.phase === 'locked' || !v?.videoWidth || document.visibilityState !== 'visible') { timer = setTimeout(next, 120); return; }
      const full = grab.current, s = small.current;
      if (full.width !== v.videoWidth || full.height !== v.videoHeight) { full.width = v.videoWidth; full.height = v.videoHeight; setSize([v.videoWidth, v.videoHeight]); }
      const k = WORK / Math.max(v.videoWidth, v.videoHeight);
      if (s.width !== Math.round(v.videoWidth * k)) { s.width = Math.round(v.videoWidth * k); s.height = Math.round(v.videoHeight * k); }
      full.getContext('2d', { willReadFrequently: true })!.drawImage(v, 0, 0);
      const c = s.getContext('2d', { willReadFrequently: true })!;
      c.imageSmoothingQuality = 'high';
      c.drawImage(full, 0, 0, s.width, s.height);
      const d = c.getImageData(0, 0, s.width, s.height);
      busy.current = true;
      w.postMessage({ type: 'frame', id: ++id, rgba: d.data, w: s.width, h: s.height } satisfies ToScanner, [d.data.buffer]);
    };
    w.onmessage = ({ data }: MessageEvent<Seen>) => {
      if (!live || held.current) { busy.current = false; if (live) timer = setTimeout(next, 120); return; }
      setSeen(data);
      latest.current = { seen: data, full: grab.current };
      setStuck(performance.now() - began.current > 6000 && !!data.quad);
      if (steady.current.see(data, (l) => cards.current[l - 1]!)) {
        navigator.vibrate?.(40);
        void lookUp(data.look!, prefer).then(async (found) => { if (found) setTaken((await take(data, grab.current, found)) as Taken); else steady.current.next(true); }).finally(() => { busy.current = false; next(); });
        return;
      }
      busy.current = false;
      // A short break between pictures saves battery and is not noticeable.
      timer = setTimeout(next, 40);
    };
    next();
    return () => { live = false; clearTimeout(timer); };
  }, [state, cam, prefer, take]);

  // The screen must not go dark between two cards.
  useEffect(() => {
    if (state !== 'on' || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null, live = true;
    const ask = () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').then((l) => { if (live) lock = l; else void l.release(); }, () => undefined); };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { live = false; document.removeEventListener('visibilitychange', ask); void lock?.release(); };
  }, [state]);

  const goOn = (again: boolean) => { steady.current.next(again); began.current = performance.now(); setTaken(null); setSeen(null); setStuck(false); };
  const save = async (x: Omit<Taken, 'look'> & { look: Look | null }, verdict: 'right' | 'wrong' | 'missed', truth: Record<string, unknown> = {}) => {
    const { seen: s } = x;
    try {
      await db.shots.add({ at: Date.now(), card: x.card, line: x.line, frame: x.frame, info: { verdict, ...truth, guess: x.look && { name: x.look.name, prints: x.look.prints.map((p) => `${p.set}/${p.cn}`) }, score: s.score, lead: s.lead, sure: s.sure, upsideDown: s.upsideDown, hits: s.hits, stepMs: s.ms.map(Math.round), frames: x.frames, totalMs: x.ms, quad: x.quad.map((p) => [Math.round(p.x), Math.round(p.y)]), video: x.video, camera: x.cam, light, agent: navigator.userAgent } });
      setNote(t('savedShot'));
    } catch { setNote(t('quota')); }
    setTimeout(() => setNote(''), 1800);
    void count();
  };
  const missed = async () => { const l = latest.current; if (!l) return; await save(await take(l.seen, l.full, null), 'missed'); goOn(true); };
  const torch = async () => { const on = !light; try { await cam!.stream.getVideoTracks()[0]!.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }); setLight(on); } catch { /* the camera changed its mind */ } };

  const area = seen?.quad ? Math.hypot(seen.quad[0].y - seen.quad[3].y, seen.quad[0].x - seen.quad[3].x) / Math.max(small.current.width, small.current.height) : 0;
  const hint = stuck ? t('hFlat') : !seen?.quad ? t('hLook') : area < 0.42 ? t('hCloser') : t('hRead');
  const k = small.current.width / size[0];
  return (
    <div className="app scan">
      <header className="scan-top">
        <button className="btn icon" onClick={() => show({ kind: 'all' })} aria-label={t('back')}><ArrowLeft /></button>
        {state === 'on' ? <span className="gap" /> : <h1>{t('scanTitle')}</h1>}
        {cam && cam.list.length > 1 && <label className="cam"><SwitchCamera aria-hidden /><select value={cam.id} aria-label={t('camera')} onChange={(e) => void start(e.target.value)}>{cam.list.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `${t('camera')} ${i + 1}`}</option>)}</select></label>}
        {cam?.torch && <button className="btn icon" aria-pressed={light} onClick={() => void torch()} aria-label={t('torch')}><Flashlight /></button>}
      </header>
      <div className="stage" data-on={state !== 'idle' || undefined}>
        <video ref={video} playsInline muted />
        {state === 'on' && <svg viewBox={`0 0 ${size[0]} ${size[1]}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
          {seen?.quad && !taken && !hold && <polygon points={seen.quad.map((p) => `${p.x / k},${p.y / k}`).join(' ')} data-sure={seen.sure || undefined} />}
        </svg>}
        {state === 'on' && !taken && !hold && <p className="scan-hint" role="status">{hint}</p>}
        {state === 'loading' && <p className="scan-hint">{t('scanLoad')}</p>}
        {note && <p className="scan-note" role="status">{note}</p>}
      </div>
      {state === 'idle' ? <Panel>
        <p>{t('scanIntro')}</p><p className="soft">{t('scanPrivate')}</p>
        {problem && <p className="hint warn flat" role="alert">{t(problem)}</p>}
        <button className="btn primary" disabled={!ready} onClick={() => void start()}>{ready ? t('startCamera') : t('opening')}</button>
        <Shots n={shots.n} right={shots.right} asked={shots.asked} onChange={count} />
      </Panel> : taken ? <Verdict key={taken.ms} x={taken} onRight={(truth) => { void save(taken, 'right', truth); goOn(false); }} onWrong={() => { void save(taken, 'wrong'); goOn(true); }} onSkip={() => goOn(false)} /> : <Panel>
        {!hold && <button className="btn" disabled={!seen} onClick={() => void missed()}>{t('manual')}</button>}
        <Shots n={shots.n} right={shots.right} asked={shots.asked} onChange={count} onHold={setHold} />
        {seen && <p className="soft tiny">{size[0]} × {size[1]}, {seen.ms.map((x) => num(Math.round(x))).join(' + ')} ms, {num(Math.round(seen.score * 100))} / {num(Math.round(seen.lead * 100))}</p>}
      </Panel>}
    </div>
  );
}

const Panel = ({ children }: { children: ReactNode }) => <section className="scan-panel">{children}</section>;

function Shots({ n, right, asked, onChange, onHold }: { n: number; right: number; asked: number; onChange: () => Promise<void>; onHold?: (on: boolean) => void }) {
  const [ask, setAsk] = useState(false);
  const [file, setFile] = useState<Blob | 'busy' | 'failed' | null>(null);
  if (!n) return null;
  // Two steps, because phones only open the share sheet right after a tap, and packing takes a moment.
  const pack = async () => {
    setFile('busy');
    onHold?.(true);
    try {
    const files: { name: string; data: Uint8Array }[] = [], list: unknown[] = [];
    await db.shots.each((s) => {
      const id = String(s.id).padStart(4, '0');
      list.push({ id, at: new Date(s.at).toISOString(), ...s.info });
      for (const k of ['card', 'line', 'frame'] as const) files.push({ name: `${id}-${k}.jpg`, data: new Uint8Array(s[k]) });
    });
    files.unshift({ name: 'shots.json', data: new TextEncoder().encode(JSON.stringify(list, null, 1)) });
    setFile(new Blob(zip(files), { type: 'application/zip' }));
    } catch { setFile('failed'); }
  };
  const done = () => { setFile(null); onHold?.(false); };
  if (file) return <div className="shots"><p>{file === 'busy' ? t('packing') : file === 'failed' ? t('packFailed') : <><b>{t('packed', { n: num(n), m: (file.size / 1e6).toLocaleString(locale(), { maximumFractionDigits: 1 }) })}</b><br /><span className="soft">{t('packHint')}</span></>}</p>
    <button className="btn" disabled={file === 'busy'} onClick={done}>{t('back')}</button>
    {file instanceof Blob && <button className="btn primary" onClick={() => void saveFile(`manahoard-scans-${new Date().toISOString().slice(0, 10)}.zip`, file, 'application/zip')}>{t('saveZip')}</button>}</div>;
  return <div className="shots"><p><b>{t('shots', { n: num(n) })}</b>{asked > 0 && <span className="soft"> {t('tries', { a: num(right), b: num(asked) })}</span>}</p>
    <button className="btn" onClick={() => void pack()}>{t('exportShots')}</button>
    <button className="btn danger" onBlur={() => setAsk(false)} onClick={() => { if (!ask) return setAsk(true); void db.shots.clear().then(onChange); setAsk(false); }}>{t(ask ? 'reallyDelete' : 'deleteShots')}</button></div>;
}

/** Shows what was recognised and lets the owner settle what the picture alone cannot. */
function Verdict({ x, onRight, onWrong, onSkip }: { x: Taken; onRight: (truth: Record<string, unknown>) => void; onWrong: () => void; onSkip: () => void }) {
  const { look } = x;
  const prices = usePrefs((s) => s.prices);
  const target = usePrefs((s) => s.target);
  const alsoAdd = usePrefs((s) => s.scanAdds);
  const [p, setP] = useState<number | null>(look.prints.length === 1 ? look.prints[0]!.p : null);
  const [lang, setLang] = useState(usePrefs((s) => s.scanLang));
  const [finish, setFinish] = useState<Finish>('nonfoil');
  const line = useRef<HTMLCanvasElement>(null), photo = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    for (const [ref, data] of [[line, x.line], [photo, x.card]] as const) {
      void createImageBitmap(new Blob([data], { type: 'image/jpeg' })).then((b) => { const c = ref.current; if (!c) return; c.width = b.width; c.height = b.height; c.getContext('2d')!.drawImage(b, 0, 0); });
    }
  }, [x]);
  const print = look.prints.find((y) => y.p === p);
  const name = look.local ?? look.name;
  const done = () => {
    usePrefs.setState({ scanLang: lang });
    if (alsoAdd && print) void openCollection().then(() => add({ set: print.set, cn: print.cn, lang, finish, cond: 'NM', traits: [], loc: target || UNSORTED.id }, 1, look.name, name));
    onRight({ name: look.name, print: print && `${print.set}/${print.cn}`, lang, finish });
  };
  return (
    <Panel>
      <div className="verdict"><canvas ref={photo} role="img" aria-label={t('yourPhoto')} /><CardArt sid={(print ?? look.prints[0]!).sid} name={name} type="" size="thumb" /><div><h2>{name}</h2>{look.local && look.local !== look.name && <p className="soft">{look.name}</p>}<p className="soft">{t(look.prints.length > 1 ? 'whichPrint' : 'isIt')}</p></div></div>
      <canvas className="cardline" ref={line} role="img" aria-label={t('printHint')} />
      {look.prints.length > 1 && <p className="soft tiny">{t('printHint')}</p>}
      <ul className="scan-prints">{look.prints.map((y) => <li key={y.p}><button className="btn" title={y.setName} aria-label={`${y.setName} ${y.cn}, ${y.released.slice(0, 4)}`} aria-pressed={y.p === p} onClick={() => setP(y.p)}><b>{y.set.toUpperCase()} {y.cn}</b><span>{y.released.slice(0, 4)}{prices && y.eur !== null && `, ${euro(y.eur)}`}</span></button></li>)}</ul>
      <div className="two">
        <Seg label={t('langs')} value={lang} options={[['en', 'EN'], ['de', 'DE']]} onChange={setLang} />
        <Seg<Finish> label={t('finish')} value={finish} options={[['nonfoil', t('nonfoil')], ['foil', t('foil')]]} onChange={setFinish} />
      </div>
      <label className="check"><input type="checkbox" checked={alsoAdd} onChange={(e) => usePrefs.setState({ scanAdds: e.target.checked })} />{t('alsoAdd')}</label>
      <div className="foot"><button className="btn" onClick={onSkip}>{t('skip')}</button><button className="btn danger" onClick={onWrong}>{t('wrong')}</button><button className="btn primary" disabled={!print} onClick={done}>{t('right')}</button></div>
    </Panel>
  );
}
