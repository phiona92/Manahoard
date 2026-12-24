import { useEffect, useMemo, useState } from 'react';
import { setSizes } from '../data/client.ts';
import { useCollection } from '../data/db.ts';
import { fold } from '../domain/query.ts';
import { num, t } from '../i18n.ts';
import { show, useUi } from '../store.ts';

/** The catalogue by sets, newest first, with how much of each is in the collection. */
export function SetsPage({ find }: { find: string }) {
  const [list, setList] = useState<Awaited<ReturnType<typeof setSizes>> | null>(null);
  const tiles = useCollection((s) => s.tiles);
  useEffect(() => { let live = true; void setSizes().then((l) => { if (live) setList(l); }); return () => { live = false; }; }, []);
  const mine = useMemo(() => { const m = new Map<string, Set<string>>(); for (const x of tiles) { const s = m.get(x.set) ?? new Set(); s.add(x.cn); m.set(x.set, s); } return m; }, [tiles]);
  if (!list) return <div className="page" />;
  const q = fold(find.trim()), hits = q ? list.filter((s) => s.code.startsWith(q) || fold(s.name).includes(q)) : list;
  const years = new Map<string, typeof hits>();
  for (const s of hits) { const y = s.released.slice(0, 4); years.set(y, [...(years.get(y) ?? []), s]); }
  if (!hits.length) return <div className="empty"><p><b>{t('noSet')}</b></p></div>;
  return (
    <div className="page sets">{[...years].map(([y, l]) => (
      <section key={y}><h3>{y}</h3><ul>{l.map((s) => { const have = mine.get(s.code)?.size ?? 0; return (
        <li key={s.code}><button onClick={() => { useUi.setState({ text: '' }); show({ kind: 'catalog', set: s.code }); }}><b>{s.code.toUpperCase()}</b><span>{s.name}</span><em>{have ? t('haveOf', { a: num(have), b: num(s.n) }) : num(s.n)}</em></button></li>); })}</ul></section>))}
    </div>
  );
}
