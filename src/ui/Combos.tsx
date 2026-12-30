import { ChevronRight, Eye, Plus, Puzzle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { combos as load, useCatalog } from '../data/client.ts';
import { useCollection } from '../data/db.ts';
import { bracketOfPair, findCombos, isPair } from '../domain/combos.ts';
import type { Book, Combo, Near, Outcome } from '../domain/combos.ts';
import { euro, num, t } from '../i18n.ts';
import { close, open, showCombos, usePrefs } from '../store.ts';
import { Modal } from './controls.tsx';
import { addCard, comboLabel } from './Combo.tsx';
import { Entry, useDeck, useRows } from './Doctor.tsx';
import { useFacts } from './useFacts.ts';
import { useInfos } from './usePool.ts';

export interface Found { /** soon: the published catalogue has no combos yet. off: they could not be loaded. */ state: 'loading' | 'ready' | 'soon' | 'off'; whole: Combo[]; near: Near[] }
const none = { whole: [], near: [] };
/** All known combos. The list is loaded when somebody first needs it, and kept from then on. */
export function useBook(): Book | 'soon' | 'off' | null {
  const version = useCatalog((s) => (s.state === 'ready' ? s.version : null)), [book, setBook] = useState<Book | 'soon' | 'off' | null>(null);
  useEffect(() => { if (!version) return; let live = true; load(version).then((b) => { if (live) setBook(b ?? 'soon'); }, () => { if (live) setBook('off'); }); return () => { live = false; }; }, [version]);
  return book;
}
/** Combos of a Commander deck. */
export function useCombos(id: string): Found {
  const slots = useCollection((s) => s.slots), book = useBook();
  const list = useMemo(() => slots.filter((s) => s.deck === id && (s.board === 'main' || s.board === 'commander')), [slots, id]);
  const leaders = list.filter((s) => s.board === 'commander').map((s) => s.name), facts = useFacts(leaders), known = leaders.every((n) => facts.has(n)), ci = leaders.reduce((m, n) => m | (facts.get(n)?.ci ?? 0), 0);
  const found = useMemo(() => (book && typeof book === 'object' && known ? findCombos(book, new Set(list.map((s) => s.name)), new Set(leaders), ci) : null), [book, list, known, ci]);
  return found ? { state: 'ready', ...found } : { state: typeof book === 'string' ? book : 'loading', ...none };
}

/** What comes out of a combo, in a few words. */
export function endOf(c: Combo): string {
  const say = (o: Outcome) => t(`o_${o}`), shut = c.outcomes.filter((o) => o === 'lock' || o === 'lands');
  const rest = c.outcomes.filter((o) => !['win', 'other', 'lock', 'lands'].includes(o)).slice(0, 3);
  return [c.outcomes.includes('win') && t('wins'), rest.length > 0 && t('endless', { x: rest.map(say).join(', ') }), ...shut.map(say), !rest.length && !shut.length && !c.outcomes.includes('win') && t('comboSpecial')].filter(Boolean).join(' · ');
}
const SITE = 'https://commanderspellbook.com';
export const Credit = () => <p className="soft">{t('combosBy', { s: '\u0000' }).split('\u0000')[0]}<a href={SITE} target="_blank" rel="noreferrer">Commander Spellbook</a></p>;

const FEW = 4;
export function CombosPanel({ id, found }: { id: string; found: Found }) {
  const { state, whole, near } = found, [all, setAll] = useState(false), shown = all ? whole : whole.slice(0, FEW);
  const names = useFacts(shown.flatMap((c) => c.cards));
  return (
    <section className="panel"><div className="pull-head"><h3>{t('combos')}</h3>{state === 'ready' && whole.length > 0 && <span className="soft">{t('combosIn', { n: num(whole.length) })}</span>}</div>
      {state !== 'ready' ? <p className="soft">{t(state === 'loading' ? 'combosLoading' : state === 'soon' ? 'combosSoon' : 'combosOff')}</p> : <>
        {!whole.length ? <p className="soft">{t('combosNone')}</p> : <ul className="combos">{shown.map((c, i) => <li key={c.id}><button onClick={() => showCombos({ deck: id, combos: whole, at: i })}><span><b>{c.cards.map((n) => names.get(n)?.local ?? n).join(' + ')}</b><span>{endOf(c)}{c.needs.length > 0 && ` · ${t('combosNeed', { x: c.needs.join(', ') })}`}</span></span><ChevronRight aria-hidden /></button></li>)}</ul>}
        {whole.length > shown.length && <button className="link" onClick={() => setAll(true)}>{t('combosMore', { n: num(whole.length) })}</button>}
        <button className="btn" disabled={!near.length} onClick={() => open({ type: 'combos', id })}><Puzzle />{t('combosNear')}{near.length > 0 && ` (${num(near.length)})`}</button>
        <Credit /></>}
    </section>
  );
}

/** Cards that would each complete a combo, those at hand first. */
export function CombosDialog({ id }: { id: string }) {
  const { state, near } = useCombos(id), { size } = useDeck(id), place = useCollection((s) => s.places.get(id)), prices = usePrefs((s) => s.prices);
  const [count, setCount] = useState(24);
  const infos = useInfos(near.map((n) => n.name)), aim = place?.bracket || 5;
  // What would lead above the bracket the deck is meant for is no help.
  const fit = useMemo(() => near.flatMap((n) => { const combos = n.combos.filter((c) => !isPair(c) || bracketOfPair(c) <= aim); return combos.length && !(infos.get(n.name)?.gc && aim === 2) ? [{ ...n, combos }] : []; }), [near, infos, aim]);
  const list = useMemo(() => [...fit].sort((a, b) => Number((infos.get(b.name)?.free ?? 0) > 0) - Number((infos.get(a.name)?.free ?? 0) > 0) || a.rank - b.rank), [fit, infos]);
  const page = list.slice(0, count), cards = page.flatMap((n) => infos.get(n.name) ?? []), art = useRows(cards);
  const facts = useFacts(page.flatMap((n) => [n.name, ...n.combos[0]!.cards])), say = (n: string) => facts.get(n)?.local ?? n;
  const tags = (n: Near, free: number) => {
    const first = n.combos[0]!, eur = facts.get(n.name)?.eur;
    return [free > 0 ? t('inFolders') : prices && eur != null ? t('fromPrice', { p: euro(eur) }) : '', t('combosWith', { c: first.cards.filter((x) => x !== n.name).map(say).join(' + ') }), endOf(first)].filter(Boolean);
  };
  return (
    <Modal wide title={<>{t('combosNear')}<small>{place?.name}</small></>} onClose={close}>
      {state === 'loading' || (near.length > 0 && !infos.size) ? <p className="soft">{t('combosLoading')}</p> : !near.length ? <p className="soft">{t('combosNearNone')}</p> : <>
        <p className="soft near-text">{t('combosNearText')}{fit.length < near.length && ` ${t('aimHides', { n: num(near.length - fit.length), b: num(aim) })}.`}</p>
        <ul className="hits own near">{page.map((n) => { const c = infos.get(n.name); return c && <Entry key={c.o} c={c} art={art.get(c.o)} all tags={tags(n, c.free)} more={<button className="btn small" onClick={() => showCombos({ deck: id, combos: n.combos })}><Eye aria-hidden />{comboLabel(n.combos)}</button>}
          act={{ label: t('addToList'), icon: <Plus />, go: (name) => void addCard(id, size, c.name, name) }} />; })}</ul>
        {list.length > count && <button className="btn full spaced" onClick={() => setCount(count + 24)}>{t('moreCards', { n: num(list.length - count) })}</button>}
        <Credit /></>}
    </Modal>
  );
}
