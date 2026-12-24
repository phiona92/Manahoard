import { ChevronDown, Pencil, Plus } from 'lucide-react';
import { useCollection } from '../data/db.ts';
import { byRank } from '../domain/decks.ts';
import { UNSORTED } from '../domain/stock.ts';
import type { Location } from '../domain/stock.ts';
import { num, t } from '../i18n.ts';
import { open, show, usePrefs, useUi } from '../store.ts';
import { useWishes } from './useWishes.ts';
import { homeOf, useSets } from './useSets.ts';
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
  const names = useSets(), sum = new Map<string, number>();
  for (const s of stock.values()) if (s.qty > 0) { const c = homeOf(s.set, names); sum.set(c, (sum.get(c) ?? 0) + s.qty); }
  // Newest first, as on the shelf in a shop.
  const bySet = [...sum].sort((a, b) => (names.get(b[0])?.released ?? '').localeCompare(names.get(a[0])?.released ?? '') || a[0].localeCompare(b[0]));
  const sorted = [...places.values()].sort((a, b) => a.name.localeCompare(b.name));
  const of = (...kinds: string[]) => { const list = sorted.filter((l) => kinds.includes(l.kind)); return kinds[0] === 'deck' ? list.sort(byRank) : list; };
  const on = (id: string) => (view.kind === 'place' && view.id === id ? 'page' as const : undefined);
  const item = (l: Location) => (
    <li key={l.id}>
      <button aria-current={on(l.id)} onClick={() => show({ kind: 'place', id: l.id })}>{l.kind === 'deck' && <DeckMark l={l} />}<span>{placeName(l)}</span><em>{num(count.get(l.id) ?? 0)}</em></button>
      {l.id !== UNSORTED.id && (on(l.id) || sheet) && <button className="edit" onClick={() => open({ type: 'location', id: l.id })} aria-label={`${t('edit')}: ${l.name}`}><Pencil /></button>}
    </li>
  );
  const { folded } = usePrefs();
  const shut = (k: string) => folded.includes(k);
  const fold = (k: string) => usePrefs.setState({ folded: shut(k) ? folded.filter((x) => x !== k) : [...folded, k] });
  const head = (k: string, label: string, add?: () => void, addLabel?: string) => <div className="nav-head"><h2><button aria-expanded={!shut(k)} onClick={() => fold(k)}><ChevronDown aria-hidden />{label}</button></h2>{add && <button onClick={add} aria-label={addLabel} title={addLabel}><Plus /></button>}</div>;
  const { decks } = useCollection.getState();
  const waiting = [...decks.decks.values()].reduce((n, d) => n + d.free, 0);
  const tool = (kind: string, label: string, go: () => void, n?: number) => <li key={kind}><button aria-current={view.kind === kind ? 'page' : undefined} onClick={go}><span>{label}</span>{n ? <em>{num(n)}</em> : null}</button></li>;
  const cheap = useWishes().filter((x) => x.cheap).length;
  const lent = of('lent').filter((l) => count.get(l.id));
  return (
    <nav className={sheet ? 'nav sheet' : 'nav'} aria-label={t('folders')}>
      <ul><li><button aria-current={view.kind === 'all' ? 'page' : undefined} onClick={() => show({ kind: 'all' })}><span>{t('collection')}</span><em>{num(total)}</em></button></li></ul>
      {head('folders', t('folders'), () => open({ type: 'location', kind: 'box' }), t('newFolder'))}
      {!shut('folders') && <ul>{of('box', 'binder').map(item)}{(count.get(UNSORTED.id) || !of('box', 'binder').length) ? item(UNSORTED) : null}</ul>}
      {head('decks', t('decks'), () => open({ type: 'location', kind: 'deck' }), t('newDeck'))}
      {!shut('decks') && <ul>{of('deck').map(item)}</ul>}
      {head('lists', t('tools'))}
      {!shut('lists') && <ul>
        {tool('lists', t('pullList'), () => show({ kind: 'lists' }), waiting)}
        {tool('wishes', t('wishes'), () => show({ kind: 'wishes' }), cheap)}
        {tool('sort', t('sortTitle'), () => { usePrefs.setState((p) => ({ scan: { ...p.scan, auto: true } })); show({ kind: 'scan' }); })}
        {tool('ideas', t('ideas'), () => show({ kind: 'ideas' }))}
        {tool('stats', t('stats'), () => show({ kind: 'stats' }))}
        {tool('table', t('playTable'), () => show({ kind: 'table', back: view }))}
      </ul>}
      {bySet.length > 0 && <>{head('sets', t('setsTab'))}{!shut('sets') && <ul>{bySet.map(([code, n]) => { const name = names.get(code)?.name ?? ''; return (
        <li key={code}><button aria-current={view.kind === 'set' && view.code === code ? 'page' : undefined} title={`${code.toUpperCase()} – ${name}`} onClick={() => show({ kind: 'set', code })}><span><b>{code.toUpperCase()}</b> – {name}</span><em>{num(n)}</em></button></li>); })}</ul>}</>}
      {lent.length > 0 && <>{head('lent', t('lentOut'))}{!shut('lent') && <ul>{lent.map(item)}</ul>}</>}
      <ul className={sheet ? 'nav-sync' : 'nav-end'}><li><SyncItem /></li>{!sheet && <li><button aria-current={view.kind === 'catalog' ? 'page' : undefined} onClick={() => show({ kind: 'catalog' })}><span>{t('catalog')}</span></button></li>}</ul>
    </nav>
  );
}
