import { History, Redo2, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ownedRows } from '../data/client.ts';
import type { OwnedRow } from '../data/catalog.ts';
import { useCollection } from '../data/db.ts';
import { cardsText, euro, num, t } from '../i18n.ts';
import { open, usePrefs, useUi } from '../store.ts';
import { inEuro, tileId } from '../domain/stock.ts';
import type { Stack, Tile } from '../domain/stock.ts';
import { chosen, marked, minusOne, openCard, placeName, plusOne, redo, stepText, undo } from './actions.ts';
import { DeckMark } from './Nav.tsx';
import { usePull } from './gestures.ts';
import { ScopeButton } from './OwnedTile.tsx';

/** The chosen tile together with its catalogue entry. */
export function useChosen() {
  // Re-render on any of these.
  useCollection((s) => s.tiles);
  useUi((s) => [s.tile, s.pile, s.scope, s.view].join());
  useUi((s) => s.groups);
  const c = chosen();
  const [row, setRow] = useState<OwnedRow | null>(null);
  const id = c ? tileId(c.pile) : undefined;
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

/** What sets a pile apart from the others: its printing only if the tile holds several. */
function traits(s: Stack, tile: Tile): string {
  return describe(s, new Set(tile.stacks.map(tileId)).size > 1);
}
/** A copy in a few words. */
export const describe = (s: Stack, printing = true) => [...(printing ? [`${s.set.toUpperCase()} ${s.cn}`, s.lang.toUpperCase(), ...(s.finish === 'nonfoil' ? [] : [t(s.finish)])] : []), s.cond, ...s.traits.map((x) => t(x))].join(', ');
/** What was paid for each copy, if that is known. */
const paidFor = (s: Stack) => (s.price !== undefined ? `${t('paidAvg')} ${inEuro(s) ? euro(s.price) : `${s.price} ${s.currency}`}` : '');

export function UndoButtons({ text }: { text?: boolean }) {
  const u = useCollection((s) => s.undo), r = useCollection((s) => s.redo), steps = useCollection((s) => s.steps);
  return <>
    <button className={text ? 'btn' : 'btn icon'} disabled={!u} onClick={() => void undo()} aria-label={t('undo')} title={steps[0] && stepText(steps[0])}><Undo2 />{text && <span className="lbl">{t('undo')}</span>}</button>
    <button className="btn icon" disabled={!r} onClick={() => void redo()} aria-label={t('redo')} title={r?.label}><Redo2 /></button>
    {text && <button className="btn icon" disabled={!steps.length} onClick={() => open({ type: 'history' })} aria-label={t('historyTitle')} title={t('historyTitle')}><History /></button>}
  </>;
}

/** Actions for the chosen pile, along the bottom edge on large screens. */
export function ActionBar() {
  const c = useChosen();
  const places = useCollection((s) => s.places);
  return (
    <footer className="actions">
      {c ? <>
        <strong title={paidFor(c.pile) || undefined}>{c.n === c.pile.qty ? t('selected', { n: c.n, c: c.label }) : t('of', { n: c.n, m: c.pile.qty, c: c.label })}</strong>
        {c.piles.length > 1 && <label className="from">{t('from')}
          <select value={c.pile.key} onChange={(e) => useUi.setState({ pile: e.target.value, scope: 'all' })}>
            {c.piles.map((s) => <option key={s.key} value={s.key}>{`${placeName(places.get(s.loc))}, ${traits(s, c.tile)} (${s.qty})`}</option>)}
          </select></label>}
        <span className="own-keys"><button className="btn icon" onClick={() => void plusOne(c.pile, c.label)} aria-label={`+1, ${t('plus1')}`}>+1</button><button className="btn icon" onClick={() => void minusOne(c.pile, c.label)} aria-label={`−1, ${t('minus1')}`}>−1</button><button className="btn" disabled={!c.row?.o} onClick={() => void openCard(c.pile)}>{t('more')}</button><button className="btn" disabled={!c.n} onClick={() => open({ type: 'move', to: 'folder' })}>{t('moveIt')}</button><button className="btn" disabled={!c.n} onClick={() => open({ type: 'edit' })}>{t('edit')}</button></span>
        <span className="wide-keys">
        <button className="btn" disabled={!c.n} onClick={() => open({ type: 'move', to: 'folder' })}>{t('toFolder')}</button>
        <button className="btn" disabled={!c.n} onClick={() => open({ type: 'move', to: 'deck' })}>{t('toDeck')}</button>
        <button className="btn" disabled={!c.n} onClick={() => open({ type: 'edit' })}>{t('editIt')}</button>
        <button className="btn" disabled={!c.n} onClick={() => open({ type: 'move', to: 'lent' })}>{t('lend')}</button></span>
      </> : null}
      <span className="gap" />
      <UndoButtons text />
    </footer>
  );
}

/** For many cards at once: takes the place of the bar while cards are being marked. */
export function BulkBar({ shown }: { shown: string[] }) {
  useCollection((s) => s.tiles);
  const { marks, markAll, view } = useUi();
  const m = marked(), all = shown.length > 0 && shown.every((id) => marks?.includes(id));
  return (
    <footer className="actions bulk" role="toolbar" aria-label={t('markIt')}>
      <strong role="status">{marks?.length ? !m.cards && m.bound ? t('markedN', { n: num(marks.length) }) : cardsText(m.cards) : t(matchMedia('(any-pointer: fine)').matches ? 'markHintMouse' : 'markHint')}</strong>
      {m.bound > 0 && view.kind !== 'place' && <label className="check"><input type="checkbox" checked={markAll} onChange={(e) => useUi.setState({ markAll: e.target.checked })} />{t('withBound', { n: num(m.bound) })}</label>}
      <span className="gap" />
      <button className="btn" onClick={() => useUi.setState({ marks: all ? [] : shown })}>{t(all ? 'markNone' : 'all')}</button>
      <button className="btn" disabled={!m.cards} onClick={() => open({ type: 'move', to: 'folder', many: true })}>{t('moveIt')}</button>
      <button className="btn" disabled={!m.cards} onClick={() => open({ type: 'editMany' })}>{t('edit')}</button>
      <button className="btn danger" disabled={!m.cards} onClick={() => open({ type: 'removeMany' })}>{t('removeIt')}</button>
      <button className="btn primary" onClick={() => useUi.setState({ marks: null })}>{t('done')}</button>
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
  const { planned } = useCollection.getState().decks;
  const free = c.tile.stacks.filter((s) => !['deck', 'lent'].includes(places.get(s.loc)?.kind ?? '')).reduce((n, s) => n + s.qty - (planned.get(s.key) ?? []).reduce((k, x) => k + x.qty, 0), 0);
  return (
    <Pulled className="sheet-bar" label={c.label}>
      <div className="sheet-head"><h2>{c.label}</h2><span>×{c.tile.qty}, {free} {t('free').toLowerCase()}{prices && c.row?.eur != null && ` · ${euro(c.row.eur)}`}{prices && paidFor(c.pile) && ` · ${paidFor(c.pile)}`}</span></div>
      <ul className="piles" role="radiogroup" aria-label={t('from')}>
        {c.piles.map((s) => { const l = places.get(s.loc); return (
          <li key={s.key}><button role="radio" aria-checked={s.key === c.pile.key} onClick={() => useUi.setState({ pile: s.key, scope: 'all' })}>
            {l?.kind === 'deck' ? <DeckMark l={l} /> : <span className="mark none" aria-hidden />}<span>{placeName(l)}</span><em>{traits(s, c.tile)}</em><b>×{s.qty}</b>
          </button></li>); })}
      </ul>
      <div className="keys">
        <ScopeButton scope={scope} qty={c.pile.qty} n={c.n} />
        <button className="btn" onClick={() => void plusOne(c.pile, c.label)} aria-label={`+1, ${t('plus1')}`}>+1</button>
        <button className="btn" onClick={() => void minusOne(c.pile, c.label)} aria-label={`−1, ${t('minus1')}`}>−1</button>
        <button className="btn" disabled={!c.n} onClick={() => open({ type: 'move', to: 'folder' })}>{t('moveIt')}</button>
        <button className="btn" disabled={!c.n} onClick={() => open({ type: 'edit' })}>{t('edit')}</button>
        <button className="btn" disabled={!c.row?.o} onClick={() => void openCard(c.pile)}>{t('more')}</button>
      </div>
    </Pulled>
  );
}
function Pulled({ className, label, children }: { className: string; label: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  usePull(ref, true, () => useUi.setState({ tile: null, pile: null }));
  return <section ref={ref} className={className} aria-label={label}>{children}</section>;
}
