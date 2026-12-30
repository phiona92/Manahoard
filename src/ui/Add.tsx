import { Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { ownedRows, rows, search, searchOwned, useCatalog } from '../data/client.ts';
import type { OwnedRow, Row } from '../data/catalog.ts';
import { num, t } from '../i18n.ts';
import { useCollection } from '../data/db.ts';
import { orderBy } from '../domain/order.ts';
import { close, open, toast, usePrefs, useUi } from '../store.ts';
import type { AddFrom } from '../store.ts';
import { WISH } from '../domain/decks.ts';
import { bringIn, placeName } from './actions.ts';
import { saveWish, wishFor } from './useWishes.ts';
import { addToList } from './deckActions.ts';
import { CardArt } from './CardArt.tsx';
import { Modal, Seg, useDebounced } from './controls.tsx';

const SHOWN = 24;

/** Look a card up and put it into the collection, a folder or a deck; afterwards the next one can be typed right away. */
export function AddDialog({ text: start = '', place, from: first, wish }: { text?: string; place?: string; from?: AddFrom; wish?: boolean }) {
  const { places, tiles } = useCollection();
  const l = place ? places.get(place) : undefined, deck = l?.kind === 'deck';
  const [from, setFrom] = useState<AddFrom>(first ?? (l && tiles.length ? 'own' : 'new'));
  const [text, setText] = useState(start);
  const q = useDebounced(text.trim(), 90);
  useEffect(() => { useUi.setState({ addText: q }); }, [q]);
  // Opening a dialog puts the cursor on its first button; typing should go on right away.
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  const enter = useRef<() => void>(() => undefined);
  const again = () => { setText(''); field.current?.focus(); };
  return (
    <Modal wide title={l ? <>{t('addCards')}<small>{t('intoPlace', { p: placeName(l) })}</small></> : t(wish ? 'addWish' : 'addCard')} onClose={close}>
      {l && <Seg<AddFrom> label={t('addFrom')} value={from} options={[['own', t('fromOwn')], ['new', t('fromNew')], ...(deck ? [['list', t('fromList')] as [AddFrom, string]] : [])]} onChange={(v) => { setFrom(v); field.current?.focus(); }} />}
      <form className="find big" onSubmit={(e) => { e.preventDefault(); enter.current(); }}>
        <Search aria-hidden />
        <input ref={field} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} value={text} placeholder={t('placeholder')} aria-label={t('placeholder')} onChange={(e) => setText(e.target.value)} />
      </form>
      {l && from === 'own' ? <Own q={q} place={l.id} /> : <Any q={q} list={wish ? WISH : from === 'list' ? place : undefined} enter={enter} onPick={(r) => {
        // Without a printing chosen, the cheapest one counts. The next name can be typed right away.
        if (wish) return void (wishFor(r.name) ? Promise.resolve() : saveWish(r.name, {}, r.local ?? r.name)).then(() => { toast(t('wishAdded', { c: r.local ?? r.name }), true); again(); });
        if (from === 'list') return void addToList(place!, r.name, r.local ?? r.name).then(() => { toast(t('onListNow', { c: r.local ?? r.name }), true); again(); });
        open({ type: 'card', o: r.o, p: r.p, adding: true, place });
      }} />}
    </Modal>
  );
}

