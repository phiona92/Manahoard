import { Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { rows, search, versions } from '../data/client.ts';
import type { Versions } from '../data/client.ts';
import type { Row } from '../data/catalog.ts';
import type { ScanItem } from '../domain/scans.ts';
import { fitFinish, startFinish } from '../domain/scans.ts';
import { CONDITIONS, FINISHES } from '../domain/stock.ts';
import type { Condition } from '../domain/stock.ts';
import { euro, num, t } from '../i18n.ts';
import { usePrefs } from '../store.ts';
import { CardArt } from './CardArt.tsx';
import { Modal, useDebounced } from './controls.tsx';
import { langName, languages } from './Dialogs.tsx';
import { Shot, bump, discard, patch } from './Scan.tsx';

/** Everything about one scanned card. Changes apply at once. */
export function ScanEdit({ x, prefer, onClose, onNext }: { x: ScanItem; prefer: string; onClose: () => void; /** Choosing the printing leads to the next unclear card. */ onNext?: () => void }) {
  const prices = usePrefs((s) => s.prices);
  const [v, setV] = useState<Versions | null>(null);
  const [all, setAll] = useState(false);
  const [other, setOther] = useState(false);
  const line = useRef<HTMLCanvasElement>(null);
  useEffect(() => { let live = true; void versions(x.set, x.cn, prefer).then((r) => { if (live) setV(r); }); return () => { live = false; }; }, [x.set, x.cn, prefer]);
  useEffect(() => { if (x.line) void createImageBitmap(new Blob([x.line], { type: 'image/jpeg' })).then((b) => { const c = line.current; if (!c) return; c.width = b.width; c.height = b.height; c.getContext('2d')!.drawImage(b, 0, 0); }); }, [x.line, other]);
  if (other) return <Other x={x} prefer={prefer} onBack={() => setOther(false)} onDone={onClose} />;
  const same = v?.prints.filter((p) => p.same) ?? [], rest = v?.prints.filter((p) => !p.same) ?? [];
  const now = v?.prints.find((p) => p.set === x.set && p.cn === x.cn);
  const shown = all ? [...same, ...rest] : same;
  return (
    <Modal title={<>{x.local ?? x.name}{x.local && x.local !== x.name && <small>{x.name}</small>}</>} onClose={onClose}>
      {x.line && <><canvas className="cardline" ref={line} role="img" aria-label={t('yourPhoto')} /><p className="soft tiny">{t('printHint')}</p></>}
      <ul className="versions-list">{shown.map((p) => { const on = p.set === x.set && p.cn === x.cn; return <li key={p.p}><button aria-pressed={on && !x.open} data-guess={(on && x.open) || undefined} onClick={() => void patch(x, { set: p.set, cn: p.cn, sid: p.sid, eur: p.eur, eurFoil: p.eurFoil, open: false, finish: fitFinish(p.flags, x.finish) }).then(onNext)}>
        <CardArt sid={p.sid} name={x.name} type="" size="thumb" img={p.img > 0} /><span><b>{p.setName}</b><span>{p.set.toUpperCase()} {p.cn} · {p.released.slice(0, 4)}{prices && p.eur !== null && ` · ${euro(p.eur)}`}</span></span></button></li>; })}</ul>
      {rest.length > 0 && !all && <button className="btn full" onClick={() => setAll(true)}>{t('morePrints', { n: num(rest.length) })}</button>}
      <div className="fields spaced">
        <label>{t('langs')}<select value={x.lang} onChange={(e) => void patch(x, { lang: e.target.value })}>{[...new Set([...languages(), x.lang])].map((l) => <option key={l} value={l}>{langName(l)}</option>)}</select></label>
        <label>{t('finish')}<select value={x.finish} onChange={(e) => void patch(x, { finish: e.target.value as ScanItem['finish'] })}>{FINISHES.map((f) => <option key={f} value={f} disabled={!!now && fitFinish(now.flags, f) !== f && f !== x.finish}>{t(f)}</option>)}</select></label>
        <label>{t('condition')}<select value={x.cond} onChange={(e) => void patch(x, { cond: e.target.value as Condition })}>{CONDITIONS.map((c) => <option key={c} value={c}>{t(c)}</option>)}</select></label>
        <label>{t('copies')}<span className="stepper"><button className="btn icon" disabled={x.qty < 2} onClick={() => void bump(x, -1)} aria-label={t('minus1')}>−</button><output>{x.qty}</output><button className="btn icon" onClick={() => void bump(x, 1)} aria-label={t('plus1')}>+</button></span></label>
      </div>
      <div className="foot"><button className="btn danger" onClick={() => void discard([x]).then(onNext ?? onClose)}>{t('remove')}</button><button className="btn" onClick={() => setOther(true)}>{t('otherCard')}</button><button className="btn primary" onClick={onNext ?? onClose}>{t(onNext ? 'skip' : 'done')}</button></div>
    </Modal>
  );
}

/** Something the scanner has seen but not recognised. It counts once somebody says what it is. */
export function ScanDoubt({ x, prefer, onClose, onNext }: { x: ScanItem; prefer: string; onClose: () => void; onNext?: () => void }) {
  const [other, setOther] = useState(false);
  if (other) return <Other x={x} prefer={prefer} onBack={() => setOther(false)} onDone={onNext ?? onClose} />;
  return (
    <Modal title={t('whichCard')} onClose={onClose}>
      <div className="doubt"><Shot of={x} /><div><p className="soft">{t(x.doubt!.length ? 'maybeOne' : 'unknownText')}</p>
        <ul className="versions-list">{x.doubt!.map((g) => <li key={`${g.set}/${g.cn}`}><button onClick={() => void take(x, g, prefer).then((open) => { if (!open) (onNext ?? onClose)(); })}><CardArt sid={g.sid} name={g.name} type="" size="thumb" /><span><b>{g.local ?? g.name}</b>{g.local && g.local !== g.name && <span>{g.name}</span>}</span></button></li>)}</ul></div></div>
      <button className="btn full" onClick={() => setOther(true)}><Search aria-hidden />{t('findName')}</button>
      <div className="foot"><button className="btn danger" onClick={() => void discard([x]).then(onNext ?? onClose)}>{t('noCard')}</button><button className="btn" onClick={onNext ?? onClose}>{t(onNext ? 'skip' : 'later')}</button></div>
    </Modal>
  );
}
/** Makes the entry this card. Returns whether the printing is still open. */
async function take(x: ScanItem, r: { set: string; cn: string }, prefer: string): Promise<boolean> {
  const v = await versions(r.set, r.cn, prefer), p = v?.prints.find((y) => y.set === r.set && y.cn === r.cn);
  if (!v || !p) return false;
  const open = v.prints.length > 1;
  await patch(x, { name: v.name, local: v.local, set: p.set, cn: p.cn, sid: p.sid, eur: p.eur, eurFoil: p.eurFoil, open, finish: startFinish(p.flags, x.finish === 'foil'), ...(x.doubt ? { doubt: undefined, line: undefined } : {}) });
  return open;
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
    if (await take(x, r, prefer)) onBack(); else onDone();
  };
  return (
    <Modal title={t('otherCard')} back={onBack} onClose={onDone}>
      <div className="find big"><Search aria-hidden /><input ref={field} type="search" autoComplete="off" autoCorrect="off" spellCheck={false} value={text} placeholder={t('placeholder')} aria-label={t('placeholder')} onChange={(e) => setText(e.target.value)} /></div>
      <ul className="hits">{(q ? hits : []).map((r) => <li key={r.o}><button onClick={() => void pick(r)}><CardArt sid={r.sid} name={r.name} type="" size="thumb" img={r.img} /><span><b>{r.local ?? r.name}</b><span>{r.localType || r.type}</span></span></button></li>)}</ul>
    </Modal>
  );
}
