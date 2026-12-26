import { useLiveQuery } from './live.ts';
import { ArrowRight, CameraOff, ChevronUp, Flashlight, Minus, Pencil, Plus, Settings2, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Quad } from '../../scanner/image.ts';
import { look as lookUp, versions } from '../data/client.ts';
import type { Versions } from '../data/client.ts';
import { commit, db, openCollection, useCollection } from '../data/db.ts';
import { imprint, oldImprint } from '../../scanner/imprint.ts';
import { isBasic } from '../domain/decks.ts';
import { choose, priceOf, settle, startFinish, sumUp, tierOf } from '../domain/scans.ts';
import type { ScanItem } from '../domain/scans.ts';
import { UNSORTED, keyOf } from '../domain/stock.ts';
import { euro, num, t } from '../i18n.ts';
import { show, toast, up, usePrefs } from '../store.ts';
import type { ScanPrefs } from '../store.ts';
import { placeName } from './actions.ts';
import { useScanner } from './camera.ts';
import { CheckResult, useVerdict } from './Check.tsx';
import { labelShots } from './scanShots.ts';
import { useSizes } from './gestures.ts';
import { DeckMark } from './Nav.tsx';
import { SortDialog, useShares } from './Sorting.tsx';
import type { Share } from '../domain/sorting.ts';
import type { Photo, Read } from './camera.ts';
import { CardArt } from './CardArt.tsx';
import { languages } from './Dialogs.tsx';
import { ScanEdit } from './ScanEdit.tsx';
import { ScanMenu } from './ScanMenu.tsx';
import { beep, chime, hush, wake } from './sound.ts';

export const setScan = (p: Partial<ScanPrefs>) => usePrefs.setState((s) => ({ scan: { ...s.scan, ...p } }));
const KEPT_PHOTOS = 100;
const NONE: ScanItem[] = [];

export const patch = (x: ScanItem, p: Partial<ScanItem>) => db.scans.update(x.id!, p);

