import { useEffect, useMemo, useRef, useState } from 'react';
import { resolveAll, useCatalog } from '../data/client.ts';
import { applyPlan, useCollection } from '../data/db.ts';
import { toCsv } from '../domain/csv.ts';
import { plan, read } from '../domain/import.ts';
import { copyOf } from '../domain/stock.ts';
import { decode } from '../domain/text.ts';
import type { Column, Columns, Match, Options, Resolved, Table } from '../domain/import.ts';
import { UNSORTED } from '../domain/stock.ts';
import { many, num, t } from '../i18n.ts';
import { close, show, toast } from '../store.ts';
import { isUninstalledIos, placeName, saveFile } from './actions.ts';
import { useDraft } from './useDraft.ts';
import { Modal, Seg } from './controls.tsx';

interface Loaded { file: string; text: string; table: Table; found: Resolved[] }
const LIMIT = 30e6;
const title = (m: Match) => `${m.name}, ${m.set.toUpperCase()} ${m.cn}`;

/** Files with what was left open, as this app saves them. They hold only a part of a folder. */
const REST = 'manahoard-rest';
const STEP = 300;
const NAMES: [Column, Parameters<typeof t>[0]][] = [['name', 'cName'], ['qty', 'cQty'], ['set', 'cSet'], ['setName', 'cSetName'], ['cn', 'cNumber'], ['lang', 'cLang'], ['finish', 'cFinish'], ['cond', 'cCond'], ['place', 'cPlace'], ['price', 'cPrice'], ['sid', 'cId']];

/** A table with headings nobody knows: the user says what the columns hold. */
export function Assign({ table, onDone, onBack }: { table: NonNullable<Table['unknown']>; onDone: (c: Columns) => void; onBack: () => void }) {
  const [as, setAs] = useState<(Column | '')[]>(table.header.map(() => ''));
  const set = (i: number, c: Column | '') => setAs(as.map((x, k) => (k === i ? c : x === c ? '' : x)));
  return <>
    <p>{t('whichColumns')}</p>
    <div className="table spaced"><table><thead><tr><th scope="col">{t('column')}</th><th scope="col">{t('example')}</th><th scope="col">{t('holds')}</th></tr></thead>
      <tbody>{table.header.map((h, i) => <tr key={i}><th scope="row">{h || i + 1}</th><td>{table.sample.map((r) => r[i]).filter(Boolean).join(' · ')}</td>
        <td><select aria-label={`${t('holds')}: ${h || i + 1}`} data-on={!!as[i] || undefined} value={as[i]} onChange={(e) => set(i, e.target.value as Column | '')}><option value="">{t('ignore')}</option>{NAMES.map(([c, k]) => <option key={c} value={c}>{t(k)}</option>)}</select></td></tr>)}</tbody></table></div>
    <div className="foot"><button className="btn" onClick={onBack}>{t('back')}</button><button className="btn primary" disabled={!as.includes('name') && !as.includes('sid')} onClick={() => onDone(Object.fromEntries(as.flatMap((c, i) => (c ? [[c, i]] : []))))}>{t('readIt')}</button></div>
  </>;
}