/** Any card there is. */
export function Any({ q, list: deck, enter, onPick }: { q: string; list?: string; enter: RefObject<() => void>; onPick: (r: Row) => void }) {
  const slots = useCollection((s) => s.slots);
  const onList = (name: string) => slots.filter((s) => s.deck === deck && s.name === name).reduce((n, s) => n + s.qty, 0);
  const prefer = usePrefs((s) => s.cards);
  const ready = useCatalog((s) => s.state === 'ready');
  const [hits, setHits] = useState<{ q: string; rows: Row[]; fuzzy: boolean }>({ q: '', rows: [], fuzzy: false });
  useEffect(() => {
    if (!q || !ready) return;
    let live = true;
    void search(q, prefer).then(async (f) => {
      const r = await rows(f.ids.slice(0, SHOWN), f.prints.slice(0, SHOWN), prefer);
      if (live) setHits({ q, rows: r, fuzzy: f.fuzzy });
    });
    return () => { live = false; };
  }, [q, prefer, ready]);
  const list = q ? hits.rows : [];
  enter.current = () => { const [r] = list; if (r && hits.q === q) onPick(r); };
  return <>
    {!q ? <p className="soft">{t(deck === WISH ? 'wishAddHint' : 'addHint')} {!deck && t('addPick')}</p> : hits.q === q && !list.length ? <p className="soft">{t('none')}</p> : hits.fuzzy && <p className="soft">{t('fuzzy')}</p>}
    <ul className="hits">
      {list.map((r) => (
        <li key={r.o}><button onClick={() => onPick(r)}>
          <CardArt sid={r.sid} name={r.local ?? r.name} type="" size="thumb" img={r.img} />
          <span><b>{r.local ?? r.name}</b>{r.local && r.local !== r.name && <span>{r.name}</span>}<span>{r.localType || r.type}</span>{deck && onList(r.name) > 0 && <span className="fine">{deck === WISH ? t('alreadyWished') : t('alreadyOnList', { n: onList(r.name) })}</span>}</span>
        </button></li>
      ))}
    </ul>
  </>;
}

/** Cards that lie somewhere else in the collection. */
function Own({ q, place }: { q: string; place: string }) {
  const { tiles, places } = useCollection();
  const prefer = usePrefs((s) => s.cards);
  const ready = useCatalog((s) => s.state === 'ready');
  const [hits, setHits] = useState<{ ids: string[]; rows: Map<string, OwnedRow> }>({ ids: [], rows: new Map() });
  useEffect(() => {
    if (!ready) return;
    let live = true;
    void searchOwned(q, null, orderBy(q ? 'name' : 'added'), prefer, false).then(async (f) => {
      const all = new Map(tiles.map((x) => [x.id, x]));
      const ids = f.tiles.filter((id) => all.get(id)?.stacks.some((s) => s.loc !== place && s.qty > 0)).slice(0, 40);
      const r = await ownedRows(ids);
      if (live) setHits({ ids, rows: new Map(r.flatMap((x) => (x ? [[x.id, x] as const] : []))) });
    });
    return () => { live = false; };
  }, [q, prefer, ready, tiles, place]);
  const at = new Map(tiles.map((x) => [x.id, x]));
  const piles = hits.ids.flatMap((id) => (at.get(id)?.stacks ?? []).filter((s) => s.loc !== place && s.qty > 0).map((s) => ({ s, row: hits.rows.get(id), here: at.get(id)!.stacks.filter((x) => x.loc === place).reduce((n, x) => n + x.qty, 0) })));
  // Free cards first: nobody wants to pull one deck apart for another.
  const bound = (loc: string) => Number(['deck', 'lent'].includes(places.get(loc)?.kind ?? ''));
  piles.sort((a, b) => bound(a.s.loc) - bound(b.s.loc));
  if (!piles.length) return <p className="soft">{t(q ? 'none' : 'nothingElse')}</p>;
  return <>
    {!q && <p className="soft">{t('latestOwn')}</p>}
    <ul className="hits own">
      {piles.map(({ s, row, here }) => { const name = row?.local ?? row?.name ?? s.name ?? ''; return (
        <li key={s.key}><div>
          <CardArt sid={row?.sid ?? ''} name={name} type="" size="thumb" img={row?.img ?? false} />
          <span><b>{name}</b><span>{[`${s.set.toUpperCase()} ${s.cn}`, s.lang.toUpperCase(), s.finish !== 'nonfoil' && t(s.finish), s.cond].filter(Boolean).join(' · ')}</span><span>{num(s.qty)}× {placeName(places.get(s.loc))}</span>{here > 0 && <span className="fine">{t('alreadyHere', { n: num(here) })}</span>}</span>
          <span className="pair"><button className="btn" onClick={() => void bringIn(s, 1, place, name)} aria-label={`${name}: ${t('plus1')}`}>+1</button>{s.qty > 1 && <button className="btn" onClick={() => void bringIn(s, s.qty, place, name)}>{t('all')}</button>}</span>
        </div></li>); })}
    </ul>
  </>;
}
