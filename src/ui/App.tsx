import { FolderOpen, Layers, Search, Settings as Gear, SlidersHorizontal, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { loadCatalog, search, searchOwned, setOwned, useCatalog } from '../data/client.ts';
import type { Found, OwnedFound, Sort } from '../data/catalog.ts';
import { openCollection, useCollection } from '../data/db.ts';
import { cardsText, euro, num, t } from '../i18n.ts';
import { close, locale, open, show, usePrefs, useUi } from '../store.ts';
import { isUninstalledIos, placeName, redo, undo } from './actions.ts';
import { mergeTiles, steady } from '../domain/stock.ts';
import type { Tile } from '../domain/stock.ts';
import { ActionBar, ActionSheet, UndoButtons } from './Bar.tsx';
import { Modal, useDebounced } from './controls.tsx';
import { Detail } from './Detail.tsx';
import { EditDialog, LocationDialog, MoveDialog } from './Dialogs.tsx';
import { Filters } from './Filters.tsx';
import { CatalogGrid, OwnedGrid } from './Grid.tsx';
import { ImportDialog } from './Import.tsx';
import { Nav } from './Nav.tsx';
import { Settings } from './Settings.tsx';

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

const SORTS: [Sort, 'sAdded' | 'sName' | 'sValue' | 'sSet' | 'sQty'][] = [['added', 'sAdded'], ['name', 'sName'], ['value', 'sValue'], ['set', 'sSet'], ['qty', 'sQty']];

export function App() {
  useTheme();
  const { cards, prices, byName: grouped } = usePrefs();
  const status = useCatalog();
  const mine = useCollection();
  const { view, dialog: d, text, toast } = useUi();
  const phone = useMedia('(max-width: 700px)');
  const query = useDebounced(text, 90);
  const [found, setFound] = useState<Found | null>(null);
  const [own, setOwn] = useState<{ f: OwnedFound; tiles: Map<string, Tile>; place: string | null; asked: string } | null>(null);
  const [sort, setSort] = useState<Sort>('added');
  const input = useRef<HTMLInputElement>(null);
  const { needRefresh: [fresh], updateServiceWorker } = useRegisterSW();
  const version = status.state === 'ready' ? status.version : null;
  const lang = locale();
  const catalog = view.kind === 'catalog';
  const place = view.kind === 'place' ? view.id : null;

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { void loadCatalog(); void openCollection(); }, []);

  useEffect(() => {
    if (!version || !catalog) return;
    let live = true;
    void search(query, cards).then((f) => { if (live) setFound(f); });
    return () => { live = false; };
  }, [query, cards, version, catalog]);

  // The worker keeps a copy of the tiles, so one search language works for both lists.
  const { tiles, places } = mine;
  useEffect(() => {
    void setOwned(tiles.map((x) => ({ ...x, stacks: x.stacks.map((s) => { const l = places.get(s.loc); return { loc: s.loc, place: placeName(l), kind: l?.kind ?? 'unsorted', code: l?.code ?? '', cond: s.cond, traits: s.traits.join(), qty: s.qty }; }) })));
  }, [tiles, places, lang]);
  useEffect(() => {
    if (!version || catalog || !mine.ready) return;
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
  }, [query, cards, version, catalog, place, sort, grouped, tiles, places, mine.ready, lang]);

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
  const setText = (s: string) => useUi.setState({ text: s });
  const count = catalog ? (shown ? (shown.ids.length === 1 ? t('hit') : t('hits', { n: num(shown.ids.length) })) : '')
    : own ? [cardsText(own.f.cards), prices && own.f.value > 0 && t('worth', { v: euro(own.f.value) })].filter(Boolean).join(', ') : '';
  const collectionEmpty = mine.ready && !tiles.length;

  return (
    <div className="app">
      <header className="top">
        <h1 className="brand">Manahoard</h1>
        <label className="find">
          <Search aria-hidden />
          <input ref={input} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} aria-label={t('search')} placeholder={t(phone ? 'search' : 'placeholder')} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') input.current?.blur(); }} />
          {text && <button className="clear" onClick={() => { setText(''); input.current?.focus(); }} aria-label={t('clear')}><X /></button>}
        </label>
        {phone ? <UndoButtons /> : <>
          <button className="btn" onClick={() => open({ type: 'import' })}>{t('importIt')}</button>
          <button className="btn icon" onClick={() => open({ type: 'settings' })} aria-label={t('settings')}><Gear /></button></>}
      </header>
      <div className="cols">
        {!phone && <Nav />}
        <main>
          <div className="bar">
            {!phone && <h2 className="title">{title}</h2>}
            <Filters text={text} onChange={setText} ready={!!version} own={!catalog} />
            <span className="gap" />
            {!catalog && !collectionEmpty && <button className="btn pill stacker" aria-pressed={grouped} onClick={() => { usePrefs.setState({ byName: !grouped }); useUi.setState({ tile: null, pile: null }); }}><Layers aria-hidden />{t('byName')}</button>}
            {!catalog && !collectionEmpty && <select className="pill" aria-label={t('sort')} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>{SORTS.map(([v, k]) => <option key={v} value={v}>{t(k)}</option>)}</select>}
          </div>
          {count && !(collectionEmpty && !catalog) && <p className="count" role="status">{phone && !catalog && <b>{title}: </b>}{count}</p>}
          {mine.failed && <p className="hint bad">{t('dbFailed')}</p>}
          {!!unknown?.length && <p className="hint warn">{t('unknown', { q: unknown.join(', ') })}</p>}
          {catalog && shown?.fuzzy && <p className="hint">{t('fuzzy')}</p>}
          {!version ? <Waiting />
            : catalog ? shown && (shown.ids.length ? <CatalogGrid key={`${query}|${cards}`} found={shown} prefer={cards} owned={byName} onOpen={(o, p) => open({ type: 'card', o, p })} /> : <Nothing />)
              : collectionEmpty ? <Empty />
                : own && (own.f.tiles.length ? <OwnedGrid key={own.asked} found={own.f} tiles={own.tiles} place={own.place} /> : query ? <Nothing /> : <div className="empty"><p>{t('emptyPlace')}</p></div>)}
        </main>
      </div>
      {!catalog && !collectionEmpty && (phone ? <ActionSheet /> : <ActionBar />)}
      {phone && <nav className="tabbar" aria-label="Manahoard">
        <button aria-current={view.kind !== 'catalog' ? 'page' : undefined} onClick={() => show({ kind: 'all' })}><Layers />{t('cardsTab')}</button>
        <button onClick={() => open({ type: 'places' })}><FolderOpen />{t('placesTab')}</button>
        <button aria-current={catalog ? 'page' : undefined} onClick={() => show({ kind: 'catalog' })}><Search />{t('catalogTab')}</button>
        <button onClick={() => open({ type: 'settings' })}><SlidersHorizontal />{t('moreTab')}</button>
      </nav>}
      {toast ? <div className="toast" role="status" key={toast.id}><span>{toast.text}</span>{toast.undo && <button onClick={() => void undo()}>{t('undo')}</button>}</div>
        : fresh && <div className="toast" role="status"><span>{t('update')}</span><button onClick={() => void updateServiceWorker(true)}>{t('reload')}</button></div>}
      {d?.type === 'card' && <Detail key={d.o} o={d.o} p={d.p} prefer={cards} onOpen={(o, p) => open({ type: 'card', o, p })} onClose={close} />}
      {d?.type === 'settings' && <Settings />}
      {d?.type === 'import' && <ImportDialog file={d.file} />}
      {d?.type === 'places' && <Modal title={t('folders')} onClose={close}><Nav sheet /><div className="foot"><button className="btn" onClick={() => open({ type: 'import' })}>{t('importIt')}</button></div></Modal>}
      {d?.type === 'location' && <LocationDialog id={d.id} kind={d.kind} />}
      {d?.type === 'move' && <MoveDialog to={d.to} />}
      {d?.type === 'edit' && <EditDialog />}
    </div>
  );
}

const Nothing = () => <div className="empty"><p><b>{t('none')}</b></p><p>{t('noneHint')}</p></div>;
const Empty = () => (
  <div className="empty">
    <p><b>{t('emptyTitle')}</b></p><p>{t('emptyText')}</p>
    {isUninstalledIos() && <p className="hint warn flat">{t('iosHint')}</p>}
    <div className="wrap"><button className="btn primary" onClick={() => open({ type: 'import' })}>{t('importIt')}</button><button className="btn" onClick={() => show({ kind: 'catalog' })}>{t('toCatalog')}</button></div>
  </div>
);

function Waiting() {
  const s = useCatalog();
  const mb = (n: number) => num(Math.round(n / 1e6));
  if (s.state === 'failed') return <div className="empty"><p><b>{t(s.reason)}</b></p><button className="btn primary" onClick={() => void loadCatalog()}>{t('retry')}</button></div>;
  if (s.state === 'loading') return <div className="empty"><p><b>{t('loading', { n: mb(s.done), m: mb(s.total) })}</b></p><progress max={s.total} value={s.done} aria-label={t('catalogue')} /><p>{t('loadingHint')}</p></div>;
  return <div className="empty"><p>{t('opening')}</p></div>;
}
