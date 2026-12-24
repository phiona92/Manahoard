import { Redo2, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ownedRows } from '../data/client.ts';
import type { OwnedRow } from '../data/catalog.ts';
import { useCollection } from '../data/db.ts';
import { euro, t } from '../i18n.ts';
import { open, usePrefs, useUi } from '../store.ts';
import { chosen, minusOne, placeName, plusOne, redo, undo } from './actions.ts';
import { DeckMark } from './Nav.tsx';
import { ScopeButton } from './OwnedTile.tsx';

/** The chosen tile together with its catalogue entry. */
export function useChosen() {
  const tiles = useCollection((s) => s.tiles);
  useUi((s) => [s.tile, s.pile, s.scope, s.view].join()); // re-render on any of these
  const c = chosen(tiles);
  const [row, setRow] = useState<OwnedRow | null>(null);
  const id = c?.tile.id;
  useEffect(() => {
    if (!id) return setRow(null);
    let live = true;
    // The worker may not know a tile yet that an edit has just created.
    const ask = (again: number) => void ownedRows([id]).then(([r]) => { if (!live) return; if (r || !again) setRow(r ?? null); else setTimeout(() => ask(again - 1), 60); });
    ask(5);
    return () => { live = false; };
  }, [id]);
  const mine = row?.id === id ? row : null;
  return c && { ...c, row: mine, label: mine ? mine.local ?? mine.name : c.tile.name ?? '' };
}

export function UndoButtons({ text }: { text?: boolean }) {
  const u = useCollection((s) => s.undo), r = useCollection((s) => s.redo);
  return <>
    <button className={text ? 'btn' : 'btn icon'} disabled={!u} onClick={() => void undo()} aria-label={t('undo')} title={u?.label}><Undo2 />{text && t('undo')}</button>
    <button className="btn icon" disabled={!r} onClick={() => void redo()} aria-label={t('redo')} title={r?.label}><Redo2 /></button>
  </>;
}

/** Actions for the chosen pile, along the bottom edge on large screens. */
export function ActionBar() {
  const c = useChosen();
  const places = useCollection((s) => s.places);
  return (
    <footer className="actions">
      {c ? <>
        <strong>{c.n === c.pile.qty ? t('selected', { n: c.n, c: c.label }) : t('of', { n: c.n, m: c.pile.qty, c: c.label })}</strong>
        {c.piles.length > 1 && <label className="from">{t('from')}
          <select value={c.pile.key} onChange={(e) => useUi.setState({ pile: e.target.value, scope: 'all' })}>
            {c.piles.map((s) => <option key={s.key} value={s.key}>{`${placeName(places.get(s.loc))}, ${[s.cond, ...s.traits.map((x) => t(x))].join(', ')} (${s.qty})`}</option>)}
          </select></label>}
        <button className="btn" disabled={!c.n} onClick={() => open({ type: 'move', to: 'folder' })}>{t('toFolder')}</button>
        <button className="btn" disabled={!c.n} onClick={() => open({ type: 'move', to: 'deck' })}>{t('toDeck')}</button>
        <button className="btn" disabled={!c.n} onClick={() => open({ type: 'edit' })}>{t('editIt')}</button>
        <button className="btn" disabled={!c.n} onClick={() => open({ type: 'move', to: 'lent' })}>{t('lend')}</button>
      </> : null}
      <span className="gap" />
      <UndoButtons text />
    </footer>
  );
}

/** The same for phones: a sheet above the tab bar that leaves the cards in view. */
export function ActionSheet() {
  const c = useChosen();
  const places = useCollection((s) => s.places);
  const prices = usePrefs((s) => s.prices);
  const scope = useUi((s) => s.scope);
  if (!c) return null;
  const free = c.tile.stacks.filter((s) => !['deck', 'lent'].includes(places.get(s.loc)?.kind ?? '')).reduce((n, s) => n + s.qty, 0);
  return (
    <section className="sheet-bar" aria-label={c.label}>
      <div className="sheet-head"><h2>{c.label}</h2><span>×{c.tile.qty}, {free} {t('free').toLowerCase()}{prices && c.row?.eur != null && ` · ${euro(c.row.eur)}`}</span></div>
      <ul className="piles" role="radiogroup" aria-label={t('from')}>
        {c.piles.map((s) => { const l = places.get(s.loc); return (
          <li key={s.key}><button role="radio" aria-checked={s.key === c.pile.key} onClick={() => useUi.setState({ pile: s.key, scope: 'all' })}>
            {l?.kind === 'deck' ? <DeckMark l={l} /> : <span className="mark none" aria-hidden />}<span>{placeName(l)}</span><em>{[s.cond, ...s.traits.map((x) => t(x))].join(', ')}</em><b>×{s.qty}</b>
          </button></li>); })}
      </ul>
      <div className="keys">
        <ScopeButton scope={scope} qty={c.pile.qty} n={c.n} />
        <button className="btn" onClick={() => void plusOne(c.pile, c.label)} aria-label={t('plus1')}>+1</button>
        <button className="btn" onClick={() => void minusOne(c.pile, c.label)} aria-label={t('minus1')}>−1</button>
        <button className="btn" disabled={!c.n} onClick={() => open({ type: 'move', to: 'folder' })}>{t('moveIt')}</button>
        <button className="btn" disabled={!c.n} onClick={() => open({ type: 'edit' })}>{t('edit')}</button>
        <button className="btn" disabled={!c.row?.o} onClick={() => c.row?.o && open({ type: 'card', o: c.row.o, p: c.row.p! })}>{t('more')}</button>
      </div>
    </section>
  );
}
