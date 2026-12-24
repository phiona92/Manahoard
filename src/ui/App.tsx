import { FilterX, FolderOpen, Layers, Plus, ScanLine, Search, Settings as Gear, SlidersHorizontal, Undo2, X } from 'lucide-react';
import { Suspense, lazy, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { loadCatalog, search, searchOwned, setOwned, useCatalog } from '../data/client.ts';
import type { Found, OwnedFound, Sort } from '../data/catalog.ts';
import { openCollection, useCollection } from '../data/db.ts';
import { startSync } from '../data/sync.ts';
import { cardsText, euro, num, t } from '../i18n.ts';
import { close, locale, open, show, usePrefs, useUi } from '../store.ts';
import { isUninstalledIos, placeName, redo, undo } from './actions.ts';
import { mergeTiles, steady } from '../domain/stock.ts';
import type { Tile } from '../domain/stock.ts';
import { ActionBar, ActionSheet } from './Bar.tsx';
import { Modal, useDebounced } from './controls.tsx';
import { Detail } from './Detail.tsx';
import { DeckImport, DeckMenu, DeckOrder, SlotDialog } from './DeckDialogs.tsx';
import { DeckHead, DeckView } from './DeckView.tsx';
import { EditDialog, LocationDialog, MoveDialog } from './Dialogs.tsx';
import { HandoffDialog } from './Handoff.tsx';
import { ListsPage } from './Lists.tsx';
import { active, toQuery } from '../domain/filters.ts';
import { AddDialog } from './Add.tsx';
import { FilterPane, resetFilters } from './FilterPane.tsx';
import { CatalogGrid, OwnedGrid } from './Grid.tsx';
import { ImportDialog } from './Import.tsx';
import { Nav } from './Nav.tsx';
import { Settings } from './Settings.tsx';
import { SyncDialog } from './Sync.tsx';

function useTheme() {
  const theme = usePrefs((s) => s.theme);
  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)');
    const set = () => {
      const oled = theme === 'oled';
      const dark = oled || theme === 'dark' || (theme === 'system' && m.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.documentElement.toggleAttribute('data-oled', oled);
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--surface').trim());
    };
    set();
    m.addEventListener('change', set);
    return () => m.removeEventListener('change', set);
  }, [theme]);
}
function useMedia(q: string) {
  const [on, set] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q); const f = () => set(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [q]);
  return on;
}

// Loaded when first opened: most visits never scan.
const Scan = lazy(() => import('./Scan.tsx'));

const SORTS: [Sort, 'sAdded' | 'sName' | 'sValue' | 'sSet' | 'sQty'][] = [['added', 'sAdded'], ['name', 'sName'], ['value', 'sValue'], ['set', 'sSet'], ['qty', 'sQty']];

