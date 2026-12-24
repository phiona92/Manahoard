import { Pencil, Plus } from 'lucide-react';
import { useCollection } from '../data/db.ts';
import { byRank } from '../domain/decks.ts';
import { UNSORTED } from '../domain/stock.ts';
import type { Location } from '../domain/stock.ts';
import { num, t } from '../i18n.ts';
import { open, show, useUi } from '../store.ts';
import { placeName } from './actions.ts';
import { SyncItem } from './Sync.tsx';

export function DeckMark({ l }: { l: Location }) {
  return <span className="mark" style={{ background: l.color }} aria-hidden>{l.code}</span>;
}

/** Everything a card can be in. Shown beside the cards, or as a sheet on phones. */
export function Nav({ sheet }: { sheet?: boolean }) {
  const { stock, places } = useCollection();
  const view = useUi((s) => s.view);
  const count = new Map<string, number>();
  let total = 0;
  for (const s of stock.values()) { total += s.qty; count.set(s.loc, (count.get(s.loc) ?? 0) + s.qty); }
  const sorted = [...places.values()].sort((a, b) => a.name.localeCompare(b.name));
  const of = (...kinds: string[]) => { const list = sorted.filter((l) => kinds.includes(l.kind)); return kinds[0] === 'deck' ? list.sort(byRank) : list; };
  const on = (id: string) => (view.kind === 'place' && view.id === id ? 'page' as const : undefined);
  const item = (l: Location) => (
    <li key={l.id}>
      <button aria-current={on(l.id)} onClick={() => show({ kind: 'place', id: l.id })}>{l.kind === 'deck' && <DeckMark l={l} />}<span>{placeName(l)}</span><em>{num(count.get(l.id) ?? 0)}</em></button>
      {l.id !== UNSORTED.id && (on(l.id) || sheet) && <button className="edit" onClick={() => open({ type: 'location', id: l.id })} aria-label={`${t('edit')}: ${l.name}`}><Pencil /></button>}
    </li>
  );
  const head = (label: string, add?: () => void, addLabel?: string) => <div className="nav-head"><h2>{label}</h2>{add && <button onClick={add} aria-label={addLabel} title={addLabel}><Plus /></button>}</div>;
  const { decks } = useCollection.getState();
  const waiting = [...decks.decks.values()].reduce((n, d) => n + d.free, 0);
  const lent = of('lent').filter((l) => count.get(l.id));
  return (
    <nav className={sheet ? 'nav sheet' : 'nav'} aria-label={t('folders')}>
      <ul><li><button aria-current={view.kind === 'all' ? 'page' : undefined} onClick={() => show({ kind: 'all' })}><span>{t('collection')}</span><em>{num(total)}</em></button></li></ul>
      {head(t('folders'), () => open({ type: 'location', kind: 'box' }), t('newFolder'))}
      <ul>{of('box', 'binder').map(item)}{(count.get(UNSORTED.id) || !of('box', 'binder').length) ? item(UNSORTED) : null}</ul>
      {head(t('decks'), () => open({ type: 'location', kind: 'deck' }), t('newDeck'))}
      <ul>{of('deck').map(item)}</ul>
      {[...places.values()].some((l) => l.kind === 'deck') && <>{head(t('lists'))}<ul><li><button aria-current={view.kind === 'lists' ? 'page' : undefined} onClick={() => show({ kind: 'lists' })}><span>{t('pullList')}</span><em>{num(waiting)}</em></button></li></ul></>}
      {lent.length > 0 && <>{head(t('lentOut'))}<ul>{lent.map(item)}</ul></>}
      <ul className={sheet ? 'nav-sync' : 'nav-end'}><li><SyncItem /></li>{!sheet && <li><button aria-current={view.kind === 'catalog' ? 'page' : undefined} onClick={() => show({ kind: 'catalog' })}><span>{t('catalog')}</span></button></li>}</ul>
    </nav>
  );
}
