import { Check, ChevronUp, Plus, RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useCollection } from '../data/db.ts';
import { UNSORTED } from '../domain/stock.ts';
import type { Condition, Finish, Trait } from '../domain/stock.ts';
import { open, usePrefs, useUi } from '../store.ts';
import { add, placeName } from './actions.ts';
import { CopyFields } from './Dialogs.tsx';
import { card } from '../data/client.ts';
import type { Card, PrintRow } from '../data/catalog.ts';
import { FLAG, FORMATS, stylesOf } from '../data/schema.ts';
import { readNumber } from '../domain/number.ts';
import { euro, num, t } from '../i18n.ts';
import { CardArt } from './CardArt.tsx';
import { langName } from './Dialogs.tsx';
import { WISH } from '../domain/decks.ts';
import { PriceTrend } from './Trend.tsx';
import { WishButton } from './Wishes.tsx';
import { Mana, Modal } from './controls.tsx';

const SHOWN = 24;

export function Detail({ o, p, prefer, adding, place, seen, deck, back: goBack, onOpen, onClose }: { o: number; p: number; prefer: string; adding?: boolean; /** Where added cards go, if that is already known. */ place?: string; /** Printing to begin with; goes before `p`. */ seen?: { set: string; cn: string }; /** What a deck has to say about the card. */ deck?: ReactNode; back?: () => void; onOpen: (o: number, p: number) => void; onClose: () => void }) {
  const [c, setCard] = useState<Card | null>(null);
  const [back, setBack] = useState(false);
  const [all, setAll] = useState(false);
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  // In a deck, adding a copy only stands out if the deck lacks one.
  const [buying, setBuying] = useState(!deck), bar = buying || !!place;
  const prices = usePrefs((s) => s.prices);
  const wished = useCollection((s) => s.slots.some((x) => x.deck === WISH && x.name === c?.name));
  useEffect(() => { let live = true; void card(o).then((x) => { if (live) setCard(x); }); return () => { live = false; }; }, [o]);
  const [big, setBig] = useState(false);
  if (!c) return null;
  const local = c.local.find((x) => x.lang === prefer);
  const name = local?.name ?? c.name;
  const print = (seen && c.prints.find((x) => x.set === seen.set && x.cn === seen.cn)) ?? c.prints.find((x) => x.p === p) ?? c.prints[0]!;
  const inLang = (x: PrintRow) => x.langs.find((l) => l.lang === prefer && l.img > 0);
  const own = inLang(print);
  const translated = print.langs.some((l) => l.lang === prefer);
  const legal = c.legal[FORMATS.indexOf('commander')];
  const texts = (local?.text || c.text).split('\n//\n');
  // The versions of the set at hand come first; they are what one wants to compare.
  const sorted = [...c.prints].sort((a, b) => Number(b.set === print.set) - Number(a.set === print.set)), list = all ? sorted : sorted.slice(0, SHOWN);
  return (
    <Modal wide foot={<div className="add-bar" ref={setFoot} />} back={adding ? () => open({ type: 'add', text: useUi.getState().addText, place, from: 'new' }) : goBack} title={<>{name}{local && local.name !== c.name && <small>{c.name}</small>}</>} onClose={onClose}>
      <div className={adding ? 'detail adding' : deck ? 'detail decked' : 'detail'}>
        <div className="detail-art" data-big={big || undefined}>
          <button className="enlarge" aria-expanded={big} aria-label={t(big ? 'smaller' : 'larger')} onClick={() => setBig(!big)}><CardArt sid={own?.sid ?? print.sid} name={name} type={local?.type || c.type} size="display" back={back && !!(print.flags & FLAG.backFace)} img={!!own || print.img > 0} /></button>
          {(print.flags & FLAG.backFace) !== 0 && <button className="btn" onClick={() => setBack(!back)}><RotateCw />{t('turn')}</button>}
          <p className="soft">{print.setName}, {print.set.toUpperCase()} {print.cn}, {print.released.slice(0, 4)}{stylesOf(print.flags).length > 0 && <><br /><b>{stylesOf(print.flags).map((x) => t(`style_${x}`)).join(', ')}</b></>}<br />{t('artist', { a: print.artist })}</p>
          <WishButton name={c.name} label={name} pin={{ set: print.set, cn: print.cn }} special={stylesOf(print.flags).length > 0} on={wished} />
          {!own && translated && print.img > 0 && <p className="soft">{t('pictureIn', { l: langName(prefer) })}</p>}
        </div>
        <div className="detail-text">
          {deck}
          <p className="type">{local?.type || c.type}{c.pt && <b>{c.pt}</b>}<span className="cost"><Mana text={c.mana} /></span></p>
          {texts.map((x, i) => <p key={i} className="rules"><Mana text={x} /></p>)}
          <p className="tags">
            {c.gc && <span className="tag warn">{t('gameChanger')}</span>}
            <span className={legal === 'l' ? 'tag good' : legal === 'b' ? 'tag bad' : 'tag'}>{t(legal === 'l' ? 'legal' : legal === 'b' ? 'banned' : 'notLegal', { f: 'Commander' })}</span>
          </p>
          <Formats legal={c.legal} />
          {!bar && <button className="link add-another" onClick={() => setBuying(true)}><Plus aria-hidden />{t('addAnother')}</button>}
          {bar && <AddBox foot={foot} into={place} adding={adding} print={print} all={c.prints} name={c.name} label={name} lang={own ? prefer : 'en'} />}
          {c.tokens.length > 0 && <><h3>{t('makes')}</h3><div className="wrap">{c.tokens.map((x) => <button key={x.o} className="btn" onClick={() => { setBack(false); onOpen(x.o, 0); }}>{x.name}{x.pt && ` ${x.pt}`}</button>)}</div></>}
          {prices && <PriceTrend key={print.p} set={print.set} cn={print.cn} />}
          <h3>{c.prints.length === 1 ? t('print') : t('prints', { n: num(c.prints.length) })}</h3>
          <ul className="prints">
            {list.map((x) => (
              <li key={x.p}><button aria-pressed={x.p === print.p} onClick={() => { setBack(false); onOpen(o, x.p); }}>
                <CardArt sid={inLang(x)?.sid ?? x.sid} name={name} type="" size="thumb" img={!!inLang(x) || x.img > 0} />
                <span><b>{x.setName}</b><span>{x.set.toUpperCase()} {x.cn}, {x.released.slice(0, 4)}</span>{stylesOf(x.flags).length > 0 && <span className="style">{stylesOf(x.flags).map((y) => t(`style_${y}`)).join(', ')}</span>}<span>{['EN', ...x.langs.map((l) => l.lang.toUpperCase())].join(', ')}</span>{prices && <Price x={x} />}</span>
              </button></li>
            ))}
          </ul>
          {!all && c.prints.length > SHOWN && <button className="btn" onClick={() => setAll(true)}>{t('prints', { n: num(c.prints.length) })}</button>}
        </div>
      </div>
    </Modal>
  );
}