export default function Scan({ check }: { check?: string }) {
  const { cards: prefer, prices, target, scan } = usePrefs();
  const places = useCollection((s) => s.places);
  // The check of a deck keeps its own pile, so the two never mix.
  const pile = useLiveQuery(() => db.scans.orderBy('id').reverse().filter((x) => x.check === check).toArray(), [check]);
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
  const say = (s: string) => { setNote(s); setTimeout(() => setNote(''), 2200); };

  const onCard = useCallback(async (p: Photo, repeat: boolean, read: Read) => {
    const now = pileRef.current ?? [], o = usePrefs.getState().scan;
    const last = now[0];
    const found = await lookUp(p.seen.look!, usePrefs.getState().cards);
    if (!found) return;
    // The same card again is either a second copy or just a hand that passed by. Only its owner knows.
    if (repeat && last && last.name === found.name) { setAgain(last.id!); if (o.sound) beep(); return; }
    setAgain(null);
    let { print, open } = choose(found.prints, o.set, now), lang = o.lang, foil = o.foil;
    // The picture tells the card, the line at the bottom which printing it is. Glare can mislead the picture, so all printings are asked.
    const all = (await versions(print.set, print.cn, usePrefs.getState().cards))?.prints ?? [];
    const { read: r, tongue } = await read(p.strip, all.filter((x) => x.released >= '2014-07').flatMap((x) => imprint({ set: x.set, cn: x.cn, rarity: x.rarity, basic: isBasic(found.name) }) ?? []), all.length > 1 ? all.flatMap((x) => oldImprint(x, x.of) ?? []) : [], found.type, languages());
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
  const c = useScanner({ camera: scan.camera, paused: list || menu || edit !== null || ask || result || sorting, photos: scan.photos, onCard });

  useEffect(() => { if (c.state === 'asleep') hush(); }, [c.state]);

  const items = pile ?? [];
  const last = items[0];
  const total = sumUp(items), verdict = useVerdict(check, pile ?? NONE);
  const odd = verdict && last && verdict.extra.some((x) => x.name === last.name);
  const editing = items.find((x) => x.id === edit);
  const goal = places.has(target) ? target : UNSORTED.id, auto = scan.auto && !check;
  // Oldest first: whoever was scanned first chose first.
  const queue = useMemo(() => (auto ? [...items].reverse() : NONE), [auto, pile]);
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

  const size = list ? 'list' : last && scan.slim ? 'slim' : 'full';
  const app = useRef<HTMLDivElement>(null), dock = useRef<HTMLElement>(null);
  const fold = () => { setAsk(false); setScan({ slim: true }); }, unfold = () => setScan({ slim: false }), toList = () => { setAsk(false); setList(true); };
  const down = size === 'list' ? () => setList(false) : size === 'full' && last ? fold : undefined, larger = size === 'slim' ? unfold : size === 'full' && last ? toList : undefined;
  const go = useSizes(dock, size, list, down, larger);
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
  const about = verdict ? verdict.extra.length > 0 && t('checkOdd', { n: num(verdict.extra.reduce((n, x) => n + x.qty, 0)) }) : [prices && total.value > 0 && euro(total.value), total.open > 0 && t('nOpen', { n: num(total.open) })].filter(Boolean).join(', ');
  const goesTo = (x: ScanItem) => shareOf(x).map((s) => `${shareOf(x).length > 1 ? `${s.qty}× ` : ''}${placeName(places.get(s.to))}`).join(', ');
  const question = last && again === last.id && <Again onAnswer={(yes) => { if (yes) void patch(last, { qty: last.qty + 1 }); setAgain(null); }} />;
  const wrong = odd && <span className="meta wrong">{t('notInDeck')}</span>;

  const q = c.seen?.quad;
  const height = q ? Math.hypot(q[0].y - q[3].y, q[0].x - q[3].x) / Math.max(1, c.tall) : 0;
  const hint = c.state !== 'on' || list ? '' : c.seen?.sure ? '' : c.idle >= 7 && q ? 'hFlat' : c.idle >= 3 && q && height < 0.36 ? 'hCloser' : !q && c.idle >= 2 ? 'hLook' : '';
  return (
    <div className="app scan" ref={app}>
      <div className="stage">
        <video ref={c.video} playsInline muted />
        {c.state === 'on' && !list && <svg viewBox={`0 0 ${c.size[0]} ${c.size[1]}`} preserveAspectRatio="xMidYMid slice" aria-hidden>{q && <path d={brackets(q, 1 / c.scale)} data-sure={c.seen?.sure || undefined} />}</svg>}
        {c.state === 'asleep' && <button className="asleep" onClick={() => { wake(); void c.resume(); }}><CameraOff aria-hidden /><b>{t('camAsleep')}</b><span>{t('camWake')}</span></button>}
        {flash > 0 && <span key={flash} className="flash" aria-hidden />}
      </div>
      <header className="scan-top">
        <button className="btn icon" onClick={up} aria-label={t('close')}><X /></button>
        {check ? <p className="goal"><span>{t('checkingDeck')}</span><b>{placeName(places.get(check))}</b></p> : <label className="goal"><span>{t('goalTo')}</span><select value={auto ? '*' : goal} aria-label={t('goalTo')} onChange={(e) => { if (e.target.value === '*') return setScan({ auto: true }); setScan({ auto: false }); usePrefs.setState({ target: e.target.value }); }}><option value="*">{t('sortAuto')}</option>{[...places.values()].filter((l) => l.kind !== 'lent').map((l) => <option key={l.id} value={l.id}>{placeName(l)}</option>)}</select></label>}
        {c.cam?.torch && c.state === 'on' && <button className="btn icon" aria-pressed={c.light} onClick={() => void c.torch()} aria-label={t('torch')}><Flashlight /></button>}
        <button className="btn icon" onClick={() => setScan({ sound: !scan.sound })} aria-label={t(scan.sound ? 'soundOff' : 'soundOn')}>{scan.sound ? <Volume2 /> : <VolumeX />}</button>
        <button className="btn icon" onClick={() => setMenu(true)} aria-label={t('scanOptions')}><Settings2 /></button>
      </header>
      {(scan.set || scan.foil) && <p className="locks">{scan.set && <button onClick={() => setScan({ set: null })}>{t('onlySet', { s: scan.set.toUpperCase() })}<X /></button>}{scan.foil && <button onClick={() => setScan({ foil: false })}>{t('allFoil')}<X /></button>}</p>}
      <div className="scan-mid">
        {note ? <p className="scan-hint good" role="status">{note}</p> : hint && <div className="scan-hint" role="status"><span>{t(hint)}</span>{hint === 'hFlat' && scan.photos && <button onClick={() => void missed()}>{t('helpImprove')}</button>}</div>}
        {(c.state === 'starting' || c.state === 'loading') && <p className="scan-hint">{t(c.state === 'loading' ? 'scanLoad' : 'camStart')}</p>}
        {c.trouble && <div className="scan-hint big" role="alert"><p>{t(c.trouble)}</p><button className="btn primary" onClick={() => void c.start(null)}>{t('retry')}</button></div>}
      </div>
      <section className="dockbar" data-size={size} ref={dock}>
        {last && <button className="grip" aria-expanded={size !== 'slim'} aria-label={t(size === 'slim' ? 'morePanel' : 'lessPanel')} onClick={() => go(size === 'slim' ? unfold : down!)} />}
        {size === 'slim' && last ? question || <button className="slim" onClick={() => go(unfold)}><CardArt sid={last.sid} name={last.local ?? last.name} type="" size="thumb" />
          <span>{auto ? <><b>→ {goesTo(last)}</b><span className="meta">{last.local ?? last.name}</span></> : <><b>{last.local ?? last.name}</b>{wrong || (last.open ? <span className="meta wrong">{t('whichOne')}</span> : <Meta x={last} prices={prices} />)}</>}</span>
          <span><b>{count}</b><span className="meta">{about}</span></span><ChevronUp aria-hidden /></button>
          : <>
            {list ? <ul className="scan-list">{items.map((x) => <li key={x.id}><button onClick={() => setEdit(x.id!)}>
              <CardArt sid={x.sid} name={x.local ?? x.name} type="" size="thumb" />
              <span><b>{x.local ?? x.name}</b><Meta x={x} prices={prices} />{auto && <span className="meta to">→ {goesTo(x)}</span>}</span>
              {x.open && <span className="tag warn">{t('whichOne')}</span>}<b className="times">×{x.qty}</b></button></li>)}</ul>
              : last ? <>{auto && <Destination x={last} shares={shareOf(last)} />}<Last key={last.id} x={last} prefer={prefer} info={wrong || <Meta x={last} prices={prices} />} question={question} onEdit={() => setEdit(last.id!)} /></>
                : c.state === 'on' && <p className="start-hint">{t(check ? 'checkStart' : 'scanStart')}</p>}
            {ask && <div className="hint warn flat"><p>{t('openLeft', { n: num(total.open) })}</p><div className="wrap"><button className="btn" onClick={() => go(toList)}>{t('checkThem')}</button><button className="btn" onClick={take}>{t('takeAnyway')}</button></div></div>}
            {items.length > 0 && <div className="dock-foot">
              <button className="btn sum" aria-expanded={list} onClick={() => go(list ? () => setList(false) : toList)}><ChevronUp /><span><b>{count}</b><span>{about}</span></span></button>
              {check ? <button className="btn primary" onClick={() => setResult(true)}>{t('checkResult')}</button> : <button className="btn primary" onClick={() => (total.open && !ask ? setAsk(true) : take())}>{t(auto ? 'sortIt' : 'takePile')}</button>}</div>}
          </>}
      </section>
      {sorting && <SortDialog items={queue} scanned={queue.map((x) => x.id!)} onClose={() => setSorting(false)} onDone={async () => { await labelShots(items); show({ kind: 'all' }); }} />}
      {result && check && <CheckResult deck={check} items={items} onClose={() => setResult(false)} />}
      {editing && <ScanEdit x={editing} prefer={prefer} onClose={() => { setEdit(null); }} />}
      {menu && <ScanMenu cam={c.cam} onCamera={(id) => { setScan({ camera: id }); void c.start(id); }} onClose={() => setMenu(false)} onClear={async () => { await db.scans.bulkDelete(items.map((x) => x.id!)); c.forget(); setMenu(false); }} count={items.length} />}
    </div>
  );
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
  return <div className="quick ask"><span>{t('sameAgain')}</span><button className="btn" onClick={() => onAnswer(false)}>{t('no')}</button><button className="btn primary" onClick={() => onAnswer(true)}>{t('oneMore')}</button></div>;
}

/** The card just scanned, with everything that is often wrong one tap away. Questions take the place of buttons, so the picture above never jumps. */
function Last({ x, prefer, info, question, onEdit }: { x: ScanItem; prefer: string; info: ReactNode; question: ReactNode; onEdit: () => void }) {
  const [v, setV] = useState<Versions | null>(null);
  useEffect(() => { let live = true; if (x.open) void versions(x.set, x.cn, prefer).then((r) => { if (live) setV(r); }); return () => { live = false; }; }, [x.open, x.set, x.cn, prefer]);
  const guess = (p: { set: string; cn: string }) => p.set === x.set && p.cn === x.cn;
  // The guess comes first, as only a few fit without scrolling.
  const same = (v?.prints.filter((p) => p.same) ?? []).sort((a, b) => Number(guess(b)) - Number(guess(a)));
  return (
    <div className="last">
      <button className="last-card" onClick={onEdit}><CardArt sid={x.sid} name={x.local ?? x.name} type="" size="thumb" /><span><b>{x.local ?? x.name}</b>{info}</span></button>
      <span className="stepper"><button className="btn icon" aria-label={t('minus1')} onClick={() => void (x.qty > 1 ? patch(x, { qty: x.qty - 1 }) : db.scans.delete(x.id!))}><Minus /></button><output>{x.qty}</output><button className="btn icon" aria-label={t('plus1')} onClick={() => void patch(x, { qty: x.qty + 1 })}><Plus /></button></span>
      {question || <div className="quick">
        <button className="btn" onClick={() => { const all = languages(), lang = all[(all.indexOf(x.lang) + 1) % all.length]!; void patch(x, { lang }); setScan({ lang }); }} aria-label={`${t('langs')}: ${x.lang.toUpperCase()}`}>{x.lang.toUpperCase()}</button>
        <button className="btn" aria-pressed={x.finish === 'foil'} onClick={() => void patch(x, { finish: x.finish === 'foil' ? 'nonfoil' : 'foil' })}>{t('foil')}</button>
        {x.open && same.length > 1 ? <div className="versions" role="radiogroup" aria-label={t('whichPrint')}>{same.map((p) => <button key={p.p} className="btn" role="radio" aria-checked={guess(p)} title={p.setName} onClick={() => void patch(x, { set: p.set, cn: p.cn, sid: p.sid, eur: p.eur, eurFoil: p.eurFoil, open: false })}><b>{p.set.toUpperCase()}</b><span>{same.filter((y) => y.set === p.set).length > 1 ? p.cn : p.released.slice(0, 4)}</span></button>)}</div>
          : <button className="btn wide" onClick={onEdit}>{t('changeIt')}</button>}
      </div>}
    </div>
  );
}
