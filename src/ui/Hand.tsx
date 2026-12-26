import { useMemo, useState } from 'react';
import { useCollection } from '../data/db.ts';
import { formatOf } from '../domain/decks.ts';
import { bottom, deal, draw, keep, owed } from '../domain/mulligan.ts';
import { cardsText, landsText, num, t } from '../i18n.ts';
import { close } from '../store.ts';
import { CardArt } from './CardArt.tsx';
import { Modal } from './controls.tsx';
import { useFacts } from './useFacts.ts';

function shuffled<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0]! % (i + 1); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}
/** Opening hands as at the table: mulligan or keep, then draw turn by turn. */
export function HandDialog({ id }: { id: string }) {
  const slots = useCollection((s) => s.slots), place = useCollection((s) => s.places.get(id));
  const list = useMemo(() => slots.filter((s) => s.deck === id), [slots, id]);
  const deck = useMemo(() => list.filter((s) => s.board === 'main').flatMap((s) => Array.from({ length: s.qty }, () => s.name)), [list]);
  const facts = useFacts(deck);
  const [table, setTable] = useState(() => deal(shuffled(deck)));
  const [down, setDown] = useState<number[]>([]);
  /** Counts the hands, so that a new one never shows the picture of the last. */
  const [round, setRound] = useState(0);
  const free = !!place && formatOf(place, list) === 'commander', debt = owed(table, free), k = table.mulligans;
  const lands = table.hand.filter((i) => /\bLand\b/.test(facts.get(table.deck[i]!)?.type ?? '')).length, l = landsText(lands);
  const fresh = (mulligans: number) => { setTable(deal(shuffled(deck), mulligans)); setDown([]); setRound(round + 1); };
  const pick = (i: number) => setDown(down.includes(i) ? down.filter((x) => x !== i) : down.length < debt ? [...down, i] : down);
  const buttons = table.phase === 'look' ? <><button className="btn" disabled={debt >= 6} onClick={() => fresh(k + 1)}>{t('mulligan')}</button><button className="btn primary" onClick={() => setTable(keep(table, free))}>{t('keepHand')}</button></>
    : table.phase === 'bottom' ? <button className="btn primary" disabled={down.length < debt} onClick={() => { setTable(bottom(table, down)); setDown([]); }}>{t('done')}</button>
      : <><button className="btn" onClick={() => fresh(0)}>{t('startOver')}</button><button className="btn primary" disabled={table.hand.length >= table.deck.length} onClick={() => setTable(draw(table))}>{t('drawOne')}</button></>;
  return (
    <Modal wide title={<>{t('testHand')}<small>{place?.name}</small></>} onClose={close} foot={<div className="foot">{buttons}</div>}>
      <p role="status"><b>{table.phase === 'play' ? t('turnState', { k: num(table.turn), n: cardsText(table.hand.length), l }) : table.phase === 'bottom' ? t('putBack', { a: num(down.length), b: num(debt) }) : k === 0 ? t('firstHand', { l }) : t(k === 1 ? 'afterMull1' : 'afterMull', { k: num(k), l })}</b></p>
      {table.phase === 'look' && <p className="soft">{debt ? t('putBackNext', { n: num(debt) }) : free && k === 0 ? t('freeMull') : '\u00a0'}</p>}
      <ul className="hand">{table.hand.map((i) => { const c = table.deck[i]!, f = facts.get(c), name = f?.local ?? c, art = <CardArt sid={f?.sid ?? ''} name={name} type={f?.type ?? ''} img={!!f?.sid} />, off = down.includes(i); return <li key={`${round}-${i}`}>{table.phase === 'bottom' ? <button aria-pressed={off} aria-label={name} onClick={() => pick(i)}>{art}</button> : art}</li>; })}</ul>
    </Modal>
  );
}
