import { useEffect, useState } from 'react';
import { forgetCatalog, loadCatalog, printInfo, useCatalog } from '../data/client.ts';
import { canPair, useLink } from '../data/link.ts';
import { useSync } from '../data/sync.ts';
import { db, deleteCollection, deleteEverything, readSnapshot, restore, snapshot, useCollection } from '../data/db.ts';
import type { Backup, Snapshot } from '../data/db.ts';
import { toList, toCollectionCsv } from '../domain/export.ts';
import { close, locale, open, show, toast, usePrefs, region } from '../store.ts';
import type { Lang, Theme } from '../store.ts';
import { cardsText, num, t } from '../i18n.ts';
import { ICONS } from '../icons.ts';
import { PACES } from '../domain/pace.ts';
import type { Pace } from '../domain/pace.ts';
import { iconNote, isUninstalledIos, saveFile, stamp } from './actions.ts';
import { Modal, Seg } from './controls.tsx';
import { useShared } from './Sync.tsx';
import { MORE_LANGUAGES, langName, languages } from './Dialogs.tsx';

export function Settings() {
  const p = usePrefs();
  const c = useCatalog();
  const names = new Intl.DisplayNames(locale(), { type: 'language' });
  const day = (s: string) => new Date(s).toLocaleDateString(region());
  return (
    <Modal title={t('settings')} onClose={close}>
      <Seg<Theme> label={t('look')} value={p.theme} options={[['system', t('system')], ['light', t('light')], ['dark', t('dark')], ['oled', t('oled')]]} onChange={(theme) => usePrefs.setState({ theme })} />
      <IconChoice />
      <Seg<Lang> label={t('language')} value={p.lang} options={[['system', t('system')], ['de', 'Deutsch'], ['en', 'English']]} onChange={(lang) => usePrefs.setState({ lang })} />
      {p.langs.length ? <fieldset className="group"><legend>{t('cardLanguage')}</legend><select value={p.cards} aria-label={t('cardLanguage')} onChange={(e) => usePrefs.setState({ cards: e.target.value })}>{languages().map((l) => <option key={l} value={l}>{langName(l)}</option>)}</select></fieldset>
        : <Seg<string> label={t('cardLanguage')} value={p.cards} options={[['de', t('german')], ['en', t('english')]]} onChange={(cards) => usePrefs.setState({ cards })} />}
      <MoreLanguages />
      <Seg<'y' | 'n'> label={t('prices')} value={p.prices ? 'y' : 'n'} options={[['y', t('yes')], ['n', t('no')]]} onChange={(v) => usePrefs.setState({ prices: v === 'y' })} />
      {c.state === 'ready' && <p className="soft note">{t('pricesInfo', { d: day(c.prices) })}</p>}
      <Seg<'y' | 'n'> label={t('basicsLabel')} value={p.basics ? 'y' : 'n'} options={[['y', t('basicsGiven')], ['n', t('basicsCount')]]} onChange={(v) => usePrefs.setState({ basics: v === 'y' })} />
      <Data />
      {c.state === 'ready' && <section className="panel">
        <h3>{t('catalogue')}</h3>
        <dl><div><dt>{t('asOf')}</dt><dd>{day(c.source)}</dd></div>
          <div><dt>{t('languages')}</dt><dd>{['en', ...c.langs].map((l) => names.of(l)).join(', ')}</dd></div></dl>
        {c.waiting !== null && !c.checking && <p>{t('newerWaits')}</p>}
        <button className="btn" disabled={c.checking} onClick={() => void loadCatalog(c.waiting !== null)}>{c.checking ? t('checking') : c.waiting !== null ? t('updateNow', { n: (c.waiting / 1e6).toLocaleString(locale(), { maximumFractionDigits: c.waiting < 2e6 ? 1 : 0 }) }) : t('check')}</button>
      </section>}
      <details className="panel advanced"><summary>{t('advanced')}</summary>
        <Seg<Pace> label={t('paceLabel')} value={p.pace} options={PACES.map((x) => [x, t(`pace_${x}`)])} onChange={(pace) => { usePrefs.setState({ pace }); void loadCatalog(); }} />
        <p className="soft">{t(`paceText_${p.pace}`)}</p>
        <p className="soft">{t('pacePrices')}</p></details>
      <Danger />
      <section className="panel"><h3>{t('about')}</h3><p>{t(canPair() ? 'localPair' : 'local')}</p><p className="soft">{t('legalText')}</p>
        <details><summary>{t('privacy')}</summary><p>{t('privacyText1')}</p><p>{t('privacyText2')}</p><p>{t('privacyText3')}</p>{canPair() && <p>{t('privacyPair')}</p>}</details>
        <p><a href="licenses.txt" target="_blank" rel="noreferrer">{t('licenses')}</a></p></section>
    </Modal>
  );
}

