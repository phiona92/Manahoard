import { useState } from 'react';
import type { MouseEvent } from 'react';
import { commit, useCollection } from '../data/db.ts';
import { keepWords, rowsOf, slot, unlisted } from '../domain/decks.ts';
import type { Pull, Slot, SlotDraft } from '../domain/decks.ts';
import { UNSORTED } from '../domain/stock.ts';
import type { Location } from '../domain/stock.ts';
import { outcome, sendOff } from '../domain/upgrade.ts';
import type { Wanting } from '../domain/upgrade.ts';
import { cardsText, num, t } from '../i18n.ts';
import { close, open, toast, usePrefs, useUi } from '../store.ts';
import { marked, placeName } from './actions.ts';
import { Modal, useHold } from './controls.tsx';
import { useFacts } from './useFacts.ts';
import { WherePick, planPicked } from './Upgrade.tsx';

const count = (l: { qty: number }[]) => l.reduce((n, x) => n + x.qty, 0);
const pickedOf = (deck: string, ids: string[]) => useCollection.getState().slots.filter((s) => s.deck === deck && ids.includes(s.id));
const without = (cards: Slot[]): SlotDraft[] => cards.map((s) => slot(s.deck, s.board, s.name, 0, s.pin));
/** What lies in the deck of these entries of its list. */
function lying(deck: string, cards: Slot[]) {
  const { slots, stock, places } = useCollection.getState();
  return outcome(deck, without(cards), slots, stock.values(), places, { basics: usePrefs.getState().basics });
}
/** Decks that are promised copies which lie in this one without need. */
function wantedBy(extra: Pull[]): Wanting { const { planned } = useCollection.getState().decks; return new Map(extra.flatMap(({ stack: { key } }) => (planned.has(key) ? [[key, planned.get(key)!] as const] : []))); }
const loose = (deck: string) => { const { decks, stock } = useCollection.getState(); return unlisted(deck, decks.decks.get(deck), stock.values()); };
async function takeOut(deck: string, cards: Slot[], keys: string[], to: string, label: string) {
  const extra = loose(deck).filter((x) => keys.includes(x.stack.key));
  const o = lying(deck, cards), moves = sendOff([...o.leaving, ...extra], to, new Map([...o.wanted, ...wantedBy(extra)])), n = cards.length ? count(cards) : count(extra);
  useUi.setState({ picks: null });
  await commit(moves.length ? (to === 'gone' ? 'remove' : 'move') : 'edit', label || cardsText(n), moves, { slots: without(cards) });
  toast(t('takenOut', { c: label || cardsText(n) }), true);
}
/** Takes entries off the list. If their cards lie in the deck, it first asks where those go. */
export function askTakeOut(deck: string, slots: string[], label = '') {
  const cards = pickedOf(deck, slots);
  if (lying(deck, cards).leaving.length) open({ type: 'takeOut', id: deck, slots, label });
  else { close(); void takeOut(deck, cards, [], UNSORTED.id, label); }
}

/** `extra` are piles in the deck that its list does not know. */
export function TakeOutDialog({ id, slots = [], extra = [], label = '' }: { id: string; slots?: string[]; extra?: string[]; label?: string }) {
  const [to, setTo] = useState(UNSORTED.id), [cards] = useState(() => pickedOf(id, slots));
  const [{ piles, wanted }] = useState(() => { const o = lying(id, cards), more = loose(id).filter((x) => extra.includes(x.stack.key)); return { piles: [...o.leaving, ...more], wanted: new Map([...o.wanted, ...wantedBy(more)]) }; });
  const places = useCollection((s) => s.places), want = [...new Set([...wanted.values()].flat().map((x) => x.deck))].map((d) => placeName(places.get(d)));
  const facts = useFacts(piles.map((p) => p.stack.name ?? '')), names = piles.map((p) => `${p.qty > 1 ? `${num(p.qty)}× ` : ''}${facts.get(p.stack.name ?? '')?.local ?? p.stack.name}`);
  const what = label || cardsText(cards.length ? count(cards) : count(piles));
  return (
    <Modal title={t('takeOutOf', { c: what })} onClose={close}>
      <p className="soft">{piles.length === 1 && label ? t('liesHere') : t('lieHere', { l: names.slice(0, 8).join(', ') + (names.length > 8 ? ` +${names.length - 8}` : '') })}</p>
      {want.length > 0 && <p className="hint flat spaced">{t('wantedBy', { d: want.join(', ') })}</p>}
      <div className="spaced"><WherePick value={to} wanted={want.length > 0} stay={cards.length > 0} onChange={setTo} /></div>
      <div className="foot"><button className="btn" onClick={close}>{t('cancel')}</button><button className={to === 'gone' ? 'btn solid-danger' : 'btn primary'} onClick={() => { close(); void takeOut(id, cards, extra, to, label); }}>{t('takeOut')}</button></div>
    </Modal>
  );
}

