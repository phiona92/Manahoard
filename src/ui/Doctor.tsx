import { Plus, Sparkles, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { rows } from '../data/client.ts';
import type { Row } from '../data/catalog.ts';
import { commit, useCollection } from '../data/db.ts';
import { slot } from '../domain/decks.ts';
import type { Slot } from '../domain/decks.ts';
import { ROLES, TARGET, complete, count, suggest, themesOf } from '../domain/doctor.ts';
import type { Info, Role, Theme } from '../domain/doctor.ts';
import { num, t } from '../i18n.ts';
import { close, open, toast, usePrefs } from '../store.ts';
import { CardArt } from './CardArt.tsx';
import { Modal } from './controls.tsx';
import { addToList } from './deckActions.ts';
import { useInfos, usePool } from './usePool.ts';

export const themeName = (x: Theme) => x.label ?? x.tribe ?? t(`theme_${x.id}` as 'theme_spells');

/** Pictures and the user's language for some cards of the pool. */
export function useRows(cards: Info[]): Map<number, Row> {
  const prefer = usePrefs((s) => s.cards);
  const [map, set] = useState<Map<number, Row>>(new Map());
  const key = cards.map((c) => `${c.o}-${c.p}`).join();
  useEffect(() => { if (!key) return; let live = true; void rows(cards.map((c) => c.o), cards.map((c) => c.p), prefer).then((r) => { if (live) set((m) => new Map([...m, ...r.map((x) => [x.o, x] as const)])); }); return () => { live = false; };
    // `key` stands for the cards.
    // eslint-disable-next-line
  }, [key, prefer]);
  return map;
}

function useDeck(id: string) {
  const slots = useCollection((s) => s.slots);
  const list = useMemo(() => slots.filter((s) => s.deck === id), [slots, id]);
  const info = useInfos(list.map((s) => s.name));
  return useMemo(() => {
    const at = (l: Slot[]) => l.flatMap((s) => { const c = info.get(s.name); return c ? [{ c, qty: s.qty }] : []; });
    return { leaders: at(list.filter((s) => s.board === 'commander')).map((x) => x.c), main: at(list.filter((s) => s.board === 'main')), size: list.filter((s) => s.board === 'main' || s.board === 'commander').reduce((n, s) => n + s.qty, 0) };
  }, [list, info]);
}

/** How the deck is built, against the usual advice. */
export function DoctorPanel({ id }: { id: string }) {
  const { leaders, main } = useDeck(id);
  if (!leaders.length) return null;
  const have = count(main);
  return (
    <section className="panel"><h3>{t('doctor')}</h3>
      <ul className="roles">{ROLES.map((r) => { const low = have[r] < TARGET[r] * 0.8; return (
        <li key={r}><span>{t(`role_${r}`)}</span><span className="track" aria-hidden><i style={{ width: `${Math.min(100, (have[r] / TARGET[r]) * 100)}%` }} data-low={low || undefined} /></span><em>{t('roleOf', { a: num(have[r]), b: num(TARGET[r]) })}</em></li>); })}</ul>
      <p className="soft">{t('doctorNote')}</p>
      <button className="btn" onClick={() => open({ type: 'doctor', id })}><Sparkles />{t('suggestOwn')}</button></section>
  );
}

/** Cards from the user's own folders that would suit the deck. */
export function DoctorDialog({ id }: { id: string }) {
  const { leaders, main, size } = useDeck(id), pool = usePool();
  const place = useCollection((s) => s.places.get(id));
  const [only, setOnly] = useState<Role | 'theme' | null>(null);
  const [shown, setShown] = useState(24);
  const [busy, setBusy] = useState(false);
  const themes = useMemo(() => (pool ? themesOf(leaders, pool) : []), [leaders, pool]);
  const tips = useMemo(() => (pool && leaders.length ? suggest(main, leaders, pool) : []), [pool, leaders, main]);
  const hits = tips.filter((x) => !only || (only === 'theme' ? x.themes.length > 0 : x.roles.includes(only)));
  const page = hits.slice(0, shown), art = useRows(page.map((x) => x.c)), have = count(main), room = 100 - size;
  const fill = async () => {
    setBusy(true);
    const add = complete(main, leaders, pool!), old = new Map(useCollection.getState().slots.filter((s) => s.deck === id && s.board === 'main').map((s) => [s.name, s]));
    await commit('edit', place?.name ?? '', [], { slots: add.map((x) => slot(id, 'main', x.name, (old.get(x.name)?.qty ?? 0) + x.qty, old.get(x.name)?.pin)) });
    const n = add.reduce((k, x) => k + x.qty, 0);
    close();
    toast(n < room ? t('filledSome', { n: num(n), m: num(room - n) }) : t('filled', { n: num(n) }), true);
  };
  return (
    <Modal wide title={<>{t('suggestOwn')}<small>{place?.name}{themes.length > 0 && ` · ${themes.map(themeName).join(', ')}`}</small></>} onClose={close}>
      {room > 0 && pool && <div className="hint flat fill"><p>{t('fillText', { n: num(room) })}</p><button className="btn primary" disabled={busy || !tips.length} onClick={() => void fill()}><Wand2 />{t('fillIt')}</button></div>}
      <div className="wrap spaced">{([null, 'theme', ...ROLES] as const).map((r) => <button key={r ?? 'all'} className="btn chip" aria-pressed={only === r} onClick={() => { setOnly(r); setShown(24); }}>{r === null ? t('all') : r === 'theme' ? t('byTheme') : `${t(`role_${r}`)} ${have[r]}/${TARGET[r]}`}</button>)}</div>
      {!pool ? <p className="soft">{t('opening')}</p> : !hits.length ? <p className="soft">{t('noTips')}</p> : <ul className="hits own">
        {page.map((x) => { const r = art.get(x.c.o), name = x.c.local ?? x.c.name; return (
          <li key={x.c.o}><div><button className="pic" onClick={() => open({ type: 'card', o: x.c.o, p: x.c.p })} aria-label={name}><CardArt sid={r?.sid ?? ''} name={name} type="" size="thumb" img={r?.img ?? false} /></button>
            <span><b>{name}</b><span>{x.c.localType ?? x.c.type}</span><span className="wrap why">{[...x.themes.map(themeName), ...x.roles.map((y) => t(`role_${y}`))].slice(0, 3).map((y) => <span key={y} className="tag">{y}</span>)}</span></span>
            <span className="pair"><button className="btn icon" onClick={() => void addToList(id, x.c.name, name)} aria-label={`${name}: ${t('addToList')}`}><Plus /></button></span></div></li>); })}
      </ul>}
      {hits.length > shown && <button className="btn full spaced" onClick={() => setShown(shown + 24)}>{t('moreCards', { n: num(hits.length - shown) })}</button>}
    </Modal>
  );
}