function IconChoice() {
  const icon = usePrefs((s) => s.icon);
  return (
    <fieldset className="seg icons"><legend>{t('appIcon')}</legend>
      <div>{ICONS.map((x) => (
        <label key={x}><input type="radio" name="icon" checked={x === icon} onChange={() => usePrefs.setState({ icon: x })} /><span><img src={`icons/${x}-192.png`} alt="" width="64" height="64" />{t(`icon_${x}`)}</span></label>
      ))}</div>
      <p className="soft note">{t(iconNote())}</p>
    </fieldset>
  );
}

/** Every language beyond English and German is a download of its own, so it has to be asked for. */
function MoreLanguages() {
  const { langs } = usePrefs(), c = useCatalog();
  const set = (l: string, on: boolean) => {
    usePrefs.setState((s) => ({ langs: MORE_LANGUAGES.filter((x) => (x === l ? on : s.langs.includes(x))), ...(!on && s.cards === l ? { cards: locale() === 'de' && l !== 'de' && s.langs.includes('de') ? 'de' : 'en' } : {}), ...(!on && s.scan.lang === l ? { scan: { ...s.scan, lang: 'en' } } : {}) }));
    void loadCatalog();
  };
  const ready = c.state === 'ready' ? c : null;
  return (
    <details className="panel langs" open={langs.length > 0 || undefined}><summary>{t('moreLangs')}</summary>
      <p className="soft">{t('moreLangsText')}</p>
      <div className="lang-list">{MORE_LANGUAGES.map((l) => { const on = langs.includes(l), size = ready?.sizes[l]; return <label key={l} className="check"><input type="checkbox" checked={on} disabled={!on && !size} onChange={(e) => set(l, e.target.checked)} /><span>{langName(l)}<small>{on && !ready?.langs.includes(l) ? t(ready?.checking ? 'loadingIt' : 'notLoaded') : size ? `${(size / 1e6).toLocaleString(locale(), { maximumFractionDigits: 1 })} MB` : ''}</small></span></label>; })}</div>
    </details>
  );
}

