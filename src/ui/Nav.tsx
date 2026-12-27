import { ChevronDown, Layers, Pencil, Plus, Search } from 'lucide-react';
import { useMemo } from 'react';
import type { ReactNode } from 'react';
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

/** Everything a card can be in, with how much lies there. */
export function usePlaces() {
  const { stock, places, decks } = useCollection(), names = useSets(), wishes = useWishes();
  const counted = useMemo(() => {
    const count = new Map<string, number>(), sum = new Map<string, number>();
    let total = 0;
    for (const s of stock.values()) { total += s.qty; count.set(s.loc, (count.get(s.loc) ?? 0) + s.qty); if (s.qty > 0) { const c = homeOf(s.set, names); sum.set(c, (sum.get(c) ?? 0) + s.qty); } }
    // Newest first, as on the shelf in a shop.
    return { count, total, bySet: [...sum].sort((a, b) => (names.get(b[0])?.released ?? '').localeCompare(names.get(a[0])?.released ?? '') || a[0].localeCompare(b[0])) };
  }, [stock, names]);
  const { count } = counted, all = [...places.values()].sort((a, b) => a.name.localeCompare(b.name)), of = (...kinds: string[]) => all.filter((l) => kinds.includes(l.kind));
  const folders = of('box', 'binder');
  return {
    ...counted, names, decks: of('deck').sort(byRank), lent: of('lent').filter((l) => count.get(l.id)),
    folders: count.get(UNSORTED.id) || !folders.length ? [...folders, UNSORTED] : folders,
    waiting: [...decks.decks.values()].reduce((n, d) => n + d.free, 0), cheap: wishes.filter((x) => x.cheap).length,
  };
}
export const sortByScan = () => { usePrefs.setState((p) => ({ scan: { ...p.scan, auto: true } })); show({ kind: 'scan' }); };
export function useFold(k: string): [boolean, () => void] {
  const { folded } = usePrefs(), shut = folded.includes(k);
  return [shut, () => usePrefs.setState({ folded: shut ? folded.filter((x) => x !== k) : [...folded, k] })];
}

/** The same beside the cards on large screens. On phones it is a page, see Places. */
export function Nav() {
  const p = usePlaces(), view = useUi((s) => s.view);
  const on = (id: string) => (view.kind === 'place' && view.id === id ? 'page' as const : undefined);
  const item = (l: Location) => (
    <li key={l.id}>
      <button aria-current={on(l.id)} onClick={() => show({ kind: 'place', id: l.id })}>{l.kind === 'deck' && <DeckMark l={l} />}<span>{placeName(l)}</span><em>{num(p.count.get(l.id) ?? 0)}</em></button>
      {l.id !== UNSORTED.id && on(l.id) && <button className="edit" onClick={() => open({ type: 'location', id: l.id })} aria-label={`${t('edit')}: ${l.name}`}><Pencil /></button>}
    </li>
  );
  const tool = (kind: string, label: string, go: () => void, n?: number) => <li key={kind}><button aria-current={view.kind === kind ? 'page' : undefined} onClick={go}><span>{label}</span>{n ? <em>{num(n)}</em> : null}</button></li>;
  return (
    <nav className="nav" aria-label={t('folders')}>
      <ul className="nav-top"><li><button aria-current={view.kind === 'catalog' ? 'page' : undefined} onClick={() => show({ kind: 'catalog' })}><Search aria-hidden /><span>{t('catalog')}</span></button></li></ul>
      <ul><li><button aria-current={view.kind === 'all' || view.kind === 'places' ? 'page' : undefined} onClick={() => show({ kind: 'all' })}><Layers aria-hidden /><span>{t('collection')}</span><em>{num(p.total)}</em></button></li></ul>
      <Part id="folders" label={t('folders')} add={() => open({ type: 'location', kind: 'box' })} addLabel={t('newFolder')}>{p.folders.map(item)}</Part>
      <Part id="decks" label={t('decks')} add={() => open({ type: 'location', kind: 'deck' })} addLabel={t('newDeck')}>{p.decks.map(item)}</Part>
      <Part id="lists" label={t('tools')}>
        {tool('lists', t('pullList'), () => show({ kind: 'lists' }), p.waiting)}
        {tool('wishes', t('wishes'), () => show({ kind: 'wishes' }), p.cheap)}
        {tool('sort', t('sortTitle'), sortByScan)}
        {tool('ideas', t('ideas'), () => show({ kind: 'ideas' }))}
        {tool('stats', t('stats'), () => show({ kind: 'stats' }))}
        {tool('table', t('playTable'), () => show({ kind: 'table', back: view }))}
      </Part>
      {p.bySet.length > 0 && <Part id="sets" label={t('setsTab')}>{p.bySet.map(([code, n]) => { const name = p.names.get(code)?.name ?? ''; return (
        <li key={code}><button aria-current={view.kind === 'set' && view.code === code ? 'page' : undefined} title={`${code.toUpperCase()} – ${name}`} onClick={() => show({ kind: 'set', code })}><span><b>{code.toUpperCase()}</b> – {name}</span><em>{num(n)}</em></button></li>); })}</Part>}
      {p.lent.length > 0 && <Part id="lent" label={t('lentOut')}>{p.lent.map(item)}</Part>}
      <ul className="nav-end"><li><SyncItem brief /></li></ul>
    </nav>
  );
}

/** A part of the list that folds up. */
export function Part({ id, label, add, addLabel, children }: { id: string; label: string; add?: () => void; addLabel?: string; children: ReactNode }) {
  const [shut, fold] = useFold(id);
  return <><div className="nav-head"><h2><button aria-expanded={!shut} onClick={fold}><ChevronDown aria-hidden />{label}</button></h2>{add && <button onClick={add} aria-label={addLabel} title={addLabel}><Plus /></button>}</div>{!shut && <ul>{children}</ul>}</>;
}
