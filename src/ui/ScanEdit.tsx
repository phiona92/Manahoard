import { Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { rows, search, versions } from '../data/client.ts';
import type { Versions } from '../data/client.ts';
import type { Row } from '../data/catalog.ts';
import { db } from '../data/db.ts';
import type { ScanItem } from '../domain/scans.ts';
import { startFinish } from '../domain/scans.ts';
import { CONDITIONS, FINISHES } from '../domain/stock.ts';
import type { Condition } from '../domain/stock.ts';
import { euro, num, t } from '../i18n.ts';
import { usePrefs } from '../store.ts';
import { CardArt } from './CardArt.tsx';
import { Modal, useDebounced } from './controls.tsx';
import { langName, languages } from './Dialogs.tsx';
import { patch } from './Scan.tsx';

/** Everything about one scanned card. Changes apply at once. */
export function ScanEdit({ x, prefer, onClose }: { x: ScanItem; prefer: string; onClose: () => void }) {
  const prices = usePrefs((s) => s.prices);
  const [v, setV] = useState<Versions | null>(null);
  const [all, setAll] = useState(false);
  const [other, setOther] = useState(false);
  const line = useRef<HTMLCanvasElement>(null);
  useEffect(() => { let live = true; void versions(x.set, x.cn, prefer).then((r) => { if (live) setV(r); }); return () => { live = false; }; }, [x.set, x.cn, prefer]);
  useEffect(() => { if (x.line) void createImageBitmap(new Blob([x.line], { type: 'image/jpeg' })).then((b) => { const c = line.current; if (!c) return; c.width = b.width; c.height = b.height; c.getContext('2d')!.drawImage(b, 0, 0); }); }, [x.line, other]);
  if (other) return <Other x={x} prefer={prefer} onBack={() => setOther(false)} onDone={onClose} />;
  const same = v?.prints.filter((p) => p.same) ?? [], rest = v?.prints.filter((p) => !p.same) ?? [];
  const shown = all ? [...same, ...rest] : same;
  return (
    <Modal title={<>{x.local ?? x.name}{x.local && x.local !== x.name && <small>{x.name}</small>}</>} onClose={onClose}>
      {x.line && <><canvas className="cardline" ref={line} role="img" aria-label={t('yourPhoto')} /><p className="soft tiny">{t('printHint')}</p></>}
      <ul className="versions-list">{shown.map((p) => { const on = p.set === x.set && p.cn === x.cn; return <li key={p.p}><button aria-pressed={on && !x.open} data-guess={(on && x.open) || undefined} onClick={() => void patch(x, { set: p.set, cn: p.cn, sid: p.sid, eur: p.eur, eurFoil: p.eurFoil, open: false, finish: x.finish === 'foil' && !(p.flags & 2) ? startFinish(p.flags, false) : x.finish })}>
        <CardArt sid={p.sid} name={x.name} type="" size="thumb" img={p.img > 0} /><span><b>{p.setName}</b><span>{p.set.toUpperCase()} {p.cn} · {p.released.slice(0, 4)}{prices && p.eur !== null && ` · ${euro(p.eur)}`}</span></span></button></li>; })}</ul>
      {rest.length > 0 && !all && <button className="btn full" onClick={() => setAll(true)}>{t('morePrints', { n: num(rest.length) })}</button>}
      <div className="fields spaced">
        <label>{t('langs')}<select value={x.lang} onChange={(e) => void patch(x, { lang: e.target.value })}>{[...new Set([...languages(), x.lang])].map((l) => <option key={l} value={l}>{langName(l)}</option>)}</select></label>
        <label>{t('finish')}<select value={x.finish} onChange={(e) => void patch(x, { finish: e.target.value as ScanItem['finish'] })}>{FINISHES.map((f) => <option key={f} value={f}>{t(f)}</option>)}</select></label>
        <label>{t('condition')}<select value={x.cond} onChange={(e) => void patch(x, { cond: e.target.value as Condition })}>{CONDITIONS.map((c) => <option key={c} value={c}>{t(c)}</option>)}</select></label>
        <label>{t('copies')}<span className="stepper"><button className="btn icon" disabled={x.qty < 2} onClick={() => void patch(x, { qty: x.qty - 1 })} aria-label={t('minus1')}>−</button><output>{x.qty}</output><button className="btn icon" onClick={() => void patch(x, { qty: x.qty + 1 })} aria-label={t('plus1')}>+</button></span></label>
      </div>
      <div className="foot"><button className="btn danger" onClick={() => { void db.scans.delete(x.id!); onClose(); }}>{t('remove')}</button><button className="btn" onClick={() => setOther(true)}>{t('otherCard')}</button><button className="btn primary" onClick={onClose}>{t('done')}</button></div>
    </Modal>
  );
}

/** For the rare wrong guess: look the right card up by name. */
function Other({ x, prefer, onBack, onDone }: { x: ScanItem; prefer: string; onBack: () => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 90);
  const [hits, setHits] = useState<Row[]>([]);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  useEffect(() => { let live = true; if (q) void search(q, prefer).then(async (f) => { const r = await rows(f.ids.slice(0, 12), f.prints.slice(0, 12), prefer); if (live) setHits(r); }); return () => { live = false; }; }, [q, prefer]);
  const pick = async (r: Row) => {
    const v = await versions(r.set, r.cn, prefer), p = v?.prints.find((y) => y.set === r.set && y.cn === r.cn);
    if (v && p) await patch(x, { name: v.name, local: v.local, set: p.set, cn: p.cn, sid: p.sid, eur: p.eur, eurFoil: p.eurFoil, open: v.prints.length > 1, finish: startFinish(p.flags, x.finish === 'foil') });
    if (v && v.prints.length > 1) onBack(); else onDone();
  };
  return (
    <Modal title={t('otherCard')} back={onBack} onClose={onDone}>
      <div className="find big"><Search aria-hidden /><input ref={field} type="search" autoComplete="off" autoCorrect="off" spellCheck={false} value={text} placeholder={t('placeholder')} aria-label={t('placeholder')} onChange={(e) => setText(e.target.value)} /></div>
      <ul className="hits">{(q ? hits : []).map((r) => <li key={r.o}><button onClick={() => void pick(r)}><CardArt sid={r.sid} name={r.name} type="" size="thumb" img={r.img} /><span><b>{r.local ?? r.name}</b><span>{r.localType || r.type}</span></span></button></li>)}</ul>
    </Modal>
  );
}
