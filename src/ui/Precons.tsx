import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { precons, useCatalog } from '../data/client.ts';
import { useCollection } from '../data/db.ts';
import { countOwn, findPrecons, isCommander, ownedOf } from '../domain/precons.ts';
import type { Precon } from '../domain/precons.ts';
import { num, t } from '../i18n.ts';
import { usePrefs } from '../store.ts';
import { Mana, Seg } from './controls.tsx';
import { useFacts } from './useFacts.ts';

/** Decks as Wizards sold them, newest first: name, commander and colours under each year. */
export function PreconList({ find, setFind, busy, onPick }: { find: string; setFind: (s: string) => void; busy: boolean; onPick: (p: Precon) => void }) {
  const version = useCatalog((s) => (s.state === 'ready' ? s.version : null));
  const [all, setAll] = useState<Precon[] | null | 'failed'>();
  const [kind, setKind] = useState<'commander' | 'all'>('commander');
  const [again, setAgain] = useState(0), [by, setBy] = useState<'new' | 'own'>('new');
  const { stock, places, decks } = useCollection(), basics = usePrefs((s) => s.basics), some = stock.size > 0;
  const own = useMemo(() => countOwn(stock.values(), places, decks.planned), [stock, places, decks]);
  useEffect(() => {
    if (!version) return;
    let live = true;
    precons().then((l) => { if (live) setAll(l); }, () => { if (live) setAll('failed'); });
    return () => { live = false; };
  }, [version, again]);
  const list = useMemo(() => (Array.isArray(all) ? all.filter((p) => kind === 'all' || isCommander(p)) : []), [all, kind]);
  const facts = useFacts(useMemo(() => list.flatMap((p) => p.leads), [list]));
  const years = useMemo(() => {
    const m = new Map<string, Precon[]>();
    const hits = findPrecons(list, find, (n) => facts.get(n)?.local);
    // What could be built from loose cards comes first, then what is there at all.
    if (by === 'own') { const share = new Map(hits.map((p) => { const o = ownedOf(p, own, basics); return [p, [o.free / (o.of || 1), o.have / (o.of || 1)] as const]; })); return [['', [...hits].sort((a, b) => share.get(b)![0] - share.get(a)![0] || share.get(b)![1] - share.get(a)![1])] as [string, Precon[]]].filter(([, l]) => l.length); }
    for (const p of hits) { const y = p.released.slice(0, 4); m.set(y, [...(m.get(y) ?? []), p]); }
    return [...m];
  }, [list, find, facts, by, own, basics]);
  if (all === null) return <p className="hint warn flat">{t('noSoldYet')}</p>;
  if (all === 'failed') return <><p className="hint warn flat" role="alert">{t('soldFailed')}</p><button className="btn" onClick={() => { setAll(undefined); setAgain(again + 1); }}>{t('retry')}</button></>;
  return (
    <>
      <div className="find big"><Search aria-hidden /><input type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} value={find} placeholder={t('findSold')} aria-label={t('findSold')} onChange={(e) => setFind(e.target.value)} /></div>
      <div className="spaced"><Seg<'commander' | 'all'> label={t('format')} value={kind} options={[['commander', t('soldCommander')], ['all', t('soldAll')]]} onChange={setKind} /></div>
      {some && <div className="spaced"><Seg<'new' | 'own'> label={t('sort')} value={by} options={[['new', t('soldNew')], ['own', t('soldOwn')]]} onChange={setBy} />{basics && <p className="soft">{t('soldBasics')}</p>}</div>}
      {all && !years.length && <p className="soft">{t('noSold')}</p>}
      <div className="precons" aria-busy={!all || busy}>{years.map(([y, l]) => (
        <section key={y}>{y && <h3>{y}</h3>}<ul>{l.map((p, i) => { const o = some ? ownedOf(p, own, basics) : null; return (
          <li key={i}><button disabled={busy} onClick={() => onPick(p)}>
            <span><b>{p.name}</b><em>{[...p.leads.map((n) => (facts.get(n)?.local ?? n).split(' // ')[0]), ...(isCommander(p) ? [] : [p.type]), p.set, !y && p.released.slice(0, 4)].filter(Boolean).join(' · ')}</em>{o && o.have > 0 && <em className="have">{t('soldHave', { n: num(o.have), m: num(o.of), f: num(o.free) })}</em>}</span>
            <i><Mana text={[...(p.colors || 'C')].map((c) => `{${c}}`).join('')} /></i>
          </button></li>); })}</ul></section>))}
      </div>
    </>
  );
}
