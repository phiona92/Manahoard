import { useLiveQuery } from './live.ts';
import { ArrowRight, CameraOff, ChevronUp, Flashlight, Minus, Pencil, Plus, Settings2, Volume2, VolumeX, X, Zap } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { create } from 'zustand';
import type { Quad } from '../../scanner/image.ts';
import { look as lookUp, versions } from '../data/client.ts';
import type { Look, Versions } from '../data/client.ts';
import { commit, db, openCollection, useCollection } from '../data/db.ts';
import { imprint, oldImprint } from '../../scanner/imprint.ts';
import { isBasic } from '../domain/decks.ts';
import { choose, fitFinish, priceOf, settle, startFinish, sumUp, tierOf, unsettled } from '../domain/scans.ts';
import type { ScanItem } from '../domain/scans.ts';
import { UNSORTED, keyOf } from '../domain/stock.ts';
import { euro, num, t } from '../i18n.ts';
import { layer, show, toast, up, usePrefs } from '../store.ts';
import type { ScanPrefs } from '../store.ts';
import { placeName } from './actions.ts';
import { useScanner } from './camera.ts';
import { Note, useMedia } from './controls.tsx';
import { CheckResult, useVerdict } from './Check.tsx';
import { labelShots } from './scanShots.ts';
import { useSizes } from './gestures.ts';
import { DeckMark } from './Nav.tsx';
import { SortDialog, useShares } from './Sorting.tsx';
import type { Share } from '../domain/sorting.ts';
import type { Photo, Read } from './camera.ts';
import { Marks } from './Marks.tsx';
import { CLOSED, OPEN, useTurbo } from './turbo.ts';
import type { News, Small } from './turbo.ts';
import type { Strip } from '../data/scanWorker.ts';
import { CardArt } from './CardArt.tsx';
import { languages } from './Dialogs.tsx';
import { ScanDoubt, ScanEdit } from './ScanEdit.tsx';
import { ScanMenu } from './ScanMenu.tsx';
import { beep, chime, hush, wake } from './sound.ts';

export const setScan = (p: Partial<ScanPrefs>) => usePrefs.setState((s) => ({ scan: { ...s.scan, ...p } }));
const KEPT_PHOTOS = 100;
/** See the same words in styles.css. */
const SIDE = '(orientation: landscape) and (min-width: 600px)';
const NONE: ScanItem[] = [];

export const patch = (x: ScanItem, p: Partial<ScanItem>) => db.scans.update(x.id!, p);
/** One more or less than there are by now, however quickly it is tapped. */
export const bump = (x: ScanItem, by: 1 | -1) => db.scans.where('id').equals(x.id!).modify((y) => { y.qty = Math.max(1, y.qty + by); });
/** What was taken out of the pile last, with the way back. */
const useGone = create<{ items: ScanItem[]; at: number }>(() => ({ items: [], at: 0 }));
export async function discard(items: ScanItem[]) {
  await db.scans.bulkDelete(items.map((x) => x.id!));
  useGone.setState({ items, at: Date.now() });
}
/** How long ago a card may have been scanned to be taken for the one that lies there when the scanner opens. */
const STILL_THERE = 10 * 60_000;

/** An entry in the pile that belongs to a mark of the turbo scanner, and what was written there without a person. */
interface Marked { id: number; look?: Look; wrote?: Pick<ScanItem, 'set' | 'cn' | 'lang' | 'finish'> }
type Guessed = { print: Look['prints'][number]; open: boolean; lang: string; foil: boolean };
/** The picture tells the card, the line at the bottom which printing it is. Glare can mislead the picture, so all printings are asked. */
async function refine(found: Pick<Look, 'name' | 'type'>, g: Guessed, strip: Strip, read: Read) {
  let { print, open, lang, foil } = g;
  const all = (await versions(print.set, print.cn, usePrefs.getState().cards))?.prints ?? [];
  const lines = all.filter((x) => x.released >= '2014-07').flatMap((x) => imprint({ set: x.set, cn: x.cn, released: x.released, rarity: x.rarity, basic: isBasic(found.name) }) ?? []), older = all.length > 1 ? all.flatMap((x) => oldImprint(x, x.of) ?? []) : [];
  const { read: r, tongue } = await read(strip, lines, older, found.type, languages());
  // Several languages can say the same, such as Land; then the setting stays if it is one of them.
  if (tongue && !tongue.includes(lang)) lang = tongue.length === 1 || tongue.includes('en') ? tongue.find((x) => x === 'en') ?? tongue[0]! : lang;
  if (r?.sure) {
    const s = settle(all, r);
    if (s) ({ print, open } = s);
    if (r.lang) lang = r.lang;
    if (r.foil) foil = true;
  } else if (r && !r.lang && open) {
    // An old line that is hard to read still guesses better than the picture.
    const s = settle(all, r);
    if (s) print = s.print;
  }
  return { print, open, lang, foil, r, tongue, /** Any printing has a number that could be read. */ legible: lines.length + older.length > 0 };
}

