import { useMemo, useRef, useState } from 'react';
import { resolve, useCatalog } from '../data/client.ts';
import { applyPlan, useCollection } from '../data/db.ts';
import { toCsv } from '../domain/csv.ts';
import { plan, read } from '../domain/import.ts';
import type { Match, Options, Resolved, Table } from '../domain/import.ts';
import { UNSORTED } from '../domain/stock.ts';
import { num, t } from '../i18n.ts';
import { close, show, toast } from '../store.ts';
import { isUninstalledIos, placeName, saveFile } from './actions.ts';
import { Modal, Seg } from './controls.tsx';

interface Loaded { file: string; text: string; table: Table; found: Resolved[] }
const LIMIT = 30e6;
const title = (m: Match) => `${m.name}, ${m.set.toUpperCase()} ${m.cn}`;

export function ImportDialog({ file }: { file?: File }) {
  const ready = useCatalog((s) => s.state === 'ready');
  const { stock, places } = useCollection();
  const [data, setData] = useState<Loaded | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'empty' | 'big'>('idle');
  const [paste, setPaste] = useState('');
  const [o, setO] = useState<Options>({ mode: 'match', folders: true, decks: true, target: UNSORTED.id });
  /** Decision per line: a print, or null to leave the line out. */
  const [picks, setPicks] = useState<Map<number, Match | null>>(new Map());

  const load = async (name: string, text: string) => {
    setState('busy');
    const table = read(text);
    if (!table.rows.length) return setState('empty');
    const found = await resolve(table.rows);
    // Only clear suggestions start as accepted; a choice between printings is up to the owner.
    setPicks(new Map(found.flatMap((f, i) => (f.problem ? [[i, f.problem === 'spelling' || f.problem === 'finish' ? f.match : null] as const] : []))));
    setData({ file: name, text, table, found });
    setState('idle');
  };
  const pick = async (f?: File) => { if (f) { if (f.size > LIMIT) setState('big'); else await load(f.name, await f.text()); } };
  const going = useRef(false);
  const [started, setStarted] = useState(false);
  if (file && ready && !started) { setStarted(true); void pick(file); }

  const result = useMemo(() => data && plan(data.table, data.table.rows.flatMap((row, i) => {
    const f = data.found[i]!;
    const match = picks.has(i) ? picks.get(i)! : f.match;
    return match ? [{ row: { ...row, lang: row.lang || f.lang || 'en' }, match }] : [];
  }), stock, places, o), [data, picks, o, stock, places]);

  if (!data || !result) return (
    <Modal title={t('importTitle')} onClose={close}>
      {isUninstalledIos() && <p className="hint warn flat">{t('iosHint')}</p>}
      <label className="btn primary file"><input type="file" accept=".csv,.txt,.tsv,.dek,text/csv,text/plain" disabled={!ready || state === 'busy'} onChange={(e) => void pick(e.target.files?.[0])} />{t(state === 'busy' || !ready ? 'reading' : 'pick')}</label>
      <label className="paste">{t('orPaste')}<textarea rows={7} value={paste} placeholder={t('paste')} onChange={(e) => setPaste(e.target.value)} /></label>
      {state === 'empty' && <p className="hint warn flat" role="alert">{t('unreadable')}</p>}
      {state === 'big' && <p className="hint warn flat" role="alert">{t('tooBig')}</p>}
      <div className="foot"><button className="btn" onClick={close}>{t('cancel')}</button><button className="btn primary" disabled={!paste.trim() || !ready || state === 'busy'} onClick={() => void load(t('pasted'), paste)}>{t('readIt')}</button></div>
    </Modal>
  );

  const { table, found } = data;
  const trouble = found.flatMap((f, i) => (f.problem ? [i] : []));
  const missing = trouble.filter((i) => !found[i]!.match).length;
  const set = (i: number, m: Match | null) => setPicks(new Map(picks).set(i, m));
  const why = (i: number) => { const p = found[i]!.problem!; return p === 'spelling' ? t('pSpelling') : p === 'several' ? t('pSeveral') : p === 'finish' ? t('pFinish', { f: t(table.rows[i]!.finish) }) : t('pMissing'); };
  const left = trouble.filter((i) => !picks.get(i));
  const folders = [...places.values()].filter((l) => l.kind !== 'lent');
  const total = result.plus + result.minus;
  const go = async () => {
    if (going.current) return;
    going.current = true;
    // Closes only once it is saved, so nothing that was sorted out here is lost if it cannot be.
    await applyPlan(result, data.file, `${o.mode}\n${data.text}`).finally(() => { going.current = false; });
    close();
    show({ kind: 'all' });
    toast(t('imported', { n: num(result.plus) }), true);
  };
  return (
    <Modal wide title={t('importTitle')} onClose={close}>
      <div className="import">
        <section className="panel"><h3 className="ellipsis">{data.file}</h3><p className="soft">{t('recognised', { f: table.format === 'Text' ? t('exportTxt') : table.format, n: num(table.rows.length) })}</p>
          <p className="tags"><span className="tag good">{t('clear2', { n: num(found.length - trouble.length) })}</span>{trouble.length > missing && <span className="tag warn">{t('check2', { n: num(trouble.length - missing) })}</span>}{missing > 0 && <span className="tag bad">{t('missing2', { n: num(missing) })}</span>}</p>
          <button className="btn" onClick={() => setData(null)}>{t('otherFile')}</button></section>
        <section className="panel">
          {table.hasPlaces && <><h3>{t('what')}</h3>
            <label className="check"><input type="checkbox" checked={o.folders} onChange={(e) => setO({ ...o, folders: e.target.checked })} />{t('wFolders')}</label>
            <label className="check"><input type="checkbox" checked={o.decks} onChange={(e) => setO({ ...o, decks: e.target.checked })} />{t('wDecks')}</label></>}
          {(!table.hasPlaces || !o.folders || !o.decks) && <label className="stack">{t('target')}<select value={o.target} onChange={(e) => setO({ ...o, target: e.target.value })}>{folders.map((l) => <option key={l.id} value={l.id}>{placeName(l)}</option>)}</select></label>}
        </section>
        <section className="panel"><Seg<Options['mode']> label={t('have')} value={o.mode} options={[['match', t('match')], ['add', t('plus')]]} onChange={(mode) => setO({ ...o, mode })} />{o.mode === 'match' && <p className="soft">{t('matchHint')}</p>}</section>
      </div>
      {trouble.length > 0 && <section className="panel need">
        <div className="need-head"><h3>{t('need', { n: num(trouble.length) })}</h3>
          <button className="btn" onClick={() => setPicks(new Map(trouble.map((i) => [i, picks.get(i) ?? found[i]!.match])))}>{t('allFit')}</button>
          <button className="btn" disabled={!left.length} onClick={() => void saveFile('manahoard-rest.csv', toCsv([...(table.header.length ? [table.header] : []), ...left.map((i) => table.rows[i]!.raw)]), 'text/csv')}>{t('saveCsv')}</button></div>
        <div className="table"><table>
          <thead><tr><th scope="col">{t('line')}</th><th scope="col">{t('inFile')}</th><th scope="col">{t('problem')}</th><th scope="col">{t('choice')}</th></tr></thead>
          <tbody>{trouble.slice(0, 300).map((i) => {
            const r = table.rows[i]!, f = found[i]!, now = picks.get(i);
            return <tr key={i}><td>{num(r.line)}</td><th scope="row">{r.qty}× {[r.name || r.sid, r.set.toUpperCase() || r.setName, r.cn].filter(Boolean).join(', ')}</th><td>{why(i)}</td>
              <td>{f.match ? <select aria-label={`${t('choice')}: ${r.name}`} data-on={!!now || undefined} value={now ? f.options.indexOf(now) : -1} onChange={(e) => set(i, f.options[Number(e.target.value)] ?? null)}>
                <option value={-1}>{t('leave')}</option>{f.options.map((m, k) => <option key={k} value={k}>{`${title(m)} (${m.setName}, ${m.released.slice(0, 4)})`}</option>)}</select> : <span className="soft">{t('noHit')}</span>}</td></tr>;
          })}</tbody></table></div>
      </section>}
      <div className="foot"><p className="soft">{o.mode === 'match' ? t('result', { a: num(result.plus), b: num(result.minus), c: num(result.same) }) : t('resultPlus', { a: num(result.plus) })} {t('undoHint')}</p>
        <button className="btn" onClick={close}>{t('cancel')}</button>
        <button className="btn primary" disabled={!total} onClick={() => void go()}>{!total ? t('nothingToDo') : result.minus ? t('doMatch') : t('doImport', { n: num(result.plus) })}</button></div>
    </Modal>
  );
}
