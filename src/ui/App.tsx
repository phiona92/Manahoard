import { ArrowUpDown, Coins, Ellipsis, FilterX, FolderOpen, Import, Layers, ListChecks, Plus, ScanLine, Search, Settings as Gear, SlidersHorizontal, X, Printer } from 'lucide-react';
import { Suspense, lazy, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { loadCatalog, search, searchOwned, setOwned, useCatalog } from '../data/client.ts';
import type { Found, OwnedFound } from '../data/catalog.ts';
import { openCollection, useCollection } from '../data/db.ts';
import { canPair, startLink } from '../data/link.ts';
import { startSync } from '../data/sync.ts';
import { linkIn } from '../domain/link.ts';
import { cardsText, euro, num, t } from '../i18n.ts';
import { ICONS, manifestName } from '../icons.ts';
import { PHONE, close, layer, locale, open, peek, show, toast as toastNow, unpeek, up, usePrefs, useUi } from '../store.ts';
import type { View } from '../store.ts';
import { leave, viewKey } from '../domain/path.ts';
import { recordValue } from '../data/history.ts';
import { wantsIn } from '../domain/trade.ts';
import { SavesDialog } from './Saves.tsx';
import { TagDialog } from './Words.tsx';
import { printPlace } from './print.ts';
import { TradeDialog } from './Trade.tsx';
import { useWishes } from './useWishes.ts';
import { WishesPage } from './Wishes.tsx';
import { placeName, redo, undo } from './actions.ts';
import { UNSORTED, copiesOf, mergeTiles, steady } from '../domain/stock.ts';
import type { Tile } from '../domain/stock.ts';
import { ActionBar, ActionSheet, BulkBar } from './Bar.tsx';
import { Modal, Note, Toast, useDebounced, useMedia } from './controls.tsx';
import { Detail } from './Detail.tsx';
import { DeckImport, DeckMenu, DeckOrder, SlotDialog } from './DeckDialogs.tsx';
import { ComboDialog } from './Combo.tsx';
import { CombosDialog } from './Combos.tsx';
import { DeckCheck } from './DeckCheck.tsx';
import { useDeckShown } from './deckSearch.ts';
import { DeckHead, DeckView } from './DeckView.tsx';
import { EditDialog, EditMany, LocationDialog, MoveDialog, RemoveMany } from './Dialogs.tsx';
import { HandoffDialog } from './Handoff.tsx';
import { ListsPage } from './Lists.tsx';
import { active, toQuery } from '../domain/filters.ts';
import type { CatalogSort, Order, Sort } from '../domain/order.ts';
import { OrderPick } from './OrderPick.tsx';
import { AddDialog } from './Add.tsx';
import { ActiveFilters, FilterPane, resetFilters } from './FilterPane.tsx';
import { CatalogGrid, OwnedGrid } from './Grid.tsx';
import { ImportDialog } from './Import.tsx';
import { DoctorDialog } from './Doctor.tsx';
import { HandDialog } from './Hand.tsx';
import { IdeasPage } from './Ideas.tsx';
import { StatsPage } from './Stats.tsx';
import { TableView } from './Table.tsx';
import { Nav } from './Nav.tsx';
import { BackButton, Pages, goUp } from './Pages.tsx';
import { PlacesPage } from './Places.tsx';
import { CatalogMenu, ViewMenu } from './ViewMenu.tsx';
import { PickBar, TakeOutDialog } from './Picks.tsx';
import { UpgradeDialog } from './Upgrade.tsx';
import { ConflictDialog, ConflictNotice } from './Conflicts.tsx';
import { SafetyNotice } from './Notice.tsx';
import { Settings } from './Settings.tsx';
import { Start } from './Start.tsx';
import { HistoryDialog } from './History.tsx';
import { SortUnsorted } from './Sorting.tsx';
import { SetsPage } from './Sets.tsx';
import { useSets, useSizes } from './useSets.ts';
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
/** For the browser tab at once. An installed app follows once the browser has read the other manifest. */
function useIcon() {
  const icon = usePrefs((s) => s.icon);
  useEffect(() => {
    if (!ICONS.includes(icon)) return;
    for (const l of document.querySelectorAll<HTMLLinkElement>('link[data-icon]')) {
      const next = l.rel === 'manifest' ? `./${manifestName(icon)}` : l.dataset.icon!.replace('*', icon);
      if (l.getAttribute('href') !== next) l.setAttribute('href', next);
    }
  }, [icon]);
}

/** What the page underneath shows while another one slides over it. */
const below = (v: View) => (v.kind === 'places' ? <PlacesPage /> : v.kind === 'catalog' ? <SetsPage find="" /> : v.kind === 'lists' ? <ListsPage /> : v.kind === 'ideas' ? <IdeasPage /> : v.kind === 'stats' ? <StatsPage /> : v.kind === 'wishes' ? <WishesPage /> : null);

// Loaded when first opened: most visits never scan.
const Scan = lazy(() => import('./Scan.tsx').catch((e: unknown) => {
  // Another tab has taken the update, so this one's files are gone. Offline there is nothing to gain from it.
  if (!replaced) throw e;
  location.reload();
  return new Promise<never>(() => undefined);
}));
/** Another tab has started a newer version. */
let replaced = false;

/**
 * Only the tab where someone asked for it loads anew. The others may hold a pasted list or a half-filled dialog, so
 * they keep the note until it suits.
 */
async function update(start: () => Promise<void>) {
  const waiting = (await navigator.serviceWorker?.getRegistration())?.waiting;
  if (!waiting) return location.reload();
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  await start();
}

const CAT_SORTS: CatalogSort[] = ['popular', 'name', 'price', 'mv', 'rarity', 'new', 'number'];
type SortKey = 'sAdded' | 'sName' | 'sValue' | 'sSet' | 'sNumber' | 'sQty';
const SORTS: [Sort, SortKey][] = [['added', 'sAdded'], ['name', 'sName'], ['value', 'sValue'], ['set', 'sSet'], ['qty', 'sQty']];
/** Within one set, its number takes the place of the set. */
const SET_SORTS = SORTS.map((x): [Sort, SortKey] => (x[0] === 'set' ? ['number', 'sNumber'] : x));

/** The user's own cards as one view shows them. */
interface Own { f: OwnedFound; tiles: Map<string, Tile>; place: string | null; asked: string; here: string }

export function App() {
  useTheme();
  useIcon();
  const { cards, prices, byName: grouped, icon } = usePrefs();
  const status = useCatalog();
  const mine = useCollection();
  const { view: at, stack, dialog: d, over, text, toast, filters, pane, marks, picks } = useUi();
  const phone = useMedia(PHONE), roomy = useMedia('(min-width: 1100px)');
  const view: View = at.kind === 'places' && !phone ? { kind: 'all' } : at, here = viewKey(view);
  const [found, setFound] = useState<Found | null>(null);
  const [own, setOwn] = useState<Own | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [later, setLater] = useState(false), [behind, setBehind] = useState(false);
  const { needRefresh: [fresh], updateServiceWorker } = useRegisterSW({ onNeedReload: () => { replaced = true; setBehind(true); setLater(false); } });
  const version = status.state === 'ready' ? status.version : null;
  const lang = locale();
  const catalog = view.kind === 'catalog', ownSet = view.kind === 'set' ? view.code : null, inSet = view.kind === 'catalog' ? view.set ?? null : null;
  const { bySet } = usePrefs();
  /** The catalogue shows its sets, not cards. */
  const shelf = catalog && bySet && !inSet;
  const setNames = useSets();
  const { order } = usePrefs();
  const sort = ownSet ? order.own.set : order.own.all, setSort = (v: Order<Sort>) => usePrefs.setState({ order: { ...order, own: { ...order.own, [ownSet ? 'set' : 'all']: v } } }), sorts = ownSet ? SET_SORTS : SORTS;
  const catSorts = CAT_SORTS.map((x): [CatalogSort, string] => [x, t(`cs_${x}`)]), setOne = (one: boolean) => usePrefs.setState({ each: { ...each, [inSet ? 'set' : 'all']: !one } });
  const catSort = inSet ? order.catalog.set : order.catalog.all, catWay = `${catSort.by} ${catSort.desc}`, setCatSort = (v: Order<CatalogSort>) => usePrefs.setState({ order: { ...order, catalog: { ...order.catalog, [inSet ? 'set' : 'all']: v } } });
  const place = view.kind === 'place' ? view.id : null, place_ = place ? mine.places.get(place) : undefined, deck = place_?.kind === 'deck' ? place_ : undefined;
  const cardsShown = view.kind === 'all' || (!!place && !deck) || view.kind === 'set';
  const [tokens, setTokens] = useState(false);
  useEffect(() => setTokens(false), [ownSet, inSet]);
  const { each } = usePrefs(), alone = inSet ? each.set : each.all;
  const now = `${text} ${toQuery(filters, !catalog)}`.trim(), late = useDebounced(now, 90);
  // Waiting only helps while someone types; an emptied field counts at once.
  const typed = text ? late : now;
  const query = [typed, ownSet && `set:${tokens ? 't' : ''}${ownSet}`].filter(Boolean).join(' ');
  const set = active(filters, !catalog);

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  // A friend's or an own device's code opened as a link. It leaves the address, so reloading does not bring it back.
  useEffect(() => { const hear = () => { const code = wantsIn(location.hash), pair = canPair() ? linkIn(location.hash) : null; if (!code && !pair) return; history.replaceState(history.state, '', location.pathname + location.search); open(pair ? { type: 'sync', code: pair } : { type: 'trade', code: code! }); }; hear(); addEventListener('hashchange', hear); return () => removeEventListener('hashchange', hear); }, []);
  const priced = status.state === 'ready' ? status.prices : null, cheap = useWishes().filter((x) => x.cheap);
  useEffect(() => { if (priced && mine.ready) recordValue(); }, [priced, mine.ready, mine.tiles]);
  // Said once per day of prices; the number stays in the navigation.
  useEffect(() => { if (!priced || !cheap.length || localStorage.getItem('manahoard.told') === priced) return; localStorage.setItem('manahoard.told', priced); toastNow(t(cheap.length === 1 ? 'cheap1' : 'cheapN', { n: num(cheap.length) })); }, [priced, cheap.length]);
  // An installed app is rarely started anew, so it also looks when somebody comes back to it after some hours.
  useEffect(() => { let last = Date.now(); const back = () => { if (document.visibilityState !== 'visible' || Date.now() - last < 6 * 36e5) return; last = Date.now(); void loadCatalog(); }; document.addEventListener('visibilitychange', back); return () => document.removeEventListener('visibilitychange', back); }, []);
  useEffect(() => { void loadCatalog(); void openCollection().then(startSync).then(startLink).catch(() => undefined); }, []);

  useEffect(() => {
    if (!version || !catalog || shelf) return;
    let live = true;
void search(query, cards, { ...(inSet ? { set: inSet, tokens } : {}), each: alone, order: catSort }).then((f) => { if (live) setFound(f); });
    return () => { live = false; };
  }, [query, cards, version, catalog, shelf, inSet, tokens, alone, catWay]);

  // The worker keeps a copy of the tiles, so one search language works for both lists.
  const { tiles, places, slots, decks: { planned } } = mine;
  useEffect(() => {
    void setOwned(tiles.map((x) => ({ ...x, stacks: x.stacks.map((s) => { const l = places.get(s.loc); return { key: s.key, loc: s.loc, place: placeName(l), kind: l?.kind ?? 'unsorted', code: l?.code ?? '', cond: s.cond, traits: s.traits.join(), qty: s.qty, planned: (planned.get(s.key) ?? []).reduce((n, x) => n + x.qty, 0) }; }) })));
  }, [tiles, places, planned, lang]);
  // Searching and filtering mean the cards, so the analysis gives way to them.
  useEffect(() => { if (now) useUi.setState((s) => (s.view.kind === 'place' && s.deckTab !== 'list' ? { deckTab: 'list' } : {})); }, [now]);
  const inDeck = useDeckShown(deck?.id ?? null, query, !!version && mine.ready);
  // Answers stay good until cards or prices change. Going back shows them at once, however busy the worker is with a deck.
  const answers = useMemo(() => new Map<string, Own>(), [version, tiles, places, planned, lang]);
  const asked = JSON.stringify([here, query, place, sort, cards, grouped]);
  const groupsOf = (f: OwnedFound) => Object.fromEntries(Object.entries(f.groups ?? {}).map(([id, g]) => [id, g.tiles]));
  const pilesOf = (f: OwnedFound) => f.piles && new Set(f.piles);
  useEffect(() => {
    if (!version || !cardsShown || !mine.ready) return;
    const hit = answers.get(asked);
    if (hit) { useUi.setState({ groups: groupsOf(hit.f), piles: pilesOf(hit.f) }); setOwn(hit); return; }
    let live = true;
    void searchOwned(query, place, sort, cards, grouped).then((f) => {
      if (!live) return;
      // While a tile is chosen, a changed number must not move it away under the finger.
      const all = new Map(tiles.map((x) => [x.id, x]));
      if (f.groups) for (const [id, g] of Object.entries(f.groups)) { const m = mergeTiles(id, g.tiles.flatMap((x) => all.get(x) ?? []), places); if (m) all.set(id, m); }
      useUi.setState({ groups: groupsOf(f), piles: pilesOf(f) });
      const next = (old: Own | null): Own => ({ f: old?.asked === asked && useUi.getState().tile ? { ...f, tiles: steady(old.f.tiles, f.tiles) } : f, tiles: all, place, asked, here });
      if (answers.size > 11) answers.delete(answers.keys().next().value!);
      answers.set(asked, next(null));
      setOwn(next);
    });
    return () => { live = false; };
  }, [asked, answers, version, cardsShown, mine.ready]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName);
      if (typing || document.querySelector('dialog[open]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); void (e.shiftKey ? redo() : undo()); } else if (e.key === '/' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); input.current?.focus(); } else if (e.key === 'Escape') useUi.setState({ tile: null, marks: null, picks: null });
    };
    const drop = (e: DragEvent) => { const f = e.dataTransfer?.files[0]; e.preventDefault(); if (f) open({ type: 'import', file: f }); };
    const over = (e: DragEvent) => e.preventDefault();
    addEventListener('keydown', key); addEventListener('drop', drop); addEventListener('dragover', over);
    return () => { removeEventListener('keydown', key); removeEventListener('drop', drop); removeEventListener('dragover', over); };
  }, []);

  const byName = useMemo(() => { const m = new Map<string, number>(); for (const x of tiles) if (x.name) m.set(x.name, (m.get(x.name) ?? 0) + x.qty); return m; }, [tiles]);
  // Among all cards any printing counts, within a set only its own.
  const inThis = useMemo(() => { const m = new Map<string, number>(); for (const x of tiles) if (x.set === inSet || x.set === `t${inSet}`) m.set(`${x.set}/${x.cn}`, (m.get(`${x.set}/${x.cn}`) ?? 0) + x.qty); return m; }, [tiles, inSet]);
  const ownedOf = (r: { name: string; set: string; cn: string }, cns?: string) => (inSet ? copiesOf(cns ?? `${r.set}/${r.cn}`, inThis) : byName.get(r.name) ?? 0);
  const [only, setOnly] = useState<'all' | 'have' | 'lack'>('all');
  const wanted = useMemo((): Found | null => {
    if (!found?.cns || only === 'all') return found;
    const at = found.cns.flatMap((c, i) => (copiesOf(c, inThis) > 0 === (only === 'have') ? [i] : []));
    return { ...found, ids: at.map((i) => found.ids[i]!), prints: at.map((i) => found.prints[i]!), cns: at.map((i) => found.cns![i]!) };
  }, [found, only, inThis]);
  const shown = useDeferredValue(wanted);
  const setTitle = (c: string) => `${c.toUpperCase()} – ${setNames.get(c)?.name ?? ''}`;
  const title = inSet ?? ownSet ? setTitle((inSet ?? ownSet)!) : catalog ? t(phone ? 'catalogTab' : 'catalog') : place ? placeName(places.get(place)) : t('collection');
  // What was found for the page before must not appear under the name of this one.
  const mineHere = own?.here === here ? own : cardsShown ? answers.get(asked) ?? null : null;
  const unknown = catalog ? shown?.unknown : deck ? inDeck?.unknown : mineHere?.f.unknown;
  const count = shelf ? '' : catalog ? (shown ? (shown.ids.length === 1 ? t('hit') : t('hits', { n: num(shown.ids.length) })) : '')
    : mineHere ? [cardsText(mineHere.f.cards), prices && mineHere.f.value > 0 && t('worth', { v: euro(mineHere.f.value) })].filter(Boolean).join(', ') : '';
  const deckTab = useUi((s) => s.deckTab);
  const setText = (s: string) => {
    // Searching means cards, so other pages give way to them. A deck searches its own.
    if (s && listing && !deck) show({ kind: 'all' });
    useUi.setState({ text: s });
  };
  const sizes = useSizes(!!inSet), size = sizes.find((x) => x.code === inSet), ownTokens = !!ownSet && tiles.some((x) => x.set === `t${ownSet}`);
  // Someone may own nothing of a set but its tokens.
  useEffect(() => { if (ownSet && ownTokens && !tiles.some((x) => x.set === ownSet)) setTokens(true); }, [ownSet, ownTokens, tiles]);
  const listing = view.kind === 'places' || view.kind === 'lists' || view.kind === 'ideas' || view.kind === 'stats' || view.kind === 'wishes' || !!deck;
  const collectionEmpty = mine.ready && !tiles.length && !deck && !listing;

  /** Beside the cards if there is room, so that one sees what a filter does; above them otherwise. */
  const paned = pane && !phone && !shelf && (!listing || !!deck);

  const filterButtons = <>
    <button className="btn icon filterer" aria-pressed={set > 0 || pane} aria-expanded={phone ? undefined : pane} onClick={() => { const away = listing && !deck && view.kind !== 'places'; if (away) show({ kind: 'all' }); if (phone) open({ type: 'filters' }); else useUi.setState({ pane: away || !pane }); }} aria-label={set ? t('filtersOn', { n: set }) : t('filters')} title={t('filters')}><SlidersHorizontal />{set > 0 && <span className="dot">{set}</span>}</button>
    {(set > 0 || (text && !phone)) && <button className="btn icon" onClick={() => { resetFilters(); setText(''); }} aria-label={t('reset')} title={t('reset')}><FilterX /></button>}
  </>;

  // A folder that is gone, undone or deleted elsewhere, cannot stay open. A new one takes a moment to arrive.
  const gone = !!place && mine.ready && !place_;
  useEffect(() => { if (!gone) return; const id = setTimeout(up, 1500); return () => clearTimeout(id); }, [gone]);

  /** Adding means adding here, if a folder or deck is open. */
  const addHere = () => open({ type: 'add', ...(place ? { place } : view.kind === 'wishes' ? { wish: true } : {}) });
  const marking = !!marks && !catalog && !listing;
  const toggleMarks = () => useUi.setState({ marks: marks ? null : [], tile: null, pile: null });
  // Going back stops marking first; the page itself stays.
  useEffect(() => (marking ? layer(() => useUi.setState({ marks: null })) : undefined), [marking]);
  const picking = !!picks && !!deck && deckTab === 'list';
  useEffect(() => (picking ? layer(() => useUi.setState({ picks: null })) : undefined), [picking]);
  const viewButtons = <>
    <button className="btn icon" disabled={!marking && !mineHere?.f.tiles.length} aria-pressed={marking} onClick={toggleMarks} aria-label={t('markIt')}><ListChecks aria-hidden /></button>
    <button className="btn icon" onClick={() => open({ type: 'view' })} aria-label={t('viewOptions')}><Ellipsis aria-hidden /></button>
  </>;
  /** The tab one is on leads to its first page, and from there to the top. */
  const tab = (to: View) => {
    const above = leave(stack, phone)?.at(-1);
    if (above && viewKey(above) === viewKey(to)) return goUp();
    if (viewKey(to) !== here) return show(to);
    document.querySelector('.pages > main :is(.scroll, .page)')?.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const inFolders = !catalog && view.kind !== 'all';

  // All of them stay, so that each is as it was when one comes back to it. The last one lies in front, see styles.css.
  const cardDialogs = <>
    {d?.type === 'card' && <Detail key={d.o} o={d.o} p={d.p} prefer={cards} adding={d.adding} place={d.place} onOpen={(o, p) => (o === d.o ? open({ ...d, p }) : peek(o, p))} onClose={close} />}
    {d?.type === 'combo' && <ComboDialog {...d} back={close} />}
    {d && over.map((x, i) => ('o' in x ? <Detail key={`${i} ${x.o}`} o={x.o} p={x.p} prefer={cards} back={unpeek} onOpen={peek} onClose={close} /> : <ComboDialog key={`${i} combo`} {...x} back={unpeek} />))}
  </>;

  if (view.kind === 'table') return <TableView key={view.hash} hash={view.hash} back={view.back} />;
  if (view.kind === 'scan') return <><Suspense fallback={<div className="app scan" />}><Scan key={view.check} check={view.check} /></Suspense>{cardDialogs}</>;

  // Right above whatever is at the bottom: there it covers neither the search nor any button.
  const note = <div className="toasts">{toast ? !d && <Toast /> : mine.replaced ? <Note act={{ text: t('backupsSee'), go: () => { useCollection.setState({ replaced: false }); open({ type: 'settings' }); } }} onClose={() => useCollection.setState({ replaced: false })}>{t('replacedElse')}</Note> : (fresh || behind) && !later && <Note act={{ text: t('reload'), go: () => void update(() => updateServiceWorker()) }} onClose={() => setLater(true)}>{t('update')}</Note>}</div>;
  const bottom = picking ? <PickBar l={deck} shown={[...inDeck!.rows.map((r) => r.slot.id)]} /> : !catalog && !collectionEmpty && !listing && (marking ? <BulkBar shown={own?.f.tiles ?? []} /> : phone ? <ActionSheet /> : <ActionBar />);
  return (
    <div className="app">
      <header className="top">
        <h1 className="brand"><img src={`icons/${icon}.svg`} alt="" width="32" height="32" data-icon={icon} />Manahoard</h1>
        <label className="find">
          <Search aria-hidden />
          <input ref={input} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} aria-label={t('search')} placeholder={t(shelf ? 'searchSets' : 'placeholder')} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') input.current?.blur(); }} />
          {text && <button className="clear" onClick={() => { setText(''); input.current?.focus(); }} aria-label={t('clear')}><X /></button>}
        </label>
        {!shelf && !(phone && listing && !deck) && filterButtons}
        {phone ? <button className="btn icon primary" onClick={addHere} aria-label={t('addCard')}><Plus /></button> : <>
          <button className="btn primary" onClick={() => show({ kind: 'scan' })} aria-label={t('scanCards')} title={t('scanCards')}><ScanLine /><span className="lbl">{t('scanCards')}</span></button>
          <button className="btn" onClick={() => open({ type: 'add' })} aria-label={t('addCard')} title={t('addCard')}><Plus /><span className="lbl">{t('addCard')}</span></button>
          <button className="btn extra" onClick={() => open({ type: 'import' })} aria-label={t('importIt')} title={t('importIt')}><Import /><span className="lbl">{t('importIt')}</span></button>
          <button className="btn icon" onClick={() => open({ type: 'settings' })} aria-label={t('settings')}><Gear /></button></>}
      </header>
      <div className="cols">
        {!phone && <Nav />}
        <div className="beside"><Pages phone={phone} below={below}>
          {paned && !roomy && <section className="pane-box" aria-label={t('filters')}><FilterPane own={!catalog} /></section>}
          {deck && <DeckHead l={deck} st={mine.decks.decks.get(deck.id)} phone={phone} found={inDeck?.found ?? null} />}
          {!listing && <div className="bar">
            {(inSet || (phone && view.kind !== 'all' && !catalog)) && <BackButton />}
            <div className="heading"><h2 className="title" title={title}>{title}</h2>{count && !(collectionEmpty && !catalog) && <p className="count" role="status">{count}</p>}</div>
            <span className="gap" />
            {catalog && !inSet && <div className="switch" role="tablist" aria-label={t('catalog')}>{([false, true] as const).map((x) => <button key={String(x)} role="tab" aria-selected={bySet === x} onClick={() => { usePrefs.setState({ bySet: x }); setText(''); }}>{t(x ? 'setsTab' : 'cardsTab')}</button>)}</div>}
            {catalog && !shelf && (phone ? <button className="btn icon" onClick={() => open({ type: 'view' })} aria-label={t('viewOptions')}><ArrowUpDown aria-hidden /></button> : <>
              <button className="btn icon" aria-pressed={!alone} onClick={() => setOne(alone)} aria-label={t('oneEach')} title={t('oneEach')}><Layers aria-hidden /></button>
              <OrderPick value={catSort} options={catSorts} onChange={setCatSort} /></>)}
            {!catalog && !phone && place && !!mineHere?.f.tiles.length && <button className="btn icon" onClick={() => void printPlace(mine.places.get(place)!)} aria-label={t('printIt')} title={t('printIt')}><Printer aria-hidden /></button>}
            {!catalog && !phone && place && <button className="btn pill" onClick={addHere}><Plus aria-hidden />{t('addCards')}</button>}
            {!catalog && (!collectionEmpty || !!place) && (phone ? viewButtons : <>
              <button className="btn pill" aria-pressed={marking} onClick={toggleMarks} title={t('markIt')}><ListChecks aria-hidden />{t('markIt')}</button>
              <button className="btn pill" aria-pressed={grouped} onClick={() => { usePrefs.setState({ byName: !grouped }); useUi.setState({ tile: null, pile: null }); }} title={t('byName')}><Layers aria-hidden />{t('byName')}</button>
              <OrderPick value={sort} options={sorts.map(([v, k]) => [v, t(k)])} onChange={setSort} /></>)}
          </div>}
          {((inSet && (size?.n ?? 0) > 0) || (ownSet && ownTokens)) && !marking && <div className="set-row">
            {inSet && <div className="switch" role="radiogroup" aria-label={t('filters')}>{(['all', 'have', 'lack'] as const).map((x) => <button key={x} role="radio" aria-checked={only === x} onClick={() => setOnly(x)}>{t(x === 'all' ? 'all' : x === 'have' ? 'haveIt' : 'lackIt')}</button>)}</div>}
            {(inSet ? (size?.tokens ?? 0) > 0 : ownTokens) && <button className="btn" aria-pressed={tokens} onClick={() => setTokens(!tokens)}><Coins aria-hidden />{t('tokensTab')}</button>}
          </div>}
          {set > 0 && !shelf && (!listing || (deck && deckTab === 'list')) && !(paned && roomy) && <ActiveFilters own={!catalog} />}
          {mine.failed && <p className="hint bad">{t('dbFailed')}</p>}
          {view.kind === 'all' && !marking && !!version && <SafetyNotice />}
          {(cardsShown || view.kind === 'places') && !marking && !!version && <ConflictNotice />}
          {(!listing || (deck && deckTab === 'list')) && !!unknown?.length && <p className="hint warn">{t('unknown', { q: unknown.join(', ') })}</p>}
          {catalog && shown?.fuzzy && <p className="hint">{t('fuzzy')}</p>}
          {place === UNSORTED.id && !marking && !!version && !!mineHere?.f.tiles.length && <p className="hint row-hint"><span>{t('sortHint')}</span><button className="btn" onClick={() => open({ type: 'sort' })}>{t('sortSee')}</button></p>}
          {!version ? <Waiting />
            : view.kind === 'places' ? <PlacesPage /> : view.kind === 'lists' ? <ListsPage /> : view.kind === 'ideas' ? <IdeasPage /> : view.kind === 'stats' ? <StatsPage /> : view.kind === 'wishes' ? <WishesPage /> : deck && listing ? (deckTab === 'check' && slots.some((s) => s.deck === deck.id) ? <DeckCheck key={deck.id} l={deck} /> : <DeckView key={deck.id} l={deck} shown={inDeck!} />)
            : shelf ? <SetsPage find={text} />
            : catalog ? shown && (shown.ids.length ? <CatalogGrid key={`${query}|${inSet}|${tokens}|${alone}|${catWay}|${cards}`} at={`${query}|${tokens}|${alone}|${catWay}|${cards}`} found={shown} prefer={cards} alone={alone} owned={ownedOf} onOpen={(o, p) => open({ type: 'card', o, p })} /> : <Nothing />)
              : collectionEmpty && !place ? <Start />
                : mineHere && (mineHere.f.tiles.length ? <OwnedGrid key={mineHere.asked} at={mineHere.asked} found={mineHere.f} tiles={mineHere.tiles} place={mineHere.place} /> : typed ? <Nothing find={text} /> : <div className="empty"><p>{t('emptyPlace')}</p>{place && <button className="btn primary" onClick={addHere}><Plus />{t('addCards')}</button>}</div>)}
        </Pages>{!phone && note}{!phone && bottom}</div>
        {paned && roomy && <aside className="pane-side" aria-label={t('filters')}><header><h2>{t('filters')}</h2><button className="btn icon" onClick={() => useUi.setState({ pane: false })} aria-label={t('close')}><X /></button></header><FilterPane own={!catalog} /></aside>}
      </div>
      {phone && note}
      {phone && bottom}
      {phone && <nav className="tabbar" aria-label="Manahoard">
        <button aria-current={inFolders ? 'page' : undefined} onClick={() => tab({ kind: 'places' })}><FolderOpen />{t('placesTab')}</button>
        <button aria-current={view.kind === 'all' ? 'page' : undefined} onClick={() => tab({ kind: 'all' })}><Layers />{t('cardsTab')}</button>
        <button className="scan-tab" onClick={() => show({ kind: 'scan' })}><ScanLine />{t('scanTab')}</button>
        <button aria-current={catalog ? 'page' : undefined} onClick={() => tab({ kind: 'catalog' })}><Search />{t('catalogTab')}</button>
        <button onClick={() => open({ type: 'settings' })}><Gear />{t('moreTab')}</button>
      </nav>}
      {d?.type === 'add' && <AddDialog key={`${d.place} ${d.from} ${d.wish}`} text={d.text} place={d.place} from={d.from} wish={d.wish} />}
      {d?.type === 'filters' && <Modal title={t('filters')} onClose={close}><FilterPane own={!catalog} /><div className="foot sticky"><button className="btn" disabled={!set && !text} onClick={() => { resetFilters(); setText(''); }}>{t('reset')}</button><button className="btn primary" onClick={close}>{t('showN', { n: num(catalog ? shown?.ids.length ?? 0 : deck ? inDeck?.found?.n ?? 0 : own?.f.cards ?? 0) })}</button></div></Modal>}
      {d?.type === 'settings' && <Settings />}
      {d?.type === 'sync' && <SyncDialog code={d.code} />}
      {d?.type === 'import' && <ImportDialog file={d.file} />}
      {d?.type === 'view' && (catalog ? <CatalogMenu title={title} order={catSort} sorts={catSorts} setOrder={setCatSort} one={!alone} setOne={setOne} /> : <ViewMenu title={title} order={sort} sorts={sorts} setOrder={setSort} place={place_} />)}
      {d?.type === 'location' && <LocationDialog id={d.id} kind={d.kind} />}
      {d?.type === 'move' && <MoveDialog to={d.to} many={d.many} back={d.back} />}
      {d?.type === 'editMany' && <EditMany />}
      {d?.type === 'removeMany' && <RemoveMany />}
      {d?.type === 'sort' && <SortUnsorted />}
      {d?.type === 'history' && <HistoryDialog />}
      {d?.type === 'conflicts' && <ConflictDialog />}
      {d?.type === 'trade' && <TradeDialog key={d.code} code={d.code} />}
      {d?.type === 'doctor' && <DoctorDialog id={d.id} out={d.out} />}
      {d?.type === 'combos' && <CombosDialog id={d.id} />}
      {d?.type === 'hand' && <HandDialog id={d.id} />}
      {d?.type === 'edit' && <EditDialog back={d.back} />}
      {d?.type === 'slot' && <SlotDialog id={d.id} />}
      {d?.type === 'deckMenu' && <DeckMenu id={d.id} />}
      {d?.type === 'deckImport' && <DeckImport id={d.id} sold={d.sold} />}
      {d?.type === 'upgrade' && <UpgradeDialog id={d.id} paste={d.paste} />}
      {d?.type === 'takeOut' && <TakeOutDialog {...d} />}
      {d?.type === 'saves' && <SavesDialog id={d.id} />}
      {d?.type === 'tag' && <TagDialog id={d.id} slots={d.slots} />}
      {d?.type === 'deckOrder' && <DeckOrder />}
      {d?.type === 'handoff' && <HandoffDialog id={d.id} />}
      {cardDialogs}
    </div>
  );
}

const Nothing = ({ find }: { find?: string }) => <div className="empty"><p><b>{t('none')}</b></p><p>{t('noneHint')}</p><button className="btn" onClick={() => { resetFilters(); useUi.setState({ text: '' }); }}><FilterX aria-hidden />{t('reset')}</button>{find?.trim() && <button className="btn" onClick={() => open({ type: 'add', text: find })}>{t('findToAdd', { q: find.trim() })}</button>}</div>;

function Waiting() {
  const s = useCatalog();
  const mb = (n: number) => num(Math.round(n / 1e6));
  if (s.state === 'failed') return <div className="empty"><p><b>{t(s.reason)}</b></p><button className="btn primary" onClick={() => void loadCatalog()}>{t('retry')}</button></div>;
  if (s.state === 'loading') return <div className="empty"><p><b>{t('loading', { n: mb(s.done), m: mb(s.total) })}</b></p><progress max={s.total} value={s.done} aria-label={t('catalogue')} /><p>{t('loadingHint')}</p></div>;
  return <div className="empty"><p>{t('opening')}</p></div>;
}
