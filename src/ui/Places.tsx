import { BarChart3, ChevronRight, Download, Folder, HandHelping, Heart, Inbox, Layers, Lightbulb, ListTodo, Shuffle, Swords } from 'lucide-react';
import type { ReactNode } from 'react';
import { UNSORTED } from '../domain/stock.ts';
import type { Location } from '../domain/stock.ts';
import { num, t } from '../i18n.ts';
import { open, show, useUi } from '../store.ts';
import { placeName } from './actions.ts';
import { DeckMark, Part, sortByScan, usePlaces } from './Nav.tsx';
import { Page } from './Pages.tsx';
import { SyncItem } from './Sync.tsx';

function Row({ icon, label, n, go }: { icon: ReactNode; label: ReactNode; n?: number; go: () => void }) {
  return <li><button onClick={go}>{icon}<span>{label}</span>{n !== undefined && <em>{num(n)}</em>}<ChevronRight className="onward" aria-hidden /></button></li>;
}

/** All folders, decks and tools as a page of its own. On phones it is above everything in the collection. */
export function PlacesPage() {
  const p = usePlaces();
  const place = (icon: ReactNode) => (l: Location) => <Row key={l.id} icon={l.kind === 'deck' ? <DeckMark l={l} /> : l.id === UNSORTED.id ? <Inbox aria-hidden /> : icon} label={placeName(l)} n={p.count.get(l.id) ?? 0} go={() => show({ kind: 'place', id: l.id })} />;
  return (
    <Page className="places-page">
      <div className="page-title"><h2 className="title">{t('mine')}</h2><button className="btn" onClick={() => open({ type: 'import' })}><Download aria-hidden />{t('importIt')}</button></div>
      <nav className="nav rows" aria-label={t('folders')}>
        <ul><Row icon={<Layers aria-hidden />} label={t('collection')} n={p.total} go={() => show({ kind: 'all' })} /></ul>
        <Part id="folders" label={t('folders')} add={() => open({ type: 'location', kind: 'box' })} addLabel={t('newFolder')}>{p.folders.map(place(<Folder aria-hidden />))}</Part>
        <Part id="decks" label={t('decks')} add={() => open({ type: 'location', kind: 'deck' })} addLabel={t('newDeck')}>{p.decks.length ? p.decks.map(place(null)) : <li><button onClick={() => open({ type: 'location', kind: 'deck' })}><span className="soft">{t('noDecks')}</span></button></li>}</Part>
        {p.lent.length > 0 && <Part id="lent" label={t('lentOut')}>{p.lent.map(place(<HandHelping aria-hidden />))}</Part>}
        <Part id="lists" label={t('tools')}>
          <Row icon={<ListTodo aria-hidden />} label={t('pullList')} n={p.waiting || undefined} go={() => show({ kind: 'lists' })} />
          <Row icon={<Heart aria-hidden />} label={t('wishes')} n={p.cheap || undefined} go={() => show({ kind: 'wishes' })} />
          <Row icon={<Shuffle aria-hidden />} label={t('sortTitle')} go={sortByScan} />
          <Row icon={<Lightbulb aria-hidden />} label={t('ideas')} go={() => show({ kind: 'ideas' })} />
          <Row icon={<BarChart3 aria-hidden />} label={t('stats')} go={() => show({ kind: 'stats' })} />
          <Row icon={<Swords aria-hidden />} label={t('playTable')} go={() => show({ kind: 'table', back: useUi.getState().view })} />
        </Part>
        {p.bySet.length > 0 && <Part id="sets" label={t('setsTab')}>{p.bySet.map(([code, n]) => <Row key={code} icon={<b className="set-code">{code.toUpperCase()}</b>} label={p.names.get(code)?.name ?? ''} n={n} go={() => show({ kind: 'set', code })} />)}</Part>}
        <ul className="alone"><li><SyncItem /></li></ul>
      </nav>
    </Page>
  );
}