export function ImportDialog({ file }: { file?: File }) {
  const ready = useCatalog((s) => s.state === 'ready');
  const { stock, places } = useCollection();
  const [data, setData] = useState<Loaded | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'empty' | 'big' | 'noText' | 'failed'>('idle');
  const [done, setDone] = useState<[number, number] | null>(null), [lines, setLines] = useState(STEP);
  const [odd, setOdd] = useState<{ file: string; text: string; unknown: NonNullable<Table['unknown']> } | null>(null);
  /** Counts up with every reading, and to stop one. */
  const run = useRef(0);
  useEffect(() => () => { run.current++; }, []);
  const [paste, setPaste] = useDraft('import');
  const [o, setO] = useState<Options>({ mode: 'match', folders: true, decks: true, target: UNSORTED.id });
  /** Decision per line: a print, or null to leave the line out. */
  const [picks, setPicks] = useState<Map<number, Match | null>>(new Map());

  const load = async (name: string, text: string, columns?: Columns) => {
    const me = ++run.current;
    setState('busy');
    // The button says so before the work begins.
    await new Promise((r) => setTimeout(r));
    const table = read(text, columns);
    if (table.unknown) { setOdd({ file: name, text, unknown: table.unknown }); return setState('idle'); }
    if (!table.rows.length) return setState('empty');
    const found = await resolveAll(table.rows, (n) => { if (me === run.current) setDone([n, table.rows.length]); return me === run.current; }).catch(() => undefined);
    if (me !== run.current) return;
    setDone(null);
    if (!found) return setState('failed');
    setLines(STEP);
    setOdd(null);
    if (name.startsWith(REST)) setO((x) => ({ ...x, mode: 'add' }));
    // Only clear suggestions start as accepted; a choice between printings is up to the owner.
    setPicks(new Map(found.flatMap((f, i) => (f.problem ? [[i, f.problem === 'spelling' || f.problem === 'finish' ? f.match : null] as const] : []))));
    setData({ file: name, text, table, found });
    setState('idle');
  };
  const stop = () => { run.current++; setDone(null); setState('idle'); };
  const pick = async (f?: File) => {
    if (!f) return;
    if (f.size > LIMIT) return setState('big');
    const text = decode(await f.arrayBuffer());
    if (text === null) setState('noText'); else await load(f.name, text);
  };
  const going = useRef(false);
  const [started, setStarted] = useState(false);
  if (file && ready && !started) { setStarted(true); void pick(file); }

  const result = useMemo(() => data && plan(data.table, data.table.rows.flatMap((row, i) => {
    const f = data.found[i]!;
    const match = picks.has(i) ? picks.get(i)! : f.match;
    return match ? [{ row: { ...row, lang: row.lang || f.lang || 'en' }, match }] : [];
  }), stock, places, o, data.table.rows.flatMap((row, i) => {
    const f = data.found[i]!;
    return (picks.has(i) ? picks.get(i) : f.match) ? [] : [{ row, names: [row.name, ...(row.short ? [row.short] : []), ...f.options.map((m) => m.name)] }];
  })), [data, picks, o, stock, places]);

  if (odd) return <Modal wide title={t('importTitle')} onClose={close}>{state === 'busy' ? <Going done={done} onStop={stop} /> : <Assign table={odd.unknown} onBack={() => setOdd(null)} onDone={(c) => void load(odd.file, odd.text, c)} />}</Modal>;
  if (!data || !result) return (
    <Modal title={t('importTitle')} onClose={close}>
      {isUninstalledIos() && <p className="hint warn flat">{t('iosHint')}</p>}
      <label className="btn primary file"><input type="file" accept=".csv,.txt,.tsv,.dek,text/csv,text/plain" disabled={!ready || state === 'busy'} onChange={(e) => void pick(e.target.files?.[0])} />{t(state === 'busy' || !ready ? 'reading' : 'pick')}</label>
      {done && <Going done={done} onStop={stop} />}
      <label className="paste">{t('orPaste')}<textarea rows={7} value={paste} placeholder={t('paste')} onChange={(e) => setPaste(e.target.value)} /></label>
      {state === 'empty' && <p className="hint warn flat" role="alert">{t('unreadable')}</p>}
      {state === 'noText' && <p className="hint warn flat" role="alert">{t('noText')}</p>}
      {state === 'failed' && <p className="hint warn flat" role="alert">{t('readFailed')}</p>}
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
  const away = result.moves.filter((m) => !m.to), strange = [...new Set(table.rows.flatMap((r) => r.odd ?? []))], asText = table.format === 'Text';
  const go = async () => {
    if (going.current) return;
    going.current = true;
    // Closes only once it is saved, so nothing that was sorted out here is lost if it cannot be.
    await applyPlan(result, data.file, `${o.mode}\n${data.text}`).finally(() => { going.current = false; });
    setPaste('');
    close();
    show({ kind: 'all' });
    toast(t('imported', { n: num(result.plus) }), true);
  };
  return (
    <Modal wide title={t('importTitle')} onClose={close}>
      <div className="import">
        <section className="panel"><h3 className="ellipsis">{data.file}</h3><p className="soft">{many('recognised', table.rows.length, { f: table.format === 'Text' ? t('exportTxt') : table.format })}</p>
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
      {!!table.skipped?.length && <div className="hint warn flat"><details><summary>{many('skipped', table.skipped.length)}</summary><p>{table.skipped.slice(0, 50).map((x) => `${t('line')} ${num(x.line)}: ${x.text}`).join(', ')}</p></details></div>}
      {strange.length > 0 && <p className="hint warn flat"><span>{t('oddWords')}: <b>{strange.slice(0, 20).join(', ')}</b></span></p>}
      {trouble.length > 0 && <section className="panel need">
        <div className="need-head"><h3>{many('need', trouble.length)}</h3>
          <button className="btn" onClick={() => setPicks(new Map(trouble.map((i) => [i, picks.get(i) ?? found[i]!.match])))}>{t('allFit')}</button>
          <button className="btn" disabled={!left.length} onClick={() => void (asText ? saveFile(`${REST}.txt`, left.map((i) => table.rows[i]!.raw.join('')).join('\n') + '\n', 'text/plain') : saveFile(`${REST}.csv`, toCsv([table.header, ...left.map((i) => table.rows[i]!.raw)]), 'text/csv'))}>{t(asText ? 'saveTxt' : 'saveCsv')}</button></div>
        <div className="table"><table>
          <thead><tr><th scope="col">{t('line')}</th><th scope="col">{t('inFile')}</th><th scope="col">{t('problem')}</th><th scope="col">{t('choice')}</th></tr></thead>
          <tbody>{trouble.slice(0, lines).map((i) => {
            const r = table.rows[i]!, f = found[i]!, now = picks.get(i);
            return <tr key={i}><td>{num(r.line)}</td><th scope="row">{r.qty}× {[r.name || r.sid, r.set.toUpperCase() || r.setName, r.cn].filter(Boolean).join(', ')}</th><td>{why(i)}</td>
              <td>{f.match ? <select aria-label={`${t('choice')}: ${r.name}`} data-on={!!now || undefined} value={now ? f.options.indexOf(now) : -1} onChange={(e) => set(i, f.options[Number(e.target.value)] ?? null)}>
                <option value={-1}>{t('leave')}</option>{f.options.map((m, k) => <option key={k} value={k}>{`${title(m)} (${m.setName}, ${m.released.slice(0, 4)})`}</option>)}</select> : <span className="soft">{t('noHit')}</span>}</td></tr>;
          })}</tbody></table></div>
        {trouble.length > lines && <button className="btn full" onClick={() => setLines(lines + STEP)}>{t('moreLines', { n: num(trouble.length - lines) })}</button>}
      </section>}
      {away.length > 0 && <section className="panel"><details><summary>{many('whatGoes', result.minus)}</summary><ul className="plain">{away.slice(0, STEP).map((m) => { const c = copyOf(m.from!); return <li key={m.from}>{m.qty}× {m.name}, {c.set.toUpperCase()} {c.cn}, {placeName(places.get(c.loc))}</li>; })}</ul>{away.length > STEP && <p className="soft">{t('andMore', { n: num(away.length - STEP) })}</p>}</details></section>}
      {!!result.kept && <p className="hint flat spaced">{many('keptOpen', result.kept)}</p>}
      <div className="foot"><p className="soft">{o.mode === 'match' ? t('result', { a: num(result.plus), b: num(result.minus), c: num(result.same) }) : t('resultPlus', { a: num(result.plus) })} {t('undoHint')}</p>
        <button className="btn" onClick={close}>{t('cancel')}</button>
        <button className="btn primary" disabled={!total} onClick={() => void go()}>{!total ? t(left.length ? 'chooseFirst' : 'nothingToDo') : result.minus ? t('doMatch') : t('doImport', { n: num(result.plus) })}</button></div>
    </Modal>
  );
}

/** How far a long list is, and a way out. */
export function Going({ done, onStop }: { done: [number, number] | null; onStop: () => void }) {
  return <div className="going" role="status"><span>{done ? t('sorting', { a: num(done[0]), b: num(done[1]) }) : t('reading')}</span>{done && <progress value={done[0]} max={done[1]} />}<button className="btn small" onClick={onStop}>{t('stop')}</button></div>;
}