function Data() {
  const { stock, places, slots } = useCollection();
  const linked = useShared();
  const [safe, setSafe] = useState<boolean | null>(null);
  const [backups, setBackups] = useState<Backup[]>([]);
  const [ask, setAsk] = useState<{ d: Snapshot; label: string } | null>(null);
  const [bad, setBad] = useState<'badBackup' | 'newBackup' | 'restoreFailed' | null>(null);
  useEffect(() => {
    void navigator.storage?.persisted?.().then(setSafe);
    void db.backups.orderBy('id').reverse().toArray().then(setBackups);
  }, [stock]);
  const when = (n: number) => new Date(n).toLocaleString(region(), { dateStyle: 'medium', timeStyle: 'short' });
  const stacks = [...stock.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
  const out = async (kind: 'csv' | 'txt') => {
    const info = await printInfo(stacks.map((s) => [s.set, s.cn]));
    const at = new Map(stacks.map((s, i) => [s.key, info[i] ?? undefined]));
    if (kind === 'csv') await saveFile(`manahoard-${stamp()}.csv`, toCollectionCsv(stacks, places, (s) => at.get(s.key), { unsorted: t('unsorted'), lent: t('lentOut') }), 'text/csv');
    else await saveFile(`manahoard-${stamp()}.txt`, toList(stacks, (s) => at.get(s.key)?.name ?? s.name ?? ''), 'text/plain');
  };
  const file = async (f?: File) => {
    setBad(null);
    setAsk(null);
    try { if (f) setAsk({ d: readSnapshot(await f.text()), label: f.name }); } catch (e) { setBad((e as Error).message === 'version' ? 'newBackup' : 'badBackup'); }
  };
  return (
    <section className="panel">
      <h3>{t('data')}</h3>
      <button className="btn" onClick={() => open({ type: 'sync' })}>{t('syncTitle')}</button>
      {isUninstalledIos() && <p className="hint warn flat">{t('iosHint')}</p>}
      <dl>{safe !== null && <div><dt>{t('storage')}</dt><dd>{t(safe ? 'persistent' : 'notPersistent')}</dd></div>}
        <div><dt>{t('lastBackup')}</dt><dd>{backups[0] ? when(backups[0].at) : t('never')}</dd></div></dl>
      <div className="wrap">
        <button className="btn" disabled={!stock.size && !slots.length} onClick={() => void snapshot().then((d) => saveFile(`manahoard-${stamp()}.json`, JSON.stringify(d), 'application/json'))}>{t('saveFile')}</button>
        <button className="btn" disabled={!stock.size} onClick={() => void out('csv')}>{t('exportCsv')}</button>
        <button className="btn" disabled={!stock.size} onClick={() => void out('txt')}>{t('exportTxt')}</button>
      </div>
      <details><summary>{t('restoreIt')}</summary>
        <ul className="choices">{backups.map((b) => <li key={b.id}><button onClick={() => setAsk({ d: b.data, label: when(b.at) })}>{when(b.at)}, {cardsText(b.cards)}</button></li>)}</ul>
        <label className="btn file"><input type="file" accept=".json,application/json" onChange={(e) => void file(e.target.files?.[0])} />{t('restoreFile')}</label>
      </details>
      {bad && <p className="hint warn flat" role="alert">{t(bad)}</p>}
      {ask && <div className="hint flat"><p>{t('restoreAsk')} {linked && t('delSynced')}</p><p><b>{ask.label}</b></p><div className="wrap"><button className="btn" onClick={() => setAsk(null)}>{t('cancel')}</button>
        <button className="btn primary" onClick={() => void restore(ask.d).then(() => { close(); show({ kind: 'all' }); toast(t('restored')); }).catch(() => setBad('restoreFailed'))}>{t('restoreIt')}</button></div></div>}
    </section>
  );
}

function Danger() {
  const { stock, slots, places } = useCollection();
  const linked = useShared(), filed = useSync((s) => s.mode !== 'off'), paired = useLink((s) => s.on);
  const [ask, setAsk] = useState<'cards' | 'all' | null>(null);
  const n = [...stock.values()].reduce((a, s) => a + s.qty, 0);
  const go = async () => {
    if (ask === 'cards') { await deleteCollection(); close(); show({ kind: 'all' }); toast(t('deleted')); return; }
    await deleteEverything(forgetCatalog);
    location.reload();
  };
  return (
    <section className="panel">
      <h3>{t('danger')}</h3>
      <div className="wrap">
        <button className="btn danger" disabled={!stock.size && !slots.length && places.size < 2} aria-pressed={ask === 'cards'} onClick={() => setAsk('cards')}>{t('delCollection')}</button>
        <button className="btn danger" aria-pressed={ask === 'all'} onClick={() => setAsk('all')}>{t('delAll')}</button>
      </div>
      {ask && <div className="hint bad flat"><p>{t(ask === 'cards' ? 'delCollectionText' : 'delAllText')} {ask === 'cards' ? linked && t('delSynced') : <>{filed && t('delAllSynced')} {paired && t('delAllPaired')}</>}</p>
        <div className="wrap"><button className="btn" onClick={() => setAsk(null)}>{t('cancel')}</button><button className="btn solid-danger" onClick={() => void go()}>{ask === 'cards' ? t('sure', { n: num(n) }) : t('sureAll')}</button></div></div>}
    </section>
  );
}