export default function Scan({ check }: { check?: string }) {
  const { cards: prefer, prices, target, scan } = usePrefs();
  const places = useCollection((s) => s.places);
  // The check of a deck keeps its own pile, so the two never mix.
  const pile = useLiveQuery(() => db.scans.orderBy('id').reverse().filter((x) => x.check === check && !x.used).toArray(), [check]);
  const [result, setResult] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [list, setList] = useState(false);
  const [menu, setMenu] = useState(false);
  const [edit, setEdit] = useState<number | null>(null);
  const [again, setAgain] = useState<number | null>(null);
  const [flash, setFlash] = useState(0);
  const [note, setNote] = useState('');
  const [ask, setAsk] = useState(false);
  const pileRef = useRef(pile);
  pileRef.current = pile;
  useEffect(() => { void openCollection(); addEventListener('pointerdown', wake); return () => { removeEventListener('pointerdown', wake); hush(); }; }, []);
  useEffect(() => { if (scan.sound) wake(); else hush(); }, [scan.sound]);
  const gone = useGone();
  useEffect(() => { if (!gone.items.length) return; const id = setTimeout(() => useGone.setState({ items: [] }), 7000); return () => clearTimeout(id); }, [gone]);
  useEffect(() => () => useGone.setState({ items: [] }), []);
  const say = (s: string) => { setNote(s); setTimeout(() => setNote(''), 2200); };

  /** Until the first card since opening. It may be the last one of the time before, still lying there. */
  const first = useRef(true);
  const onCard = useCallback(async (p: Photo, repeat: boolean, read: Read) => {
    const now = pileRef.current ?? [], o = usePrefs.getState().scan;
    const last = now[0];
    const found = await lookUp(p.seen.look!, usePrefs.getState().cards);
    if (!found) return;
    // The same card again is either a second copy or just a hand that passed by. Only its owner knows.
    const lay = first.current && !!last && Date.now() - last.at < STILL_THERE;
    first.current = false;
    if ((repeat || lay) && last && last.name === found.name) { setAgain(last.id!); if (o.sound) beep(); return; }
    setAgain(null);
    const { print, open, lang, foil, r, tongue } = await refine(found, { ...choose(found.prints, o.set, now), lang: o.lang, foil: o.foil }, p.strip, read);
    const finish = startFinish(print.flags, foil);
    let shot: number | undefined;
    if (o.photos && p.card && p.frame) {
      const { seen: s } = p;
      shot = await db.shots.add({ at: Date.now(), card: p.card, line: p.line, frame: p.frame, info: { verdict: 'waiting', guess: { name: found.name, prints: found.prints.map((x) => `${x.set}/${x.cn}`) }, score: s.score, lead: s.lead, sure: s.sure, upsideDown: s.upsideDown, hits: s.hits, stepMs: s.ms.map(Math.round), frames: p.frames, totalMs: p.ms, quad: p.quad.map((q) => [Math.round(q.x), Math.round(q.y)]), video: p.video, camera: p.camera, agent: navigator.userAgent, ...(r ? { line: { read: r.sure, print: r.ranked[0]?.keys, score: r.score, lead: r.lead, lang: r.lang, foil: r.foil, list: r.list } } : {}), tongue } }).catch(() => undefined);
      void db.shots.orderBy(':id').reverse().offset(KEPT_PHOTOS).primaryKeys().then((k) => db.shots.bulkDelete(k));
    }
    await db.scans.add({ at: Date.now(), name: found.name, local: found.local, set: print.set, cn: print.cn, sid: print.sid, eur: print.eur, eurFoil: print.eurFoil, lang, finish, cond: 'NM', qty: 1, open: open && !check, ...(check ? { check } : {}), line: p.line, ...(shot ? { shot } : {}) });
    setFlash((n) => n + 1);
    // Whoever hides prices does not want to hear them either.
    if (o.sound) chime(usePrefs.getState().prices ? tierOf({ finish, eur: print.eur, eurFoil: print.eurFoil }) : 1);
    navigator.vibrate?.(35);
  }, [check]);
  const turbo = scan.turbo, halt = list || menu || edit !== null || ask || result || sorting;
  const c = useScanner({ camera: scan.camera, paused: turbo || list || menu || edit !== null || ask || result || sorting, photos: scan.photos, onCard });

  /** What the marks of the turbo scanner stand for. */
  const marks = useRef(new Map<number, Marked>());
  /** Cards scanned shortly before the scanner was opened. The first look tells which of them still lie there. */
  const lying = useRef<{ until: number; left: { id: number; name: string }[] } | null>(null);
  const onNews = useCallback(async (n: News) => {
    const { scan: o, cards: prefer, prices } = usePrefs.getState();
    // Something had no name yet, and now the scanner knows it. If a person was faster, their answer stays.
    for (const s of n.solved) {
      const m = marks.current.get(s.doubt), x = m && await db.scans.get(m.id);
      if (x?.doubt) await db.scans.delete(x.id!); else if (x) marks.current.set(s.item, m!);
    }
    // The camera went too fast, so the same card was written down twice. What a person has said about either of them stays.
    for (const { gone, kept } of n.twins) {
      const a = marks.current.get(gone), b = marks.current.get(kept);
      marks.current.delete(gone);
      if (!a || !b) { if (a) marks.current.set(kept, a); continue; }
      const worth = async (m: Marked) => { const x = await db.scans.get(m.id), w = m.wrote; return !x ? 0 : (w ? x.set !== w.set || x.cn !== w.cn || x.lang !== w.lang || x.finish !== w.finish || x.qty !== 1 || x.cond !== 'NM' || !!x.to : !x.doubt) ? 3 : x.open || x.doubt ? 1 : 2; };
      const [p, q] = [await worth(a), await worth(b)], [stays, goes, least] = p > q ? [a, b, q] : [b, a, p];
      if (least === 3) continue;
      marks.current.set(kept, stays);
      await db.scans.delete(goes.id);
    }
    const base = { at: Date.now(), lang: o.lang, cond: 'NM' as const, ...(check ? { check } : {}) }, now = [...pileRef.current ?? []];
    let tier: 0 | 1 | 2 | 3 = 0, again = 0;
    for (const f of n.fresh) {
      const look = marks.current.has(f.key) ? null : await lookUp(f.look, prefer);
      if (!look) continue;
      const lies = lying.current ??= { until: Date.now() + 4000, left: now.flatMap((x) => (x.name && Date.now() - x.at < STILL_THERE ? Array.from({ length: x.qty }, () => ({ id: x.id!, name: x.name })) : [])) };
      const same = Date.now() < lies.until ? lies.left.findIndex((x) => x.name === look.name) : -1;
      if (same >= 0) { marks.current.set(f.key, { id: lies.left.splice(same, 1)[0]!.id }); again++; continue; }
      const { print, open: some } = choose(look.prints, o.set, now), finish = startFinish(print.flags, o.foil), open = some || (f.rival && print.set !== o.set);
      const x: ScanItem = { ...base, name: look.name, local: look.local, set: print.set, cn: print.cn, sid: print.sid, eur: print.eur, eurFoil: print.eurFoil, finish, qty: 1, open: open && !check };
      marks.current.set(f.key, { id: await db.scans.add(x), look, wrote: { set: x.set, cn: x.cn, lang: x.lang, finish } });
      now.unshift(x);
      tier = Math.max(tier, prices ? tierOf(x) : 1) as typeof tier;
    }
    for (const u of n.unnamed) {
      const doubt = (await Promise.all(u.looks.map((l) => lookUp(l, prefer)))).flatMap((l) => { const p = l?.prints[0]; return l && p ? [{ name: l.name, local: l.local, set: p.set, cn: p.cn, sid: p.sid }] : []; });
      marks.current.set(u.key, { id: await db.scans.add({ ...base, name: '', local: null, set: '', cn: '', sid: '', eur: null, eurFoil: null, finish: 'nonfoil', qty: 1, open: false, doubt, line: u.photo }) });
    }
    if (again) say(t(again === 1 ? 'stillThere1' : 'stillThere', { n: num(again) }));
    if (o.sound && tier) chime(tier);
    if (tier) navigator.vibrate?.(35);
  }, [check]);
  const onSmall = useCallback(async ({ key, line, strip }: Small) => {
    const m = marks.current.get(key);
    if (!m?.look || !m.wrote) return false;
    const print = (await versions(m.wrote.set, m.wrote.cn, usePrefs.getState().cards))?.prints.find((p) => p.set === m.wrote!.set && p.cn === m.wrote!.cn), before = await db.scans.get(m.id);
    if (!print || !before) return true;
    // A person has decided already.
    if (before.set !== m.wrote.set || before.cn !== m.wrote.cn || before.lang !== m.wrote.lang || before.finish !== m.wrote.finish) return true;
    const g = await refine(m.look, { print, open: before.open, lang: before.lang, foil: before.finish === 'foil' }, strip, c.read), done = !!g.r?.sure || !g.legible;
    const finish = startFinish(g.print.flags, g.foil), wrote = { set: g.print.set, cn: g.print.cn, lang: g.lang, finish };
    // Reading takes a moment. Whatever a person has changed by then stays as it is.
    await db.transaction('rw', db.scans, async () => {
      const x = await db.scans.get(m.id), old = m.wrote!;
      if (!x || x.open !== before.open || x.set !== old.set || x.cn !== old.cn || x.lang !== old.lang || x.finish !== old.finish) return;
      await db.scans.update(m.id, { ...wrote, sid: g.print.sid, eur: g.print.eur, eurFoil: g.print.eurFoil, open: g.open && !check, line });
      m.wrote = wrote;
    });
    return done;
  }, [check, c.read]);
  const wanted = useCallback((key: number) => {
    const m = marks.current.get(key), x = m?.look && pileRef.current?.find((y) => y.id === m.id);
    return !m?.look ? 0 : x && !x.open ? CLOSED : OPEN;
  }, []);
  const drawn = useRef<SVGSVGElement>(null);
  const tb = useTurbo({ on: turbo, live: c.state === 'on', onStart: () => { marks.current.clear(); lying.current = null; }, paused: halt, video: c.video, layer: drawn, onNews, onSmall, wanted, touch: c.touch });
  const forget = () => { c.forget(); tb.forget(); marks.current.clear(); };

  useEffect(() => { if (c.state === 'asleep') hush(); }, [c.state]);

  const doubts = useMemo(() => (pile ?? NONE).filter((x) => x.doubt), [pile]), named = useMemo(() => (pile ?? NONE).filter((x) => !x.doubt), [pile]);
  const items = named, unclear = unsettled(pile ?? NONE);
  const last = items[0];
  const total = sumUp(items), verdict = useVerdict(check, named);
  const odd = verdict && last && verdict.extra.some((x) => x.name === last.name);
  const editing = pile?.find((x) => x.id === edit);
  /** Going through everything unclear, one after the other. Holds what has been shown already. */
  const walk = useRef<Set<number> | null>(null);
  const step = () => { const x = unclear.find((y) => y.id !== edit && !walk.current?.has(y.id!)); if (x) walk.current?.add(x.id!); else walk.current = null; setEdit(x?.id ?? null); };
  const through = () => { walk.current = new Set(); setAsk(false); step(); };
  const shut = () => { walk.current = null; setEdit(null); };
  const goal = places.has(target) ? target : UNSORTED.id, auto = scan.auto && !check;
  // Oldest first: whoever was scanned first chose first.
  const queue = useMemo(() => (auto ? [...named].reverse() : NONE), [auto, named]);
  const shares = useShares(queue), shareOf = (x: ScanItem) => shares[queue.findIndex((y) => y.id === x.id)] ?? [];
  const take = () => (auto ? (setAsk(false), setSorting(true)) : void finish());

  const taking = useRef(false);
  const finish = async () => {
    // Tapped twice, the pile would be counted twice.
    if (taking.current || !items.length) return;
    taking.current = true;
    setAsk(false);
    await commit('add', t('scanned', { n: num(total.cards) }), items.map((x) => ({ qty: x.qty, from: null, to: keyOf({ set: x.set, cn: x.cn, lang: x.lang, finish: x.finish, cond: x.cond, traits: [], loc: goal }), name: x.name })), { scans: items.map((x) => x.id!) }).finally(() => { taking.current = false; });
    await labelShots(items);
    show({ kind: goal === UNSORTED.id ? 'all' : 'place', id: goal } as never);
    toast(t('pileAdded', { n: num(total.cards), p: placeName(places.get(goal)) }), true);
  };
  const missed = async () => {
    const p = await c.snap();
    if (p?.card && p.frame) { await db.shots.add({ at: Date.now(), card: p.card, line: p.line, frame: p.frame, info: { verdict: 'missed', score: p.seen.score, lead: p.seen.lead, hits: p.seen.hits, quad: p.quad.map((q) => [Math.round(q.x), Math.round(q.y)]), video: p.video, camera: p.camera, agent: navigator.userAgent } }).catch(() => undefined); say(t('missedSaved')); }
  };

  /** Lying on its side, the panel stands beside the picture instead of in front of it, and has room for everything. */
  const side = useMedia(SIDE), size = list ? 'list' : last && scan.slim && !side ? 'slim' : 'full';
  const app = useRef<HTMLDivElement>(null), dock = useRef<HTMLElement>(null);
  const fold = () => { setAsk(false); setScan({ slim: true }); }, unfold = () => setScan({ slim: false }), toList = () => { setAsk(false); setList(true); };
  const down = side ? undefined : size === 'list' ? () => setList(false) : size === 'full' && last ? fold : undefined, larger = side ? undefined : size === 'slim' ? unfold : size === 'full' && last ? toList : undefined;
  const glide = useSizes(dock, size, list, down, larger), go = side ? (f: () => void) => f() : glide;
  // Going back closes the list first, not the scanner.
  useEffect(() => (list ? layer(() => setList(false)) : undefined), [list]);
  // Without a single card there is no list to close either.
  useEffect(() => { if (pile && !pile.length) setList(false); }, [pile]);
  // The picture ends where the panel begins, so nothing the camera sees is hidden. The list covers it for a moment only.
  useLayoutEffect(() => {
    if (list) return;
    const fit = () => app.current!.style.setProperty('--dock', `${dock.current!.offsetHeight}px`), o = new ResizeObserver(fit);
    fit();
    o.observe(dock.current!);
    return () => o.disconnect();
  }, [list]);
  const count = verdict ? t('checkCount', { a: num(verdict.found), b: num(verdict.want) }) : total.cards === 1 ? t('oneCard') : t('nCards', { n: num(total.cards) });
  const about = verdict ? verdict.extra.length > 0 && t('checkOdd', { n: num(verdict.extra.reduce((n, x) => n + x.qty, 0)) }) : [prices && total.value > 0 && euro(total.value), unclear.length > 0 && t(doubts.length ? 'nUnclear' : 'nOpen', { n: num(unclear.length) })].filter(Boolean).join(', ');
  const goesTo = (x: ScanItem) => shareOf(x).map((s) => `${shareOf(x).length > 1 ? `${s.qty}× ` : ''}${placeName(places.get(s.to))}`).join(', ');
  const question = last && again === last.id && <Again onAnswer={(yes) => { if (yes) void bump(last, 1); setAgain(null); }} />;
  const wrong = odd && <span className="meta wrong">{t('notInDeck')}</span>;

  const q = c.seen?.quad;
  const height = q ? Math.hypot(q[0].y - q[3].y, q[0].x - q[3].x) / Math.max(1, c.tall) : 0;
  const count1 = tb.seen?.count ?? 0;
  const hint = c.state !== 'on' || list ? '' : turbo ? (tb.state !== 'on' ? '' : tb.idle >= 3 ? 'turboLook' : tb.far ? 'turboCloser' : '') : c.seen?.sure ? '' : c.idle >= 7 && q ? 'hFlat' : c.idle >= 3 && q && height < 0.36 ? 'hCloser' : !q && c.idle >= 2 ? 'hLook' : '';
  return (
    <div className="app scan" ref={app}>
      <div className="stage">
        <video ref={c.video} playsInline muted />
        {c.state === 'on' && turbo && !list && tb.seen && <Marks ref={drawn} seen={tb.seen} size={tb.size} of={(key) => pile?.find((x) => x.id === marks.current.get(key)?.id)} onPick={(x) => setEdit(x.id!)} />}
        {c.state === 'on' && !turbo && !list && <svg viewBox={`0 0 ${c.size[0]} ${c.size[1]}`} preserveAspectRatio="xMidYMid slice" aria-hidden>{q && <path d={brackets(q, 1 / c.scale)} data-sure={c.seen?.sure || undefined} />}</svg>}
        {c.state === 'asleep' && <button className="asleep" onClick={() => { wake(); void c.resume(); }}><CameraOff aria-hidden /><b>{t('camAsleep')}</b><span>{t('camWake')}</span></button>}
        {flash > 0 && <span key={flash} className="flash" aria-hidden />}
      </div>
      <header className="scan-top">
        <button className="btn icon" onClick={up} aria-label={t('close')}><X /></button>
        {check ? <p className="goal"><span>{t('checkingDeck')}</span><b>{placeName(places.get(check))}</b></p> : <label className="goal"><span>{t('goalTo')}</span><select value={auto ? '*' : goal} aria-label={t('goalTo')} onChange={(e) => { if (e.target.value === '*') return setScan({ auto: true }); setScan({ auto: false }); usePrefs.setState({ target: e.target.value }); }}><option value="*">{t('sortAuto')}</option>{[...places.values()].filter((l) => l.kind !== 'lent').map((l) => <option key={l.id} value={l.id}>{placeName(l)}</option>)}</select></label>}
        {c.cam?.torch && c.state === 'on' && <button className="btn icon" aria-pressed={c.light} onClick={() => void c.torch()} aria-label={t('torch')}><Flashlight /></button>}
        <TurboSwitch on={turbo} bar />
        <button className="btn icon" onClick={() => setScan({ sound: !scan.sound })} aria-label={t(scan.sound ? 'soundOff' : 'soundOn')}>{scan.sound ? <Volume2 /> : <VolumeX />}</button>
        <button className="btn icon" onClick={() => setMenu(true)} aria-label={t('scanOptions')}><Settings2 /></button>
      </header>
      <p className="locks"><TurboSwitch on={turbo} />{scan.set && <button onClick={() => setScan({ set: null })}>{t('onlySet', { s: scan.set.toUpperCase() })}<X /></button>}{scan.foil && <button onClick={() => setScan({ foil: false })}>{t('allFoil')}<X /></button>}</p>
      <div className="scan-mid">
        {note ? <p className="scan-hint good" role="status">{note}</p> : hint && <div className="scan-hint" role="status"><span>{t(hint)}</span>{hint === 'hFlat' && scan.photos && <button onClick={() => void missed()}>{t('helpImprove')}</button>}</div>}
        {turbo && c.state === 'on' && (tb.state === 'on' ? !note && !list && count1 > 0 && <p className="scan-count" role="status"><b>{num(count1)}</b><span>{t(count1 === 1 ? 'onTable1' : 'onTable')}</span></p> : <p className={tb.state === 'loading' ? 'scan-hint' : 'scan-hint big'} role="status">{t(tb.state === 'loading' ? 'turboLoad' : tb.state === 'none' ? 'turboNone' : 'turboFailed')}</p>)}
        {(c.state === 'starting' || c.state === 'loading') && <p className="scan-hint">{t(c.state === 'loading' ? 'scanLoad' : 'camStart')}</p>}
        {c.trouble && <div className="scan-hint big" role="alert"><p>{t(c.trouble)}</p><button className="btn primary" onClick={() => void c.start(null)}>{t('retry')}</button></div>}
      </div>
      {gone.items.length > 0 && <div className="toasts"><Note key={gone.at} act={{ text: t('undo'), go: () => { if (Date.now() - gone.at < 350) return; const back = gone.items; useGone.setState({ items: [] }); void db.scans.bulkPut(back); } }} onClose={() => useGone.setState({ items: [] })}>{gone.items.length === 1 ? t('outOfPile1', { c: gone.items[0]!.local || gone.items[0]!.name || t('unknownCard') }) : t('outOfPile', { n: num(gone.items.length) })}</Note></div>}
      <section className="dockbar" data-size={size} ref={dock}>
        {last && !side && <button className="grip" aria-expanded={size !== 'slim'} aria-label={t(size === 'slim' ? 'morePanel' : 'lessPanel')} onClick={() => go(size === 'slim' ? unfold : down!)} />}
        {size === 'slim' && last ? question || <button className="slim" onClick={() => go(unfold)}><CardArt sid={last.sid} name={last.local ?? last.name} type="" size="thumb" />
          <span>{auto ? <><b>→ {goesTo(last)}</b><span className="meta">{last.local ?? last.name}</span></> : <><b>{last.local ?? last.name}</b>{wrong || (last.open ? <span className="meta wrong">{t('whichOne')}</span> : <Meta x={last} prices={prices} />)}</>}</span>
          <span><b>{count}</b><span className="meta">{about}</span></span><ChevronUp aria-hidden /></button>
          : <>
            {list ? <ul className="scan-list">{doubts.map((x) => <li key={x.id}><button onClick={() => setEdit(x.id!)}><Shot of={x} /><span><b>{t('unknownCard')}</b><span className="meta">{x.doubt!.length ? t('maybe', { n: x.doubt!.slice(0, 2).map((g) => g.local ?? g.name).join(', ') }) : t('unknownText')}</span></span><span className="tag bad">{t('notCounted')}</span></button></li>)}{(turbo ? [...items.filter((x) => x.open), ...items.filter((x) => !x.open)] : items).map((x) => <li key={x.id}><button onClick={() => setEdit(x.id!)}>
              <CardArt sid={x.sid} name={x.local ?? x.name} type="" size="thumb" />
              <span><b>{x.local ?? x.name}</b><Meta x={x} prices={prices} />{auto && <span className="meta to">→ {goesTo(x)}</span>}</span>
              {x.open && <span className="tag warn">{t('whichOne')}</span>}<b className="times">×{x.qty}</b></button></li>)}</ul>
              : last ? <>{auto && <Destination x={last} shares={shareOf(last)} />}<Last key={last.id} x={last} prefer={prefer} info={wrong || <Meta x={last} prices={prices} />} question={question} onEdit={() => setEdit(last.id!)} /></>
                : c.state === 'on' && <p className="start-hint">{t(check ? 'checkStart' : turbo ? 'turboStart' : 'scanStart')}</p>}
            {turbo && !ask && unclear.length > 0 && <button className="btn full" onClick={through}>{t(unclear.length === 1 ? 'goThrough1' : 'goThrough', { n: num(unclear.length) })}</button>}
            {ask && <div className="hint warn flat">{total.open > 0 && <p>{t('openLeft', { n: num(total.open) })}</p>}{doubts.length > 0 && <p>{t(doubts.length === 1 ? 'unknownStay1' : 'unknownStay', { n: num(doubts.length) })}</p>}<div className="wrap"><button className="btn" onClick={() => (turbo ? through() : go(toList))}>{t('checkThem')}</button><button className="btn" onClick={take}>{t('takeAnyway')}</button></div></div>}
            {(items.length > 0 || doubts.length > 0) && <div className="dock-foot">
              <button className="btn sum" aria-expanded={list} onClick={() => go(list ? () => setList(false) : toList)}><ChevronUp /><span><b>{count}</b><span>{about}</span></span></button>
              {check ? <button className="btn primary" onClick={() => setResult(true)}>{t('checkResult')}</button> : <button className="btn primary" disabled={!items.length} onClick={() => (unclear.length && !ask ? setAsk(true) : take())}>{t(auto ? 'sortIt' : 'takePile')}</button>}</div>}
          </>}
      </section>
      {sorting && <SortDialog items={queue} scanned={queue.map((x) => x.id!)} onClose={() => setSorting(false)} onDone={async () => { await labelShots(items); show({ kind: 'all' }); }} />}
      {result && check && <CheckResult deck={check} items={items} onClose={() => setResult(false)} />}
      {editing && (editing.doubt ? <ScanDoubt key={editing.id} x={editing} prefer={prefer} onClose={shut} onNext={walk.current ? step : undefined} /> : <ScanEdit key={editing.id} x={editing} prefer={prefer} onClose={shut} onNext={walk.current ? step : undefined} />)}
      {menu && <ScanMenu cam={c.cam} onCamera={(id) => { setScan({ camera: id }); void c.start(id); }} onClose={() => setMenu(false)} onClear={async () => { await discard(pile ?? []); forget(); setMenu(false); }} count={pile?.length ?? 0} />}
    </div>
  );
}