/** Every other format in a line or two: where the card may be played and where it may not. */
function Formats({ legal }: { legal: string }) {
  const of = (k: string) => FORMATS.filter((f, i) => f !== 'commander' && (legal[i] ?? 'n') === k).map((f) => t(`fmt_${f}`)).join(', ');
  const parts = ([['l', 'playIn'], ['r', 'oneIn'], ['b', 'bannedIn'], ['n', 'notIn']] as const).flatMap(([k, w]) => { const f = of(k); return f ? [<span key={k}><b>{t(w)}</b> {f}</span>] : []; });
  return <p className="formats">{parts}</p>;
}

function Price({ x }: { x: PrintRow }) {
  const parts = [x.eur !== null && euro(x.eur), x.eurFoil !== null && `${t('foil')} ${euro(x.eurFoil)}`].filter(Boolean);
  return <span className="price">{parts.length ? parts.join(', ') : t('noPrice')}</span>;
}

/** Puts copies of the shown print into the collection. The button lives in the foot of the dialog, always in reach. */
function AddBox({ print, all, name, label, lang, adding, foot, into }: { into?: string; adding?: boolean; foot: HTMLElement | null; print: PrintRow; /** Every printing of the card. */ all: PrintRow[]; name: string; label: string; lang: string }) {
  const { places, tiles } = useCollection();
  const target = usePrefs((s) => s.target);
  const finishes = (['nonfoil', 'foil', 'etched'] as Finish[]).filter((f) => print.flags & FLAG[f]);
  const [n, setN] = useState(1);
  const [done, setDone] = useState(false);
  // What was chosen stays when looking at another printing, as far as that one was made like this.
  const [picked, set] = useState<{ lang?: string; finish?: Finish; cond: Condition; traits: Trait[] }>({ cond: 'NM', traits: [] });
  const v = { ...picked, lang: picked.lang ?? lang, finish: picked.finish && finishes.includes(picked.finish) ? picked.finish : finishes[0] ?? 'nonfoil' };
  const [more, setMore] = useState(false), [paid, setPaid] = useState(''), price = readNumber(paid), wrong = !!paid.trim() && (price === null || price < 0), prices = usePrefs((s) => s.prices);
  const [chosen, setTo] = useState<string>(), to = chosen ?? into;
  const loc = to && places.has(to) ? to : places.has(target) ? target : UNSORTED.id;
  const count = (of: PrintRow[]) => { const keys = new Set(of.map((x) => `${x.set}/${x.cn}`)); return tiles.reduce((k, x) => k + (keys.has(`${x.set}/${x.cn}`) ? x.qty : 0), 0); };
  // Whoever owns the card in another printing does own it.
  const have = count([print]), total = count(all);
  useEffect(() => { if (!done) return; const id = setTimeout(() => setDone(false), 1600); return () => clearTimeout(id); }, [done, have]);
  const [busy, setBusy] = useState(false);
  const go = async () => { if (busy || wrong) return; setBusy(true); await add({ set: print.set, cn: print.cn, ...v, loc }, n, name, label, price ?? undefined).finally(() => setBusy(false)); setN(1); if (adding) open({ type: 'add', text: '', place: into, from: 'new' }); else setDone(true); };
  return <>
    {foot && createPortal(<>
      {more && <div className="add-more"><CopyFields {...v} finishes={finishes.length ? finishes : undefined} onChange={(p) => set({ ...picked, ...p })} />
        <div className="fields"><label className="wide">{t('place')}<select value={loc} onChange={(e) => { setTo(e.target.value); usePrefs.setState({ target: e.target.value }); }}>{[...places.values()].filter((l) => l.kind !== 'lent').map((l) => <option key={l.id} value={l.id}>{placeName(l)}</option>)}</select></label>{prices && <label>{t('paid')} ({t('paidHint')})<input className="text" inputMode="decimal" value={paid} aria-invalid={wrong || undefined} onChange={(e) => setPaid(e.target.value)} /></label>}</div></div>}
      <button className="add-what" aria-expanded={more} onClick={() => setMore(!more)}><ChevronUp aria-hidden /><span>{[v.lang.toUpperCase(), v.cond, t(v.finish), ...v.traits.map((x) => t(x))].join(' · ')} → {placeName(places.get(loc))}</span><em>{!total ? t('notOwned') : have === total ? t('owned', { n: num(have) }) : have ? t('ownedSome', { n: num(total), m: num(have) }) : t('ownedOther', { n: num(total) })}</em></button>
      <span className="stepper"><button className="btn icon" disabled={n < 2} onClick={() => setN(n - 1)} aria-label={t('minus1')}>−</button><output aria-label={t('copies')}>{n}</output><button className="btn icon" onClick={() => setN(n + 1)} aria-label={t('plus1')}>+</button></span>
      <button className="btn primary" disabled={busy || wrong} onClick={() => void go()}>{done ? <><Check />{t('addedShort')}</> : t('addShort')}</button>
    </>, foot)}
  </>;
}
