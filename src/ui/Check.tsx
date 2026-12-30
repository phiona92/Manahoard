import { AlertTriangle, Check } from 'lucide-react';
import { useMemo, useState } from 'react';
import { commit, db, useCollection } from '../data/db.ts';
import { compare, repair } from '../domain/check.ts';
import type { Difference } from '../domain/check.ts';
import type { ScanItem } from '../domain/scans.ts';
import { UNSORTED } from '../domain/stock.ts';
import { num, t } from '../i18n.ts';
import { show, toast, usePrefs, useUi } from '../store.ts';
import { placeName } from './actions.ts';
import { Modal } from './controls.tsx';
import { labelShots } from './scanShots.ts';
import { useFacts } from './useFacts.ts';

export function useVerdict(deck: string | undefined, items: ScanItem[]) {
  const { slots, stock } = useCollection(), easy = usePrefs((s) => s.basics);
  return useMemo(() => (deck ? compare(items, deck, slots, stock.values(), easy) : null), [deck, items, slots, stock, easy]);
}
export const clearCheck = async (deck: string) => { await db.scans.bulkDelete((await db.scans.toArray()).filter((x) => x.check === deck && !x.used).map((x) => x.id!)); };

/** What the scan of a deck has shown, and one button to make the records match the table. */
export function CheckResult({ deck, items, onClose }: { deck: string; items: ScanItem[]; onClose: () => void }) {
  const { places, stock } = useCollection(), easy = usePrefs((s) => s.basics);
  const v = useVerdict(deck, items)!, fix = useMemo(() => repair(items, deck, stock.values(), places, easy), [items, deck, stock, places, easy]);
  const names = useFacts([...v.missing, ...v.extra].map((x) => x.name));
  const list = (l: Difference[]) => <ul>{l.map((x) => <li key={x.name} className="buy"><span>{x.qty > 1 && `${num(x.qty)}× `}{names.get(x.name)?.local ?? x.name}</span></li>)}</ul>;
  const leave = () => { useUi.setState({ deckTab: 'list' }); show({ kind: 'place', id: deck }); };
  const [busy, setBusy] = useState(false);
  const apply = async () => {
    setBusy(true);
    await commit('move', t('checkOf', { d: placeName(places.get(deck)) }), fix.drafts, { scans: items.map((x) => x.id!) });
    await labelShots(items);
    await clearCheck(deck);
    leave();
    toast(t('checkDone'), true);
  };
  const steps = [fix.fixed && t('fixFixed', { n: num(fix.fixed) }), fix.moved && t('fixMoved', { n: num(fix.moved) }), fix.fresh && t('fixFresh', { n: num(fix.fresh) }), fix.out && t('fixOut', { n: num(fix.out), p: placeName(places.get(UNSORTED.id)) })].filter((x) => !!x) as string[];
  const fine = !v.missing.length && !v.extra.length;
  return (
    <Modal title={<>{t('checkResult')}<small>{placeName(places.get(deck))}</small></>} onClose={onClose}>
      {fine ? <p className="fine"><Check aria-hidden />{t('checkFine', { n: num(v.found) })}</p> : <p>{t('checkFound', { a: num(v.found), b: num(v.want) })}</p>}
      {v.basics > 0 && <p className="soft">{t('checkBasics', { n: num(v.basics) })}</p>}
      {v.missing.length > 0 && <section className="panel pull"><h3><AlertTriangle aria-hidden className="alarm-icon" />{t('checkMissing', { n: num(v.missing.reduce((n, x) => n + x.qty, 0)) })}</h3>{list(v.missing)}</section>}
      {v.extra.length > 0 && <section className="panel pull"><h3><AlertTriangle aria-hidden className="alarm-icon" />{t('checkExtra', { n: num(v.extra.reduce((n, x) => n + x.qty, 0)) })}</h3>{list(v.extra)}</section>}
      <section className="panel"><h3>{t('fixTitle')}</h3>{steps.length ? <><p>{t('fixText')}</p><ul className="bullets">{steps.map((s) => <li key={s}>{s}</li>)}</ul><button className="btn" disabled={busy} onClick={() => void apply()}>{t('fixIt')}</button></> : <p className="soft">{t('fixNothing')}</p>}</section>
      <div className="foot"><button className="btn" onClick={onClose}>{t('scanOn')}</button><button className="btn primary" onClick={() => void labelShots(items).then(() => clearCheck(deck)).then(leave)}>{t('checkEnd')}</button></div>
    </Modal>
  );
}
