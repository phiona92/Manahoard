import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { create } from 'zustand';
import { protect, snapshot, useCollection } from '../data/db.ts';
import { canPickFolder } from '../data/sync.ts';
import { noticeFor, runsOn } from '../domain/notice.ts';
import { t } from '../i18n.ts';
import { open, usePrefs } from '../store.ts';
import { saveFile, stamp, standalone } from './actions.ts';
import { useShared } from './Sync.tsx';

const runs = runsOn({ ua: navigator.userAgent, touch: navigator.maxTouchPoints, folders: canPickFolder() });

/** Chrome, Edge and Samsung Internet hand out their install dialog once, early on. */
interface Offer extends Event { prompt(): Promise<unknown> }
const useOffer = create<{ offer: Offer | null; done: boolean }>(() => ({ offer: null, done: false }));
if (runs === 'android') {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); useOffer.setState({ offer: e as Offer }); });
  addEventListener('appinstalled', () => { useOffer.setState({ offer: null, done: true }); void protect(); });
}

/** Tells people whose cards could get lost what to do about it. */
export function SafetyNotice() {
  const { tiles, newest, ready } = useCollection();
  const closed = usePrefs((s) => s.closed);
  const synced = useShared();
  const { offer, done } = useOffer();
  const [kept, setKept] = useState<boolean | null>(null);
  const [how, setHow] = useState(false), [wide, setWide] = useState(false);
  const file = useRef<string | null>(null);
  const id = useId();

  useEffect(() => {
    if (runs !== 'android') return;
    // The browser is asked with the first change, so its answer may come a moment later.
    const look = () => void (navigator.storage?.persisted?.() ?? Promise.resolve(false)).then(setKept, () => setKept(false));
    look();
    const later = setTimeout(look, 1000);
    return () => clearTimeout(later);
  }, [newest, done]);

  const kind = ready ? noticeFor({ runs, installed: standalone() || done, cards: tiles.reduce((n, x) => n + x.qty, 0), kept, synced, closed }, Date.now()) : null;
  // Prepared ahead: Safari only opens the share sheet right after a tap.
  useEffect(() => {
    file.current = null;
    if (kind !== 'move') return;
    let live = true;
    void snapshot().then((d) => { if (live) file.current = JSON.stringify(d); });
    return () => { live = false; };
  }, [kind, newest]);
  if (!kind) return null;

  const mac = runs === 'mac';
  const hide = () => usePrefs.setState({ closed: { ...closed, [kind]: Date.now() } });
  const save = async () => { if (await saveFile(`manahoard-${stamp()}.json`, file.current ?? JSON.stringify(await snapshot()), 'application/json')) setHow(true); };
  const howButton = <button className="btn" aria-expanded={how} onClick={() => setHow(!how)}>{t('safeHow')}</button>;
  return (
    <section data-open={wide || undefined} className={`hint safety ${kind === 'install' ? 'warn' : kind === 'sync' ? '' : 'bad'}`} aria-labelledby={id}>
      <h3 id={id}>{t(kind === 'move' ? 'moveTitle' : kind === 'first' ? 'firstTitle' : kind === 'install' ? 'installTitle' : 'keepTitle')}</h3>
      {kind === 'sync' ? <button className="btn what" onClick={() => open({ type: 'sync' })}>{t('safeSet')}</button> : <button className="btn what" aria-expanded={wide} onClick={() => setWide(!wide)}>{t(wide ? 'safeLess' : 'safeWhat')}</button>}
      <button className="clear" onClick={hide} aria-label={t('close')}><X /></button>
      {wide && kind === 'move' && <><p>{t(mac ? 'moveTextMac' : 'moveText')}</p><p>{t('moveEmpty')}</p>
        <div className="wrap"><button className="btn primary" onClick={() => void save()}>{t('moveSave')}</button>{howButton}</div>
        {how && <ol><li>{t('howSave')}</li><li>{t(mac ? 'howDock' : 'howHome')}</li><li>{t(mac ? 'howBackMac' : 'howBack')}</li></ol>}</>}
      {wide && kind === 'first' && <><p>{t('firstText')}</p><p>{t(mac ? 'howDock' : 'howHome')}</p></>}
      {wide && kind === 'install' && <><p>{t('installText')}</p>
        <div className="wrap">{offer ? <button className="btn primary" onClick={() => { useOffer.setState({ offer: null }); void offer.prompt(); }}>{t('installIt')}</button> : howButton}</div>
        {how && !offer && <p>{t('howMenu')}</p>}</>}
    </section>
  );
}
