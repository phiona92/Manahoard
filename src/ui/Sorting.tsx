import { useMemo, useState } from 'react';
import { commit, useCollection } from '../data/db.ts';
import { assign, sortDrafts } from '../domain/sorting.ts';
import type { Loose, Share } from '../domain/sorting.ts';
import { UNSORTED } from '../domain/stock.ts';
import { cardsText, num, t } from '../i18n.ts';
import { close, toast, usePrefs } from '../store.ts';
import { placeName } from './actions.ts';
import { Modal, Seg } from './controls.tsx';
import { DeckMark } from './Nav.tsx';
import { useFacts } from './useFacts.ts';
import { useSets } from './useSets.ts';

/** A place for each of the given cards, in the same order. */
export function useShares(items: Loose[]): Share[][] {
  const { places, stock, decks } = useCollection(), names = useSets(), fill = usePrefs((s) => s.scan.fill);
  return useMemo(() => assign(items, { places, stock: stock.values(), decks: decks.decks, names, fill }), [items, places, stock, decks, names, fill]);
}

/** Everything by destination, as the piles lie on the table, before it is recorded. */
export function SortDialog({ items, scanned, onClose, onDone }: { items: Loose[]; /** Fresh from the scanner, with these entries; otherwise they are recorded under "unsorted" already. */ scanned?: number[]; onClose: () => void; onDone?: () => Promise<void> }) {
  const { places, stock } = useCollection();
  const shares = useShares(items);
  const facts = useFacts(items.map((x) => x.name));
  const [reuse, setReuse] = useState(true);
  const [off, setOff] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const groups = new Map<string, { qty: number; cards: { name: string; note: string; qty: number }[] }>();
  items.forEach((x, i) => { for (const s of shares[i]!) { if (!scanned && s.to === UNSORTED.id) continue; const g = groups.get(s.to) ?? { qty: 0, cards: [] }; g.qty += s.qty; g.cards.push({ name: facts.get(x.name)?.local ?? x.name, note: `${x.set.toUpperCase()} ${x.cn}`, qty: s.qty }); groups.set(s.to, g); } });
  const list = [...groups].sort((a, b) => Number(places.get(b[0])?.kind === 'deck') - Number(places.get(a[0])?.kind === 'deck') || b[1].qty - a[1].qty);
  const kept = shares.map((l) => l.filter((s) => !off.includes(s.to) && (scanned || s.to !== UNSORTED.id)));
  const plan = sortDrafts(items, kept, stock.values(), scanned ? reuse : true), known = scanned ? sortDrafts(items, shares, stock.values(), true).moved : 0;
  const total = kept.flat().reduce((n, s) => n + s.qty, 0), stay = scanned ? 0 : items.reduce((n, x) => n + x.qty, 0) - [...groups.values()].reduce((n, g) => n + g.qty, 0);
  const go = async () => {
    setBusy(true);
    const booked = plan.drafts.reduce((n, d) => n + d.qty, 0);
    // Nothing recorded means nothing to take back: undo would hit whatever was done before.
    const step = await commit(plan.fresh ? 'add' : 'move', t('sortLabel', { c: cardsText(booked) }), plan.drafts, { scans: scanned }).finally(() => setBusy(false));
    await onDone?.();
    close();
    toast(!step ? t('sortedAll') : t(booked < total ? 'sortedSome' : 'sorted', { n: num(booked) }), !!step);
  };
  return (
    <Modal title={t('sortTitle')} onClose={onClose}>
      {!list.length ? <p className="soft">{t('sortNothing')}</p> : <>
        <p className="soft">{t(scanned ? 'sortScanned' : 'sortUnsorted')}</p>
        {list.map(([id, g]) => { const l = places.get(id)!; return (
          <details key={id} className="panel dest-box"><summary>{!scanned && <label className="tick-area" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={!off.includes(id)} onChange={() => setOff(off.includes(id) ? off.filter((x) => x !== id) : [...off, id])} aria-label={placeName(l)} /></label>}{l.kind === 'deck' && <DeckMark l={l} />}<b>{placeName(l)}</b><span className="soft">{cardsText(g.qty)}</span></summary>
            <ul className="pull">{g.cards.map((c, i) => <li key={i} className="buy"><span>{c.qty > 1 && `${num(c.qty)}× `}{c.name}</span><em>{c.note}</em></li>)}</ul></details>); })}
        {stay > 0 && <p className="soft">{t('sortStay', { c: cardsText(stay) })}</p>}
        {known > 0 && <div className="spaced"><Seg<'y' | 'n'> label={t('sortKnown', { n: num(known) })} value={reuse ? 'y' : 'n'} options={[['y', t('sortMove')], ['n', t('sortAdd')]]} onChange={(v) => setReuse(v === 'y')} /></div>}
      </>}
      <div className="foot"><button className="btn" onClick={onClose}>{t(scanned ? 'scanOn' : 'cancel')}</button><button className="btn primary" disabled={!total || busy} onClick={() => void go()}>{t('sortGo', { c: cardsText(total) })}</button></div>
    </Modal>
  );
}

/** The same for what already lies under "unsorted", without scanning it again. */
export function SortUnsorted() {
  const stock = useCollection((s) => s.stock);
  const items = useMemo(() => [...stock.values()].filter((s) => s.loc === UNSORTED.id && s.qty > 0 && s.name).map((s): Loose => ({ name: s.name!, set: s.set, cn: s.cn, lang: s.lang, finish: s.finish, cond: s.cond, qty: s.qty })), [stock]);
  return <SortDialog items={items} onClose={close} />;
}