export function App() {
  useTheme();
  const { cards, prices, byName: grouped } = usePrefs();
  const status = useCatalog();
  const mine = useCollection();
  const { view, dialog: d, text, toast, filters, pane } = useUi();
  const phone = useMedia('(max-width: 700px)');
  const [found, setFound] = useState<Found | null>(null);
  const [own, setOwn] = useState<{ f: OwnedFound; tiles: Map<string, Tile>; place: string | null; asked: string } | null>(null);
  const [sort, setSort] = useState<Sort>('added');
  const input = useRef<HTMLInputElement>(null);
  const { needRefresh: [fresh], updateServiceWorker } = useRegisterSW();
  const version = status.state === 'ready' ? status.version : null;
  const lang = locale();
  const catalog = view.kind === 'catalog';
  const scanning = view.kind === 'scan';
  const query = useDebounced(`${text} ${toQuery(filters, !catalog)}`.trim(), 90);
  const set = active(filters, !catalog);
  const place = view.kind === 'place' ? view.id : null;

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { void loadCatalog(); void openCollection().then(startSync).catch(() => undefined); }, []);

  useEffect(() => {
    if (!version || !catalog) return;
    let live = true;
    void search(query, cards).then((f) => { if (live) setFound(f); });
    return () => { live = false; };
  }, [query, cards, version, catalog]);

  // The worker keeps a copy of the tiles, so one search language works for both lists.
  const { tiles, places, decks: { planned } } = mine;
  useEffect(() => {
    void setOwned(tiles.map((x) => ({ ...x, stacks: x.stacks.map((s) => { const l = places.get(s.loc); return { loc: s.loc, place: placeName(l), kind: l?.kind ?? 'unsorted', code: l?.code ?? '', cond: s.cond, traits: s.traits.join(), qty: s.qty, planned: (planned.get(s.key) ?? []).reduce((n, x) => n + x.qty, 0) }; }) })));
  }, [tiles, places, planned, lang]);
  useEffect(() => {
    if (!version || catalog || scanning || !mine.ready) return;
    let live = true;
    const asked = JSON.stringify([query, place, sort, cards, grouped]);
    void searchOwned(query, place, sort, cards, grouped).then((f) => {
      if (!live) return;
      // While a tile is chosen, a changed number must not move it away under the finger.
      const all = new Map(tiles.map((x) => [x.id, x]));
      if (f.groups) for (const [id, g] of Object.entries(f.groups)) { const m = mergeTiles(id, g.tiles.flatMap((x) => all.get(x) ?? []), places); if (m) all.set(id, m); }
      useUi.setState({ groups: Object.fromEntries(Object.entries(f.groups ?? {}).map(([id, g]) => [id, g.tiles])) });
      setOwn((old) => ({ f: old?.asked === asked && useUi.getState().tile ? { ...f, tiles: steady(old.f.tiles, f.tiles) } : f, tiles: all, place, asked }));
    });
    return () => { live = false; };
  }, [query, cards, version, catalog, scanning, place, sort, grouped, tiles, places, planned, mine.ready, lang]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName);
      if (typing || document.querySelector('dialog[open]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); void (e.shiftKey ? redo() : undo()); } else if (e.key === '/' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); input.current?.focus(); } else if (e.key === 'Escape') useUi.setState({ tile: null });
    };
    const drop = (e: DragEvent) => { const f = e.dataTransfer?.files[0]; e.preventDefault(); if (f) open({ type: 'import', file: f }); };
    const over = (e: DragEvent) => e.preventDefault();
    addEventListener('keydown', key); addEventListener('drop', drop); addEventListener('dragover', over);
    return () => { removeEventListener('keydown', key); removeEventListener('drop', drop); removeEventListener('dragover', over); };
  }, []);

  const byName = useMemo(() => { const m = new Map<string, number>(); for (const x of tiles) if (x.name) m.set(x.name, (m.get(x.name) ?? 0) + x.qty); return m; }, [tiles]);
  const shown = useDeferredValue(found);
  const title = catalog ? t('catalog') : place ? placeName(places.get(place)) : t('collection');
  const unknown = catalog ? shown?.unknown : own?.f.unknown;
  const count = catalog ? (shown ? (shown.ids.length === 1 ? t('hit') : t('hits', { n: num(shown.ids.length) })) : '')
    : own ? [cardsText(own.f.cards), prices && own.f.value > 0 && t('worth', { v: euro(own.f.value) })].filter(Boolean).join(', ') : '';
  const place_ = place ? places.get(place) : undefined;
  const deck = place_?.kind === 'deck' ? place_ : undefined;
  const deckTab = useUi((s) => s.deckTab);
  const setText = (s: string) => {
    // Searching means cards, so a list gives way to them.
    if (s && view.kind === 'lists') show({ kind: 'all' });
    useUi.setState(s && deck && deckTab === 'list' ? { text: s, deckTab: 'cards' } : { text: s });
  };
  const listing = view.kind === 'lists' || (!!deck && deckTab === 'list');
  const collectionEmpty = mine.ready && !tiles.length && !deck && view.kind !== 'lists';

  const filterButtons = <>
    <button className="btn icon filterer" aria-pressed={set > 0 || pane} aria-expanded={phone ? undefined : pane} onClick={() => (phone ? open({ type: 'filters' }) : useUi.setState({ pane: !pane }))} aria-label={set ? t('filtersOn', { n: set }) : t('filters')} title={t('filters')}><SlidersHorizontal />{set > 0 && <span className="dot">{set}</span>}</button>
    {(set > 0 || (text && !phone)) && <button className="btn icon" onClick={() => { resetFilters(); setText(''); }} aria-label={t('reset')} title={t('reset')}><FilterX /></button>}
  </>;

  if (scanning) return <><Suspense fallback={<div className="app scan" />}><Scan /></Suspense>{d?.type === 'card' && <Detail key={d.o} o={d.o} p={d.p} prefer={cards} onOpen={(o, p) => open({ type: 'card', o, p })} onClose={close} />}</>;

  return (
    <div className="app">
      <header className="top">
        <h1 className="brand">Manahoard</h1>
        <label className="find">
          <Search aria-hidden />
          <input ref={input} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} aria-label={t('search')} placeholder={t('placeholder')} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') input.current?.blur(); }} />
          {text && <button className="clear" onClick={() => { setText(''); input.current?.focus(); }} aria-label={t('clear')}><X /></button>}
        </label>
        {filterButtons}
        {phone ? <button className="btn icon primary" onClick={() => open({ type: 'add' })} aria-label={t('addCard')}><Plus /></button> : <>
          <button className="btn primary" onClick={() => show({ kind: 'scan' })}><ScanLine />{t('scanCards')}</button>
          <button className="btn" onClick={() => open({ type: 'add' })}><Plus />{t('addCard')}</button>
          <button className="btn" onClick={() => open({ type: 'import' })}>{t('importIt')}</button>
          <button className="btn icon" onClick={() => open({ type: 'settings' })} aria-label={t('settings')}><Gear /></button></>}
      </header>
      <div className="cols">
        {!phone && <Nav />}
        <main>
          {pane && !phone && <section className="pane-box" aria-label={t('filters')}><FilterPane own={!catalog} /></section>}
          {deck && <DeckHead l={deck} st={mine.decks.decks.get(deck.id)} />}
          {!listing && <div className="bar">
            <div className="heading">{!deck && <h2 className="title">{title}</h2>}{count && !(collectionEmpty && !catalog) && <p className="count" role="status">{count}</p>}</div>
            <span className="gap" />
            {!catalog && !collectionEmpty && <>
              {phone && <button className="btn icon" disabled={!mine.undo} onClick={() => void undo()} aria-label={t('undo')}><Undo2 /></button>}
              <button className={phone ? 'btn icon' : 'btn pill'} aria-pressed={grouped} onClick={() => { usePrefs.setState({ byName: !grouped }); useUi.setState({ tile: null, pile: null }); }} aria-label={t('byName')} title={t('byName')}><Layers aria-hidden />{!phone && t('byName')}</button>
              <select className="pill" aria-label={t('sort')} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>{SORTS.map(([v, k]) => <option key={v} value={v}>{t(k)}</option>)}</select></>}
          </div>}
          {mine.failed && <p className="hint bad">{t('dbFailed')}</p>}
          {!listing && !!unknown?.length && <p className="hint warn">{t('unknown', { q: unknown.join(', ') })}</p>}
          {catalog && shown?.fuzzy && <p className="hint">{t('fuzzy')}</p>}
          {!version ? <Waiting />
            : view.kind === 'lists' ? <ListsPage /> : deck && listing ? <DeckView key={deck.id} l={deck} />
            : catalog ? shown && (shown.ids.length ? <CatalogGrid key={`${query}|${cards}`} found={shown} prefer={cards} owned={byName} onOpen={(o, p) => open({ type: 'card', o, p })} /> : <Nothing />)
              : collectionEmpty ? <Empty />
                : own && (own.f.tiles.length ? <OwnedGrid key={own.asked} found={own.f} tiles={own.tiles} place={own.place} /> : query ? <Nothing find={text} /> : <div className="empty"><p>{t('emptyPlace')}</p></div>)}
        </main>
      </div>
      {!catalog && !collectionEmpty && !listing && (phone ? <ActionSheet /> : <ActionBar />)}
      {phone && <nav className="tabbar" aria-label="Manahoard">
        <button aria-current={view.kind !== 'catalog' ? 'page' : undefined} onClick={() => show({ kind: 'all' })}><Layers />{t('cardsTab')}</button>
        <button onClick={() => open({ type: 'places' })}><FolderOpen />{t('placesTab')}</button>
        <button className="scan-tab" onClick={() => show({ kind: 'scan' })}><ScanLine />{t('scanTab')}</button>
        <button aria-current={catalog ? 'page' : undefined} onClick={() => show({ kind: 'catalog' })}><Search />{t('catalogTab')}</button>
        <button onClick={() => open({ type: 'settings' })}><Gear />{t('moreTab')}</button>
      </nav>}
      {toast ? <div className="toast" role="status" key={toast.id}><span>{toast.text}</span>{toast.undo && <button onClick={() => void (toast.undo === 'redo' ? redo() : undo())}>{t(toast.undo)}</button>}</div>
        : fresh && <div className="toast" role="status"><span>{t('update')}</span><button onClick={() => void updateServiceWorker(true)}>{t('reload')}</button></div>}
      {d?.type === 'card' && <Detail key={d.o} o={d.o} p={d.p} prefer={cards} adding={d.adding} onOpen={(o, p) => open({ type: 'card', o, p, adding: d.adding })} onClose={close} />}
      {d?.type === 'add' && <AddDialog text={d.text} deck={d.deck} />}
      {d?.type === 'filters' && <Modal title={t('filters')} onClose={close}><FilterPane own={!catalog} /><div className="foot sticky"><button className="btn" disabled={!set} onClick={resetFilters}>{t('reset')}</button><button className="btn primary" onClick={close}>{t('showN', { n: num(catalog ? shown?.ids.length ?? 0 : own?.f.cards ?? 0) })}</button></div></Modal>}
      {d?.type === 'settings' && <Settings />}
      {d?.type === 'sync' && <SyncDialog />}
      {d?.type === 'import' && <ImportDialog file={d.file} />}
      {d?.type === 'places' && <Modal title={t('folders')} onClose={close}><Nav sheet /><div className="foot"><button className="btn" onClick={() => open({ type: 'import' })}>{t('importIt')}</button></div></Modal>}
      {d?.type === 'location' && <LocationDialog id={d.id} kind={d.kind} />}
      {d?.type === 'move' && <MoveDialog to={d.to} />}
      {d?.type === 'edit' && <EditDialog />}
      {d?.type === 'slot' && <SlotDialog id={d.id} />}
      {d?.type === 'deckMenu' && <DeckMenu id={d.id} />}
      {d?.type === 'deckImport' && <DeckImport id={d.id} />}
      {d?.type === 'deckOrder' && <DeckOrder />}
      {d?.type === 'handoff' && <HandoffDialog id={d.id} />}
    </div>
  );
}