/** For every place that shows an entry of a decklist. `press` goes onto its button: a tap opens the card, or marks it while choosing. Holding it or Ctrl begins to choose. */
export function usePick(id: string) {
  const picking = useUi((s) => !!s.picks), on = useUi((s) => !!s.picks?.includes(id));
  const flip = () => useUi.setState(({ picks }) => ({ picks: picks?.includes(id) ? picks.filter((x) => x !== id) : [...(picks ?? []), id] }));
  const hold = useHold(flip);
  return { picking, on, press: { ...hold.on, 'aria-pressed': picking ? on : undefined, onClick: (e: MouseEvent) => { if (hold.swallow()) return; if (picking || e.ctrlKey || e.metaKey) flip(); else open({ type: 'slot', id }); } } };
}

/** Takes the place of the bar along the bottom while entries of a list are being chosen. */
export function PickBar({ l, shown }: { l: Location; /** Every entry on screen, for choosing them all. */ shown: string[] }) {
  const { slots, stock, decks } = useCollection(), picks = useUi((s) => s.picks) ?? [];
  // Without a list, what lies in the deck is chosen instead, and there is nothing to plan.
  const list = slots.filter((s) => s.deck === l.id), cards = rowsOf(l.id, decks.decks.get(l.id), stock.values()).map((r) => r.slot).filter((s) => picks.includes(s.id)), copies = marked(), all = shown.length > 0 && shown.every((id) => picks.includes(id)), done = () => useUi.setState({ picks: null });
  const toMaybe = async () => {
    const old = new Map(list.map((s) => [s.id, s])), out = new Map<string, SlotDraft>();
    for (const s of cards) if (s.board !== 'maybe') {
      const x = slot(l.id, 'maybe', s.name, s.qty, s.pin), n = out.get(x.id)?.qty ?? old.get(x.id)?.qty ?? 0;
      out.set(s.id, slot(l.id, s.board, s.name, 0, s.pin)).set(x.id, keepWords({ ...x, qty: x.qty + n }, out.get(x.id), old.get(x.id), s));
    }
    done();
    await commit('edit', cardsText(count(cards)), [], { slots: [...out.values()] });
    toast(t('onMaybe', { c: cardsText(count(cards)) }), true);
  };
  return (
    <footer className="actions bulk picks" role="toolbar" aria-label={t('markIt')}>
      <strong role="status">{cards.length ? cardsText(count(cards)) : t('pickHint')}</strong>
      <span className="gap" />
      <button className="btn" disabled={!shown.length} onClick={() => useUi.setState({ picks: all ? picks.filter((id) => !shown.includes(id)) : [...new Set([...picks, ...shown])] })}>{t(all ? 'markNone' : 'all')}</button>
      <button className="btn" disabled={!copies.cards} onClick={() => open({ type: 'move', to: 'folder', many: true })}>{t('moveIt')}</button>
      <button className="btn" disabled={!copies.cards} onClick={() => open({ type: 'editMany' })}>{t('edit')}</button>
      {list.length > 0 && <><button className="btn" disabled={!cards.length} onClick={() => { void planPicked(l, cards).then(() => { done(); /* What was just planned may take a moment to arrive, so an empty plan means nothing here. */ open({ type: 'upgrade', id: l.id, paste: false }); }); }}>{t('toUpgrade')}</button>
      <button className="btn" disabled={!cards.some((s) => s.board !== 'maybe')} onClick={() => void toMaybe()}>{t('maybeboard')}</button>
      <button className="btn" disabled={!cards.length} onClick={() => open({ type: 'tag', id: l.id, slots: cards.map((s) => s.id) })}>{t('category')}</button></>}
      <button className="btn danger" disabled={!cards.length} onClick={() => (list.length ? askTakeOut(l.id, cards.map((s) => s.id)) : open({ type: 'takeOut', id: l.id, extra: copies.piles.map((p) => p.stack.key) }))}>{t('takeOut')}</button>
      <button className="btn primary" onClick={done}>{t('done')}</button>
    </footer>
  );
}
