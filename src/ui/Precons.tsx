import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { precons, useCatalog } from '../data/client.ts';
import { findPrecons, isCommander } from '../domain/precons.ts';
import type { Precon } from '../domain/precons.ts';
import { t } from '../i18n.ts';
import { Mana, Seg } from './controls.tsx';
import { useFacts } from './useFacts.ts';

/** Decks as Wizards sold them, newest first: name, commander and colours under each year. */
export function PreconList({ find, setFind, busy, onPick }: { find: string; setFind: (s: string) => void; busy: boolean; onPick: (p: Precon) => void }) {
  const version = useCatalog((s) => (s.state === 'ready' ? s.version : null));
  const [all, setAll] = useState<Precon[] | null | 'failed'>();
  const [kind, setKind] = useState<'commander' | 'all'>('commander');
  const [again, setAgain] = useState(0);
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
    for (const p of findPrecons(list, find, (n) => facts.get(n)?.local)) { const y = p.released.slice(0, 4); m.set(y, [...(m.get(y) ?? []), p]); }
    return [...m];
  }, [list, find, facts]);
  if (all === null) return <p className="hint warn flat">{t('noSoldYet')}</p>;
  if (all === 'failed') return <><p className="hint warn flat" role="alert">{t('soldFailed')}</p><button className="btn" onClick={() => { setAll(undefined); setAgain(again + 1); }}>{t('retry')}</button></>;
  return (
    <>
      <div className="find big"><Search aria-hidden /><input type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} value={find} placeholder={t('findSold')} aria-label={t('findSold')} onChange={(e) => setFind(e.target.value)} /></div>
      <div className="spaced"><Seg<'commander' | 'all'> label={t('format')} value={kind} options={[['commander', t('soldCommander')], ['all', t('soldAll')]]} onChange={setKind} /></div>
      {all && !years.length && <p className="soft">{t('noSold')}</p>}
      <div className="precons" aria-busy={!all || busy}>{years.map(([y, l]) => (
        <section key={y}><h3>{y}</h3><ul>{l.map((p, i) => (
          <li key={i}><button disabled={busy} onClick={() => onPick(p)}>
            <span><b>{p.name}</b><em>{[...p.leads.map((n) => (facts.get(n)?.local ?? n).split(' // ')[0]), ...(isCommander(p) ? [] : [p.type]), p.set].join(' · ')}</em></span>
            <i><Mana text={[...(p.colors || 'C')].map((c) => `{${c}}`).join('')} /></i>
          </button></li>))}</ul></section>))}
      </div>
    </>
  );
}
