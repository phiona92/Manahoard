import { Check, CircleAlert, FolderSync, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useCollection } from '../data/db.ts';
import { canPair, useLink } from '../data/link.ts';
import { canPickFolder, choose, disconnect, openFiles, pack, pickFolder, saved, syncNow, useSync, wake } from '../data/sync.ts';
import { FILE } from '../domain/sync.ts';
import { num, t } from '../i18n.ts';
import { close, locale, open, toast } from '../store.ts';
import { isUninstalledIos, saveFile } from './actions.ts';
import { Modal } from './controls.tsx';
import { LinkChoice, LinkPanel, needsHelp } from './Link.tsx';

const recent = (n: number) => Date.now() - n < 72e6;
export const when = (n: number) => new Date(n).toLocaleString(locale(), recent(n) ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' });
/** Something was changed here that the file does not know yet. */
export const useWaiting = () => { const at = useCollection((s) => s.print), s = useSync(); return s.mode !== 'off' && at !== '' && at !== s.mark; };

/** Whether this device shares its cards with others in any way; null while unknown. */
export function useShared(): boolean | null {
  const file = useSync((s) => (s.known ? s.mode !== 'off' : null)), link = useLink((s) => (s.known ? s.on : null));
  return file || link || (file === null || link === null ? null : false);
}

/** `brief` is for the narrow navigation: a short name where there is little room, and older days without the time. */
export function SyncItem({ brief }: { brief?: boolean }) {
  const s = useSync(), link = useLink(), waiting = useWaiting();
  const wrong = s.trouble || s.asleep || s.choice || needsHelp(link.trouble), last = Math.max(s.last ?? 0, link.last ?? 0);
  return (
    <button onClick={() => open({ type: 'sync' })}><FolderSync aria-hidden />{brief ? <><span className="long">{t('sync')}</span><span className="short">{t('syncShort')}</span></> : <span>{t('sync')}</span>}
      <em>{wrong ? <CircleAlert className="alarm-icon" role="img" aria-label={t('syncAttention')} /> : s.mode === 'file' && waiting && !link.on ? t('syncOpen') : link.on && link.devices < 2 ? t('pairMissing') : last ? (brief && !recent(last) ? new Date(last).toLocaleDateString(locale(), { dateStyle: 'short' }) : when(last)) : ''}</em></button>
  );
}

export function SyncDialog({ code }: { code?: string }) {
  const s = useSync(), pair = canPair();
  const folders = canPickFolder();
  const byFile = s.mode === 'file' || (s.mode === 'off' && !folders && !pair);
  return (
    <Modal title={t('syncTitle')} onClose={close}>
      {s.trouble && <p className="hint warn flat" role="alert">{t(`sync_${s.trouble}`)}</p>}
      {s.choice ? <Choice /> : <>
        {pair && <LinkPanel key={code} code={code} />}
        {s.mode === 'folder' && <section className={pair ? 'panel' : 'panel first-panel'}>
          <h3>{t('syncFolder', { f: s.folder })}</h3>
          {s.asleep ? <><p>{t('syncAsleep')}</p><button className="btn primary" onClick={() => void wake()}>{t('syncWake')}</button><p className="soft">{t('syncAlways')}</p></>
            : <><p className={s.trouble || !s.last ? 'soft' : 'fine'}>{!s.trouble && s.last && <Check aria-hidden />}{s.last ? t('syncLast', { d: when(s.last) }) : t('syncing')}</p>
              <button className="btn" disabled={s.busy} onClick={() => void syncNow()}><RefreshCw />{t('syncNow')}</button></>}
        </section>}
        {s.mode === 'off' && !pair && folders && <section className="panel first-panel"><h3>{t('syncPickTitle')}</h3><p>{t('syncPickHint')}</p><button className="btn primary" onClick={() => void pickFolder()}>{t('syncPick')}</button></section>}
        {byFile && <ByFile />}
        {s.mode === 'off' && !pair && folders && <details><summary>{t('syncInstead')}</summary><ByFile /></details>}
        {s.mode === 'off' && pair && <details className="panel"><summary>{t('syncMoreWays')}<span className="soft">{t('syncMoreFor')}</span></summary>
          <p>{t('syncMoreText')}</p>
          {folders && <section className="panel"><h3>{t('syncCopyTitle')}</h3><p>{t('syncPickHint')}</p><button className="btn" onClick={() => void pickFolder()}>{t('syncPick')}</button></section>}
          <h3 className="by-hand">{t('syncByHand')}</h3><ByFile /></details>}
        {s.mode !== 'off' && <button className="btn full spaced" onClick={() => void disconnect()}>{t(s.mode === 'folder' ? 'syncOffFolder' : 'syncOffFile')}</button>}
      </>}
      {!pair && <p className="soft note apart">{t(folders ? 'syncOthers' : 'syncOthersPhone')}</p>}
    </Modal>
  );
}

function Choice() {
  const c = useSync((s) => s.choice)!;
  const [busy, setBusy] = useState(false);
  const go = async (how: 'both' | 'file') => { setBusy(true); await choose(how); toast(t('syncDone')); };
  if (c.via === 'link') return <LinkChoice c={c} />;
  return (
    <div className="hint flat"><p><b>{t('syncStrangers')}</b></p><p>{t('syncCounts', { a: num(c.here), b: num(c.there) })}</p><p>{t('syncWhich')}</p>
      <div className="wrap"><button className="btn primary" disabled={busy} onClick={() => void go('file')}>{t('syncTakeFile', { n: num(c.there) })}</button><button className="btn" disabled={busy} onClick={() => void go('both')}>{t('syncTakeBoth', { n: num(c.both) })}</button></div></div>
  );
}

/** Two steps, because a web page on a phone may neither open nor write a file on its own. */
function ByFile() {
  const s = useSync(), waiting = useWaiting(), newest = useCollection((x) => x.print);
  const [even, setEven] = useState(false);
  const ready = useRef<{ text: string; mark: string } | null>(null);
  useEffect(() => { ready.current = null; void pack().then((p) => { ready.current = p; }); }, [newest]);
  const take = async (files: FileList | null) => {
    if (!files?.length) return;
    const r = await openFiles([...files]);
    setEven(r === 'even');
    if (r) toast(t(r === 'even' ? 'syncEven' : 'syncAhead'));
  };
  const save = async () => {
    const p = ready.current ?? await pack();
    if (await saveFile(FILE, p.text, 'application/json')) { await saved(p.mark); setEven(true); }
  };
  const fresh = s.mode === 'off';
  return (
    <section className="panel first-panel">
      <ol className="steps">
        <li><h3>{t('syncStep1')}</h3><p>{t(fresh ? 'syncStep1First' : 'syncStep1Hint')}</p>
          <label className={fresh || waiting ? 'btn file' : 'btn file primary'}><input type="file" multiple accept=".json,application/json" onChange={(e) => { void take(e.target.files); e.target.value = ''; }} />{t('syncOpenFile')}</label></li>
        <li><h3>{t('syncStep2')}</h3><p>{t('syncStep2Hint')}</p>
          <button className={waiting || fresh ? 'btn primary' : 'btn'} disabled={!newest || (!waiting && !fresh)} onClick={() => void save()}>{t(!waiting && !fresh ? 'syncNothing' : 'syncSave')}</button></li>
      </ol>
      {(even || (!waiting && s.last)) && !fresh && <p className="fine"><Check aria-hidden />{t('syncLast', { d: when(s.last ?? Date.now()) })}</p>}
      {!canPair() && isUninstalledIos() && <p className="soft">{t('iosHint')}</p>}
    </section>
  );
}
