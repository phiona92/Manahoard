import { RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useCollection } from '../data/db.ts';
import { UNSORTED } from '../domain/stock.ts';
import type { Condition, Finish, Trait } from '../domain/stock.ts';
import { open, usePrefs, useUi } from '../store.ts';
import { add, placeName } from './actions.ts';
import { CopyFields } from './Dialogs.tsx';
import { card } from '../data/client.ts';
import type { Card, PrintRow } from '../data/catalog.ts';
import { FLAG, FORMATS } from '../data/schema.ts';
import { euro, num, t } from '../i18n.ts';
import { CardArt } from './CardArt.tsx';
import { Mana, Modal } from './controls.tsx';

const SHOWN = 24;

export function Detail({ o, p, prefer, adding, onOpen, onClose }: { o: number; p: number; prefer: string; adding?: boolean; onOpen: (o: number, p: number) => void; onClose: () => void }) {
  const [c, setCard] = useState<Card | null>(null);
  const [back, setBack] = useState(false);
  const [all, setAll] = useState(false);
  const prices = usePrefs((s) => s.prices);
  useEffect(() => { let live = true; void card(o).then((x) => { if (live) setCard(x); }); return () => { live = false; }; }, [o]);
  if (!c) return null;
  const local = c.local.find((x) => x.lang === prefer);
  const name = local?.name ?? c.name;
  const print = c.prints.find((x) => x.p === p) ?? c.prints[0]!;
  const inLang = (x: PrintRow) => x.langs.find((l) => l.lang === prefer && l.img > 0);
  const own = inLang(print);
  const translated = print.langs.some((l) => l.lang === prefer);
  const legal = c.legal[FORMATS.indexOf('commander')];
  const texts = (local?.text || c.text).split('\n//\n');
  const list = all ? c.prints : c.prints.slice(0, SHOWN);
  return (
    <Modal wide back={adding ? () => open({ type: 'add', text: useUi.getState().addText }) : undefined} title={<>{name}{local && local.name !== c.name && <small>{c.name}</small>}</>} onClose={onClose}>
      <div className={adding ? 'detail adding' : 'detail'}>
        <div className="detail-art">
          <CardArt sid={own?.sid ?? print.sid} name={name} type={local?.type || c.type} size="display" back={back && !!(print.flags & FLAG.backFace)} img={!!own || print.img > 0} />
          {(print.flags & FLAG.backFace) !== 0 && <button className="btn" onClick={() => setBack(!back)}><RotateCw />{t('turn')}</button>}
          <p className="soft">{print.setName}, {print.set.toUpperCase()} {print.cn}, {print.released.slice(0, 4)}<br />{t('artist', { a: print.artist })}</p>
          {!own && translated && print.img > 0 && <p className="soft">{t('pictureIn', { l: t('German') })}</p>}
        </div>
        <div className="detail-text">
          <p className="type">{local?.type || c.type}{c.pt && <b>{c.pt}</b>}<span className="cost"><Mana text={c.mana} /></span></p>
          {texts.map((x, i) => <p key={i} className="rules"><Mana text={x} /></p>)}
          <p className="tags">
            {c.gc && <span className="tag warn">{t('gameChanger')}</span>}
            <span className={legal === 'l' ? 'tag good' : legal === 'b' ? 'tag bad' : 'tag'}>{t(legal === 'l' ? 'legal' : legal === 'b' ? 'banned' : 'notLegal', { f: 'Commander' })}</span>
          </p>
          <AddBox key={print.p} adding={adding} print={print} name={c.name} label={name} lang={own ? prefer : 'en'} />
          {c.tokens.length > 0 && <><h3>{t('makes')}</h3><div className="wrap">{c.tokens.map((x) => <button key={x.o} className="btn" onClick={() => { setBack(false); onOpen(x.o, 0); }}>{x.name}{x.pt && ` ${x.pt}`}</button>)}</div></>}
          <h3>{c.prints.length === 1 ? t('print') : t('prints', { n: num(c.prints.length) })}</h3>
          <ul className="prints">
            {list.map((x) => (
              <li key={x.p}><button aria-pressed={x.p === print.p} onClick={() => { setBack(false); onOpen(o, x.p); }}>
                <CardArt sid={inLang(x)?.sid ?? x.sid} name={name} type="" size="thumb" img={!!inLang(x) || x.img > 0} />
                <span><b>{x.setName}</b><span>{x.set.toUpperCase()} {x.cn}, {x.released.slice(0, 4)}</span><span>{['EN', ...x.langs.map((l) => l.lang.toUpperCase())].join(', ')}</span>{prices && <Price x={x} />}</span>
              </button></li>
            ))}
          </ul>
          {!all && c.prints.length > SHOWN && <button className="btn" onClick={() => setAll(true)}>{t('prints', { n: num(c.prints.length) })}</button>}
        </div>
      </div>
    </Modal>
  );
}

function Price({ x }: { x: PrintRow }) {
  const parts = [x.eur !== null && euro(x.eur), x.eurFoil !== null && `${t('foil')} ${euro(x.eurFoil)}`].filter(Boolean);
  return <span className="price">{parts.length ? parts.join(', ') : t('noPrice')}</span>;
}

/** Puts copies of the shown print into the collection. */
function AddBox({ print, name, label, lang, adding }: { adding?: boolean; print: PrintRow; name: string; label: string; lang: string }) {
  const { places, tiles } = useCollection();
  const target = usePrefs((s) => s.target);
  const finishes = (['nonfoil', 'foil', 'etched'] as Finish[]).filter((f) => print.flags & FLAG[f]);
  const [n, setN] = useState(1);
  const [v, set] = useState<{ lang: string; finish: Finish; cond: Condition; traits: Trait[] }>({ lang, finish: finishes[0] ?? 'nonfoil', cond: 'NM', traits: [] });
  const loc = places.has(target) ? target : UNSORTED.id;
  const have = tiles.filter((x) => x.set === print.set && x.cn === print.cn).reduce((k, x) => k + x.qty, 0);
  return (
    <details className="panel add" open={adding || undefined}>
      <summary>{t('addTitle')}<span className="soft">{have ? t('owned', { n: num(have) }) : t('notOwned')}</span></summary>
      <CopyFields {...v} finishes={finishes.length ? finishes : undefined} onChange={(p) => set({ ...v, ...p })} />
      <div className="fields"><label>{t('place')}<select value={loc} onChange={(e) => usePrefs.setState({ target: e.target.value })}>{[...places.values()].filter((l) => l.kind !== 'lent').map((l) => <option key={l.id} value={l.id}>{placeName(l)}</option>)}</select></label>
        <label>{t('copies')}<span className="stepper"><button className="btn icon" disabled={n < 2} onClick={() => setN(n - 1)} aria-label={t('minus1')}>−</button><output>{n}</output><button className="btn icon" onClick={() => setN(n + 1)} aria-label={t('plus1')}>+</button></span></label></div>
      <button className="btn primary" onClick={() => { void add({ set: print.set, cn: print.cn, ...v, loc }, n, name, label); setN(1); if (adding) open({ type: 'add', text: '' }); }}>{n === 1 ? t('add1') : t('addN', { n })}</button>
    </details>
  );
}
