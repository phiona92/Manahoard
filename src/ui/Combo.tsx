import { ChevronLeft, ChevronRight, ExternalLink, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { how } from '../data/client.ts';
import { useCollection } from '../data/db.ts';
import { linkOf, withNames } from '../domain/combos.ts';
import type { Combo, How, Zone } from '../domain/combos.ts';
import type { Info } from '../domain/doctor.ts';
import { euro, many, num, t } from '../i18n.ts';
import { close, locale, peek, toast, usePrefs } from '../store.ts';
import type { ComboView } from '../store.ts';
import { CardArt } from './CardArt.tsx';
import { endOf } from './Combos.tsx';
import { Mana, Modal } from './controls.tsx';
import { addToList } from './deckActions.ts';
import { useDeck, useRows } from './Doctor.tsx';
import { useFacts } from './useFacts.ts';
import { useInfos } from './usePool.ts';

/** Puts a card onto the list and says so, also if that makes one too many. */
export async function addCard(deck: string, size: number, card: string, name: string) {
  await addToList(deck, card, name);
  toast(size >= 100 ? `${t('onListNow', { c: name })}. ${many('tooMany', size - 99)}` : t('onListNow', { c: name }), true);
}

/** All cards of a combo side by side, where each has to be, and what then happens step by step. */
export function ComboDialog({ deck, combos, at = 0, back }: ComboView & { back?: () => void }) {
  const [i, setI] = useState(at), c = combos[i]!;
  const place = useCollection((s) => s.places.get(deck)), slots = useCollection((s) => s.slots), prices = usePrefs((s) => s.prices), { size } = useDeck(deck);
  const [found, setFound] = useState<{ id: string; how: How | null } | null>(null), body = useRef<HTMLDivElement>(null);
  useEffect(() => { let live = true; const done = (x: How | null) => { if (live) setFound({ id: c.id, how: x }); }; how(c.id).then(done, () => done(null)); return () => { live = false; }; }, [c.id]);
  // The cards of all of them at once, so leafing through shows no gaps.
  const names = [...new Set(combos.slice(Math.max(0, i - 1), i + 2).flatMap((x) => x.cards))], infos = useInfos(names), facts = useFacts(names), art = useRows([...infos.values()]);
  const local = (n: string) => infos.get(n)?.local ?? n, say = (text: string) => withNames(text, c.cards, local).map((x, k) => (x.card ? <b key={k}>{x.text}</b> : <Mana key={k} text={x.text} />));
  const listed = new Set(slots.filter((s) => s.deck === deck && (s.board === 'main' || s.board === 'commander')).map((s) => s.name));
  const h = found?.id === c.id ? found.how : null, before = h?.before.split('\n').filter(Boolean) ?? [];
  const go = (by: number) => { setI(i + by); body.current?.closest('.modal-body')?.scrollTo({ top: 0 }); };
  return (
    <Modal wide back={back} onClose={close} title={<>{endOf(c)}<small>{place?.name}</small></>}
      foot={combos.length > 1 && <div className="foot leaf"><button className="btn icon" disabled={!i} onClick={() => go(-1)} aria-label={t('comboPrev')}><ChevronLeft /></button><span role="status">{t('comboOf', { a: num(i + 1), b: num(combos.length) })}</span><button className="btn icon" disabled={i === combos.length - 1} onClick={() => go(1)} aria-label={t('comboNext')}><ChevronRight /></button></div>}>
      <div className="combo" ref={body}>
        <ul className="combo-cards" data-n={c.cards.length}>{c.cards.map((n, k) => { const x = infos.get(n); return <Part key={n} name={local(n)} x={x} art={x && art.get(x.o)} zones={h?.zones[k]} listed={listed.has(n)} eur={prices ? facts.get(n)?.eur ?? null : null} onAdd={() => void addCard(deck, size, n, local(n))} />; })}</ul>
        <div className="combo-how">
          {(c.needs.length > 0 || before.length > 0 || h?.mana) && <section><h3>{t('comboBefore')}</h3><ul className="dots">
            {c.needs.map((n) => <li key={n}>{t('comboAny')} <span lang="en"><Mana text={n} /></span></li>)}
            {h?.mana && <li>{t('comboMana')} <Mana text={h.mana} /></li>}
            {before.map((x) => <li key={x} lang="en">{say(x)}</li>)}</ul></section>}
          <section><h3>{t('comboSteps')}</h3>
            {!found || found.id !== c.id ? <p className="soft">{t('opening')}</p> : h ? <ol lang="en">{h.steps.split('\n').map((x, k) => <li key={k}><span>{say(x)}</span></li>)}</ol> : <p className="soft">{t('comboNoSteps')}</p>}
            {h && locale() !== 'en' && <p className="soft">{t('comboEnglish')}</p>}</section>
          <p><a className="btn" href={linkOf(c)} target="_blank" rel="noreferrer"><ExternalLink aria-hidden />{t('comboOpen')}</a></p>
        </div>
      </div>
    </Modal>
  );
}

const ZONES: Zone[] = ['B', 'H', 'G', 'E', 'L', 'C'];
function Part({ name, x, art, zones, listed, eur, onAdd }: { name: string; x?: Info; art?: { sid: string; img: boolean }; zones?: string; listed: boolean; eur: number | null; onAdd: () => void }) {
  const at = ZONES.filter((z) => zones?.includes(z));
  return (
    <li data-lack={!listed || undefined}>
      <button className="pic" disabled={!x} onClick={() => x && peek(x.o, x.p)} aria-label={name}><CardArt sid={art?.sid ?? ''} name={name} type={x?.localType ?? x?.type ?? ''} img={art?.img ?? false} /></button>
      <b>{name}</b>
      {/* Most cards may lie anywhere if all places are named. */}
      {at.length > 0 && at.length < 5 && <span className="soft">{at.map((z) => t(`zone_${z}`)).join(` ${t('or')} `)}</span>}
      {listed ? <span className="tag good">{t('comboListed')}</span> : <>
        <span className="tag warn">{[t('s_missing'), x && x.free > 0 ? t('inFolders') : eur !== null && t('fromPrice', { p: euro(eur) })].filter(Boolean).join(' · ')}</span>
        <button className="btn" onClick={onAdd}><Plus aria-hidden />{t('addToList')}</button></>}
    </li>
  );
}

/** The way there, with the number if there are several. */
export const comboLabel = (list: Combo[]) => (list.length === 1 ? t('comboShow') : t('comboShowN', { n: num(list.length) }));