/** One card or many at once. Stands in the bar if there is room, otherwise in the row below; the styles show one of the two. */
function TurboSwitch({ on, bar }: { on: boolean; bar?: boolean }) {
  return <button className={bar ? 'btn turbo-bar' : 'turbo-row'} aria-pressed={on} onClick={() => setScan({ turbo: !on })}><Zap aria-hidden />Turbo</button>;
}

/** The photo of a card nobody has named yet. */
export function Shot({ of: x }: { of: ScanItem }) {
  const c = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (x.line) void createImageBitmap(new Blob([x.line], { type: 'image/jpeg' })).then((b) => { const e = c.current; if (!e) return; e.width = b.width; e.height = b.height; e.getContext('2d')!.drawImage(b, 0, 0); }, () => undefined); }, [x.line]);
  return <canvas className="art" ref={c} role="img" aria-label={t('yourPhoto')} />;
}

/** Corner marks instead of a full frame, so the card itself stays visible. */
function brackets(q: Quad, k: number): string {
  const p = q.map((a) => ({ x: a.x * k, y: a.y * k }));
  return p.map((a, i) => {
    const b = p[(i + 1) % 4]!, d = p[(i + 3) % 4]!, m = 0.16;
    const s = (u: typeof a) => `${(a.x + (u.x - a.x) * m).toFixed(1)} ${(a.y + (u.y - a.y) * m).toFixed(1)}`;
    return `M${s(d)}L${a.x.toFixed(1)} ${a.y.toFixed(1)}L${s(b)}`;
  }).join('');
}