const Nothing = ({ find }: { find?: string }) => <div className="empty"><p><b>{t('none')}</b></p><p>{t('noneHint')}</p>{find?.trim() && <button className="btn" onClick={() => open({ type: 'add', text: find })}>{t('findToAdd', { q: find.trim() })}</button>}</div>;
const Empty = () => (
  <div className="empty">
    <p><b>{t('emptyTitle')}</b></p><p>{t('emptyText')}</p>
    {isUninstalledIos() && <p className="hint warn flat">{t('iosHint')}</p>}
    <div className="wrap"><button className="btn primary" onClick={() => open({ type: 'import' })}>{t('importIt')}</button><button className="btn" onClick={() => open({ type: 'add' })}>{t('addCard')}</button></div>
  </div>
);

function Waiting() {
  const s = useCatalog();
  const mb = (n: number) => num(Math.round(n / 1e6));
  if (s.state === 'failed') return <div className="empty"><p><b>{t(s.reason)}</b></p><button className="btn primary" onClick={() => void loadCatalog()}>{t('retry')}</button></div>;
  if (s.state === 'loading') return <div className="empty"><p><b>{t('loading', { n: mb(s.done), m: mb(s.total) })}</b></p><progress max={s.total} value={s.done} aria-label={t('catalogue')} /><p>{t('loadingHint')}</p></div>;
  return <div className="empty"><p>{t('opening')}</p></div>;
}
