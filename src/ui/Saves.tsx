import { useMemo, useState } from 'react';
import { commit, useCollection } from '../data/db.ts';
import { slot } from '../domain/decks.ts';
import type { Slot } from '../domain/decks.ts';
import { SAVE, bringBack, changes, linesOf, saveOf, savesOf } from '../domain/saves.ts';
import type { Change, Save } from '../domain/saves.ts';
import { cardsText, num, t } from '../i18n.ts';
import { close, region, toast } from '../store.ts';
import { Modal } from './controls.tsx';
import { copyText } from './deckActions.ts';
import { useFacts } from './useFacts.ts';

const when = (iso: string) => new Date(iso).toLocaleString(region(), { dateStyle: 'medium', timeStyle: 'short' });
const size = (l: { 1: number; 2: string }[]) => l.reduce((n, x) => n + (x[2] === 'maybe' ? 0 : x[1]), 0);

/** Keeps how a deck looks, shows what has changed since, and brings it back. */
export function SavesDialog({ id }: { id: string }) {
  const { places, slots } = useCollection(), l = places.get(id);
  const list = useMemo(() => slots.filter((s) => s.deck === id), [slots, id]), saves = useMemo(() => savesOf(slots, id), [slots, id]);
  const [title, setTitle] = useState(''), [seen, setSeen] = useState<string | null>(null);
  const now = useMemo(() => linesOf(list), [list]), diff = (s: Save) => changes(s.lines, now), at = saves.find((s) => s.id === seen);
  const facts = useFacts(useMemo(() => (at ? [...diff(at).more, ...diff(at).less].map((c) => c.name) : []), [at, now]));
  if (!l) return null;
  const same = (s: Save) => { const d = diff(s); return !d.more.length && !d.less.length; };
  const keep = async () => { await commit('edit', l.name, [], { slots: [saveOf(id, title.trim(), list, new Date().toISOString())] }); setTitle(''); toast(t('saveDone'), true); };
  const back = async (s: Save) => {
    // What would be lost by this is put aside as well, unless it already is.
    const safe: Slot[] = saves.some(same) || !list.length ? [] : list;
    close();
    await commit('edit', l.name, [], { slots: [...bringBack(id, list, s.lines), ...(safe.length ? [saveOf(id, t('saveBefore'), safe, new Date().toISOString())] : [])] });
    toast(t('saveBack', { d: s.title || when(s.made) }), true);
  };
  const part = (title: string, cards: Change[]) => cards.length > 0 && <section className="pull"><div className="pull-head"><h3>{title}</h3></div><ul>{cards.map((c) => <li key={`${c.board} ${c.name}`} className="buy"><span>{c.qty > 1 && `${num(c.qty)}× `}{facts.get(c.name)?.local ?? c.name}</span>{c.board !== 'main' && <em>{t(c.board === 'side' ? 'sideboard' : c.board === 'maybe' ? 'maybeboard' : 'commanderCard')}</em>}</li>)}</ul></section>;
  if (at) { const d = diff(at); return (
    <Modal title={<>{at.title || when(at.made)}<small>{at.title && `${when(at.made)}, `}{cardsText(size(at.lines))}</small></>} back={() => setSeen(null)} onClose={close} foot={<div className="foot"><button className="btn" onClick={() => void copyText(at.lines.map(([n, q]) => `${q} ${n}`).join('\n'), t('copied'))}>{t('copyList')}</button><button className="btn primary" disabled={same(at)} onClick={() => void back(at)}>{t('saveUse')}</button></div>}>
      {same(at) ? <p className="soft">{t('saveSame')}</p> : <><p className="soft">{t('saveUseHint')}</p><div className="two-cols">{part(t('saveMore'), d.more)}{part(t('saveLess'), d.less)}</div></>}
      <button className="btn danger spaced" onClick={() => { setSeen(null); void commit('edit', l.name, [], { slots: [slot(SAVE + id, 'main', at.made, 0)] }).then(() => toast(t('saveGone'), true)); }}>{t('del')}</button>
    </Modal>); }
  return (
    <Modal title={<>{t('saves')}<small>{l.name}</small></>} onClose={close}>
      <p className="soft">{t('savesText')}</p>
      <form className="save-new" onSubmit={(e) => { e.preventDefault(); if (list.length) void keep(); }}><input className="text" value={title} maxLength={60} placeholder={t('saveName')} aria-label={t('saveName')} onChange={(e) => setTitle(e.target.value)} /><button className="btn primary" disabled={!list.length}>{t('saveNow')}</button></form>
      <ul className="cardlist">{saves.map((s) => { const d = diff(s), sum = (c: Change[]) => c.reduce((n, x) => n + x.qty, 0); return <li key={s.id}><button onClick={() => setSeen(s.id)}><span>{s.title || when(s.made)}{s.title && <small className="soft"> {when(s.made)}</small>}</span><em>{same(s) ? t('saveSameShort') : `+${num(sum(d.more))} −${num(sum(d.less))}`}</em></button></li>; })}</ul>
    </Modal>
  );
}