function Meta({ x, prices }: { x: ScanItem; prices: boolean }) {
  const eur = priceOf(x);
  return <span className="meta">{[`${x.set.toUpperCase()} ${x.cn}`, x.lang.toUpperCase(), x.finish !== 'nonfoil' && t(x.finish), x.cond !== 'NM' && x.cond, prices && eur !== null && euro(eur)].filter(Boolean).join(' · ')}</span>;
}

/** The answer the user is waiting for with a card in hand, large enough to read from above. Tapping it picks another place. */
function Destination({ x, shares }: { x: ScanItem; shares: Share[] }) {
  const places = useCollection((s) => s.places);
  const [first] = shares;
  if (!first) return null;
  const all = [...places.values()].filter((l) => l.kind !== 'lent').sort((a, b) => Number(a.kind === 'deck') - Number(b.kind === 'deck') || placeName(a).localeCompare(placeName(b)));
  return (
    <label className="dest" data-why={first.why}><ArrowRight aria-hidden />
      <span>{shares.map((s) => { const l = places.get(s.to); return <b key={s.to + s.why}>{l?.kind === 'deck' && <DeckMark l={l} />}{shares.length > 1 && `${s.qty}× `}{placeName(l)}</b>; })}<em>{t(`why_${first.why}`, { s: x.set.toUpperCase() })}</em></span><Pencil aria-hidden />
      <select aria-label={t('otherPlace')} value={x.to ?? ''} onChange={(e) => void patch(x, { to: e.target.value || undefined })}><option value="">{t('asSuggested')}</option>{all.map((l) => <option key={l.id} value={l.id}>{l.kind === 'deck' ? `Deck ${l.name}` : placeName(l)}</option>)}</select>
    </label>
  );
}

