import { useEffect, useState } from 'react';
import { db } from '../data/db.ts';
import { zip } from '../domain/zip.ts';
import { num, t } from '../i18n.ts';
import { locale, usePrefs } from '../store.ts';
import { saveFile } from './actions.ts';
import { Modal, Seg } from './controls.tsx';
import { SetPicker } from './FilterPane.tsx';
import { langName, languages } from './Dialogs.tsx';
import { setScan } from './Scan.tsx';

export function ScanMenu({ cam, onCamera, onClose, onClear, count }: { cam: { list: MediaDeviceInfo[]; id: string } | null; onCamera: (id: string) => void; onClose: () => void; onClear: () => void; count: number }) {
  const { scan } = usePrefs();
  const [sure, setSure] = useState(false);
  return (
    <Modal title={t('scanOptions')} onClose={onClose}>
      <div className="fields">
        {cam && cam.list.length > 1 && <label className="wide">{t('camera')}<select value={cam.id} onChange={(e) => onCamera(e.target.value)}>{cam.list.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `${t('camera')} ${i + 1}`}</option>)}</select></label>}
        <label className="wide">{t('langs')}<select value={scan.lang} onChange={(e) => setScan({ lang: e.target.value })}>{languages().map((l) => <option key={l} value={l}>{langName(l)}</option>)}</select></label>
      </div>
      <fieldset className="group spaced"><legend>{t('onlyOneSet')}</legend><SetPicker value={scan.set ?? ''} onPick={(s) => setScan({ set: s || null })} /><p className="soft tiny">{t('onlyOneSetHint')}</p></fieldset>
      <Seg<'n' | 'y'> label={t('newCardsAre')} value={scan.foil ? 'y' : 'n'} options={[['n', t('nonfoil')], ['y', t('foil')]]} onChange={(v) => setScan({ foil: v === 'y' })} />
      <Seg<'n' | 'y'> label={t('sound')} value={scan.sound ? 'y' : 'n'} options={[['y', t('yes')], ['n', t('no')]]} onChange={(v) => setScan({ sound: v === 'y' })} />
      {scan.auto && <Seg<'n' | 'y'> label={t('fillDecks')} value={scan.fill ? 'y' : 'n'} options={[['y', t('yes')], ['n', t('no')]]} onChange={(v) => setScan({ fill: v === 'y' })} />}
      {count > 0 && <section className="panel"><h3>{t('thisPile')}</h3><button className="btn danger" onBlur={() => setSure(false)} onClick={() => (sure ? onClear() : setSure(true))}>{sure ? t('reallyDelete') : t('clearPile')}</button></section>}
      <Photos />
      <details className="panel advanced" open={scan.turbo || undefined}><summary>{t('advanced')}</summary>
        <Seg<'n' | 'y'> label={t('turboMode')} value={scan.turbo ? 'y' : 'n'} options={[['n', t('turboOne')], ['y', 'Turbo']]} onChange={(v) => setScan({ turbo: v === 'y' })} />
        <p className="soft">{t('turboText')}</p><p className="soft">{t('turboCost')}</p></details>
    </Modal>
  );
}

function Photos() {
  const on = usePrefs((s) => s.scan.photos);
  const [n, setN] = useState<number | null>(null);
  const [sure, setSure] = useState(false);
  const [file, setFile] = useState<Blob | 'busy' | 'failed' | null>(null);
  const count = () => void db.shots.count().then(setN);
  useEffect(count, []);
  // Two steps, because phones only open the share sheet right after a tap, and packing takes a moment.
  const pack = async () => {
    setFile('busy');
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
  return (
    <section className="panel"><h3>{t('testPhotos')}</h3>
      <label className="check"><input type="checkbox" checked={on} onChange={(e) => setScan({ photos: e.target.checked })} />{t('keepPhotos')}</label>
      <p className="soft">{t('photosHint')}</p>
      {file instanceof Blob ? <><p><b>{t('packed', { n: num(n ?? 0), m: (file.size / 1e6).toLocaleString(locale(), { maximumFractionDigits: 1 }) })}</b> {t('packHint')}</p><button className="btn primary" onClick={() => void saveFile(`manahoard-scans-${new Date().toISOString().slice(0, 10)}.zip`, file, 'application/zip')}>{t('saveZip')}</button></>
        : !!n && <div className="wrap"><button className="btn" disabled={file === 'busy'} onClick={() => void pack()}>{file === 'busy' ? t('packing') : `${t('exportShots')} (${num(n)})`}</button><button className="btn danger" onBlur={() => setSure(false)} onClick={() => { if (!sure) return setSure(true); void db.shots.clear().then(count); setSure(false); }}>{t(sure ? 'reallyDelete' : 'deleteShots')}</button></div>}
      {n === 0 && <p><b>{t('noPhotos')}</b> {t(on ? 'noPhotosHint' : 'noPhotosOff')}</p>}
      {file === 'failed' && <p className="hint warn flat">{t('packFailed')}</p>}
    </section>
  );
}
