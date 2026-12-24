import { useMemo, useState } from 'react';
import { useCollection } from '../data/db.ts';
import { num, t } from '../i18n.ts';
import { close } from '../store.ts';
import { CardArt } from './CardArt.tsx';
import { Modal } from './controls.tsx';
import { useFacts } from './useFacts.ts';

function shuffled<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0]! % (i + 1); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}
/** Seven cards off the top, as at the table. */
export function HandDialog({ id }: { id: string }) {
  const slots = useCollection((s) => s.slots), name = useCollection((s) => s.places.get(id)?.name);
  const deck = useMemo(() => slots.filter((s) => s.deck === id && s.board === 'main').flatMap((s) => Array.from({ length: s.qty }, () => s.name)), [slots, id]);
  const facts = useFacts(deck);
  const [order, setOrder] = useState(() => shuffled(deck));
  const [n, setN] = useState(7);
  const [tries, setTries] = useState(1);
  const hand = order.slice(0, n), lands = hand.filter((c) => /\bLand\b/.test(facts.get(c)?.type ?? '')).length;
  return (
    <Modal wide title={<>{t('testHand')}<small>{name}</small></>} onClose={close} foot={<div className="foot"><button className="btn" disabled={n >= order.length} onClick={() => setN(n + 1)}>{t('drawOne')}</button><button className="btn primary" onClick={() => { setOrder(shuffled(deck)); setN(7); setTries(tries + 1); }}>{t('newHand')}</button></div>}>
      <p className="soft" role="status">{t('handState', { k: num(tries), n: num(hand.length), l: num(lands) })}</p>
      <ul className="hand">{hand.map((c, i) => { const f = facts.get(c); return <li key={`${tries}-${i}`}><CardArt sid={f?.sid ?? ''} name={f?.local ?? c} type={f?.type ?? ''} img={!!f?.sid} /></li>; })}</ul>
    </Modal>
  );
}