/** The same card again is either a second copy or a hand that passed by. */
function Again({ onAnswer }: { onAnswer: (yes: boolean) => void }) {
  const since = useRef(Date.now()), answer = (yes: boolean) => { if (Date.now() - since.current > 250) onAnswer(yes); };
  return <div className="quick ask"><span>{t('sameAgain')}</span><button className="btn" onClick={() => answer(false)}>{t('no')}</button><button className="btn primary" onClick={() => answer(true)}>{t('oneMore')}</button></div>;
}

/** The card just scanned, with everything that is often wrong one tap away. Questions take the place of buttons, so the picture above never jumps. */
function Last({ x, prefer, info, question, onEdit }: { x: ScanItem; prefer: string; info: ReactNode; question: ReactNode; onEdit: () => void }) {
  const [v, setV] = useState<Versions | null>(null);
  useEffect(() => { let live = true; void versions(x.set, x.cn, prefer).then((r) => { if (live) setV(r); }); return () => { live = false; }; }, [x.set, x.cn, prefer]);
  const now = v?.prints.find((p) => p.set === x.set && p.cn === x.cn), other = x.finish === 'nonfoil' ? 'foil' : 'nonfoil';
  /** A second tap right after the answer or the end of a card is meant for what was there before. */
  const since = useRef(Date.now()), meant = () => Date.now() - since.current > 350;
  useEffect(() => { since.current = Date.now(); }, [!!question]);
  const guess = (p: { set: string; cn: string }) => p.set === x.set && p.cn === x.cn;
  // The guess comes first, as only a few fit without scrolling.
  const same = (v?.prints.filter((p) => p.same) ?? []).sort((a, b) => Number(guess(b)) - Number(guess(a)));
  return (
    <div className="last">
      <button className="last-card" onClick={onEdit}><CardArt sid={x.sid} name={x.local ?? x.name} type="" size="thumb" /><span><b>{x.local ?? x.name}</b>{info}</span></button>
      <span className="stepper"><button className="btn icon" aria-label={t('minus1')} onClick={() => { if (x.qty > 1) void bump(x, -1); else if (meant()) void discard([x]); }}><Minus /></button><output>{x.qty}</output><button className="btn icon" aria-label={t('plus1')} onClick={() => void bump(x, 1)}><Plus /></button></span>
      {question || <div className="quick">
        <button className="btn" onClick={() => { const all = languages(), lang = all[(all.indexOf(x.lang) + 1) % all.length]!; void patch(x, { lang }); setScan({ lang }); }} aria-label={`${t('langs')}: ${x.lang.toUpperCase()}`}>{x.lang.toUpperCase()}</button>
        <button className="btn" aria-pressed={x.finish === 'foil'} disabled={!!now && fitFinish(now.flags, other) !== other} onClick={() => void patch(x, { finish: other })}>{t('foil')}</button>
        {x.open && same.length > 1 ? <div className="versions" role="radiogroup" aria-label={t('whichPrint')}>{same.map((p) => <button key={p.p} className="btn" role="radio" aria-checked={guess(p)} title={p.setName} onClick={() => void patch(x, { set: p.set, cn: p.cn, sid: p.sid, eur: p.eur, eurFoil: p.eurFoil, open: false, finish: fitFinish(p.flags, x.finish) })}><b>{p.set.toUpperCase()}</b><span>{same.filter((y) => y.set === p.set).length > 1 ? p.cn : p.released.slice(0, 4)}</span></button>)}</div>
          : <button className="btn wide" onClick={() => { if (meant()) onEdit(); }}>{t('changeIt')}</button>}
      </div>}
    </div>
  );
}
