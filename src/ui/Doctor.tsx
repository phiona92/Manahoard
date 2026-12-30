import { Minus, Plus, Scissors, Sparkles, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { rows } from '../data/client.ts';
import type { Row } from '../data/catalog.ts';
import { commit, useCollection } from '../data/db.ts';
import { bracketOf, deniesLands, givesTurns, guard } from '../domain/bracket.ts';
import type { Aim } from '../domain/bracket.ts';
import { pairsIn } from '../domain/combos.ts';
import { isBasic, roleOfTag, slot } from '../domain/decks.ts';
import type { Slot } from '../domain/decks.ts';
import { ROLES, TARGET, complete, count, cuts, suggest, themesOf } from '../domain/doctor.ts';
import type { Info, Reason, Role, Theme } from '../domain/doctor.ts';
import type { Location } from '../domain/stock.ts';
import { many, num, t } from '../i18n.ts';
import type { Key } from '../i18n.ts';
import { close, open, peek, toast, usePrefs } from '../store.ts';
import { CardArt } from './CardArt.tsx';
import { useBook, useCombos } from './Combos.tsx';
import { AimSelect } from './DeckCheck.tsx';
import { Modal } from './controls.tsx';
import { addToList, setBoard, setQty } from './deckActions.ts';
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

export function useDeck(id: string) {
  const slots = useCollection((s) => s.slots);
  const list = useMemo(() => slots.filter((s) => s.deck === id), [slots, id]);
  const info = useInfos(list.map((s) => s.name));
  return useMemo(() => {
    const at = (l: Slot[]) => l.flatMap((s) => { const c = info.get(s.name); return c ? [{ c, qty: s.qty, as: roleOfTag(s.tag) }] : []; });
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
      <div className="wrap"><button className="btn" onClick={() => open({ type: 'doctor', id })}><Sparkles />{t('findCards')}</button><button className="btn" onClick={() => open({ type: 'doctor', id, out: true })}><Scissors />{t('cutCards')}</button></div></section>
  );
}

/** Cards from the user's own folders that would suit the deck, and cards it could do without. */
export function DoctorDialog({ id, out }: { id: string; out?: boolean }) {
  const deck = useDeck(id), { leaders, size } = deck, pool = usePool();
  const place = useCollection((s) => s.places.get(id));
  const [tab, setTab] = useState<'in' | 'out'>(out ? 'out' : 'in');
  const themes = useMemo(() => (pool ? themesOf(leaders, pool) : []), [leaders, pool]), room = 100 - size;
  return (
    <Modal wide title={<>{t('doctor')}<small>{place?.name}{themes.length > 0 && ` · ${themes.map(themeName).join(', ')}`}</small></>} onClose={close}>
      <div className="doctor-top"><div className="switch" role="tablist" aria-label={t('doctor')}>{(['in', 'out'] as const).map((x) => <button key={x} role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>{x === 'in' ? <Plus aria-hidden /> : <Minus aria-hidden />}{t(x === 'in' ? 'inTab' : 'outTab')}</button>)}</div>
        <p role="status" className={room < 0 ? 'tag bad' : room ? 'tag warn' : 'tag good'}>{room < 0 ? many('tooMany', -room) : room ? many('tooFew', room) : t('justRight')}</p></div>
      {!pool ? <p className="soft">{t('opening')}</p> : tab === 'in' ? <In l={place!} deck={deck} pool={pool} onFull={() => setTab('out')} /> : <Out id={id} deck={deck} pool={pool} />}
    </Modal>
  );
}
type Deck = ReturnType<typeof useDeck>;

/** Keeps proposals within the bracket the deck is meant for. Without such a wish, filling it up at least leaves it where it is. */
function useGuard(l: Location, { leaders, main }: Deck) {
  const book = useBook(), { whole } = useCombos(l.id), pairs = useMemo(() => (book && typeof book === 'object' ? pairsIn(book) : null), [book]);
  return useMemo(() => {
    const cards = [...leaders, ...main.map((x) => x.c)], now = bracketOf(cards.map((c) => ({ name: c.name, gc: c.gc, denies: deniesLands(c.text), turns: givesTurns(c.text) })), whole).least;
    const make = (n: number) => () => (n < 5 ? guard(Math.max(2, n) as Aim, cards, pairs) : undefined);
    return { tips: make(l.bracket || 5), fill: make(l.bracket || now), waits: !book };
  }, [leaders, main, whole, pairs, l.bracket, book]);
}
function In({ l, deck, pool, onFull }: { l: Location; deck: Deck; pool: Info[]; onFull: () => void }) {
  const { leaders, main, size } = deck, { id, name } = l, keep = useGuard(l, deck);
  const [only, setOnly] = useState<Role | 'theme' | null>(null);
  const [shown, setShown] = useState(24);
  const [busy, setBusy] = useState(false);
  const tips = useMemo(() => { const g = keep.tips(); return leaders.length ? suggest(main, leaders, pool).filter((x) => !g || g.ok(x.c)) : []; }, [pool, leaders, main, keep]);
  const hits = tips.filter((x) => !only || (only === 'theme' ? x.themes.length > 0 : x.roles.includes(only)));
  const page = hits.slice(0, shown), art = useRows(page.map((x) => x.c)), have = count(main), room = 100 - size;
  const fill = async () => {
    setBusy(true);
    const add = complete(main, leaders, pool, { room, guard: keep.fill() }), old = new Map(useCollection.getState().slots.filter((s) => s.deck === id && s.board === 'main').map((s) => [s.name, s]));
    await commit('edit', name, [], { slots: add.map((x) => slot(id, 'main', x.name, (old.get(x.name)?.qty ?? 0) + x.qty, old.get(x.name)?.pin)) });
    const n = add.reduce((k, x) => k + x.qty, 0);
    close();
    toast(n < room ? t('filledSome', { n: num(n), m: num(room - n) }) : t('filled', { n: num(n) }), true);
  };
  return <>
    {room > 0 ? <div className="hint flat fill"><p>{many('fillText', room)} <AimSelect l={l} /></p><button className="btn primary" disabled={busy || !tips.length || keep.waits} onClick={() => void fill()}><Wand2 />{t('fillIt')}</button></div>
      : <div className="hint flat fill"><p>{t('deckFull')}</p><button className="btn" onClick={onFull}><Scissors />{t('cutCards')}</button></div>}
    <div className="wrap spaced">{([null, 'theme', ...ROLES] as const).map((r) => <button key={r ?? 'all'} className="btn chip" aria-pressed={only === r} onClick={() => { setOnly(r); setShown(24); }}>{r === null ? t('all') : r === 'theme' ? t('byTheme') : `${t(`role_${r}`)} ${have[r]}/${TARGET[r]}`}</button>)}</div>
    {!hits.length ? <p className="soft">{t('noTips')}</p> : <ul className="hits own">{page.map((x) => <Entry key={x.c.o} c={x.c} art={art.get(x.c.o)} tags={[...(x.c.gc ? ['Game Changer'] : []), ...x.themes.map(themeName), ...x.roles.map((y) => t(`role_${y}`))]}
      act={{ label: t('addToList'), icon: <Plus />, go: (n) => void addToList(id, x.c.name, n).then(() => toast(t('onListNow', { c: n }), true)) }} />)}</ul>}
    {hits.length > shown && <button className="btn full spaced" onClick={() => setShown(shown + 24)}>{t('moreCards', { n: num(hits.length - shown) })}</button>}
  </>;
}

const because = (r: Reason) => ('role' in r ? t('r_much', { r: t(`role_${r.role}`) }) : t(`r_${r.why}` as Key));
/** Taking apart a combo is a decision of its own, so its cards are never proposed. */
function Out({ id, deck: { leaders, main }, pool }: { id: string; deck: Deck; pool: Info[] }) {
  const [shown, setShown] = useState(24);
  const { whole } = useCombos(id), keep = useMemo(() => new Set(whole.flatMap((c) => c.cards)), [whole]);
  const list = useMemo(() => cuts(main, leaders, pool, keep), [main, leaders, pool, keep]), page = list.slice(0, shown), art = useRows(page.map((x) => x.c));
  const take = async (c: Info, name: string) => {
    const s = useCollection.getState().slots.find((x) => x.deck === id && x.board === 'main' && x.name === c.name);
    if (!s) return;
    // Nobody ponders over a basic land later on.
    if (isBasic(s.name)) await setQty(s, s.qty - 1, name); else await setBoard(s, 'maybe', name);
    toast(t(isBasic(s.name) ? 'cutBasic' : 'cutDone', { c: name }), true);
  };
  if (!list.length) return <p className="soft spaced">{t('noCuts')}</p>;
  return <>
    <p className="soft spaced">{t('cutText')}</p>
    <ul className="hits own">{page.map((x) => <Entry key={x.c.o} c={x.c} art={art.get(x.c.o)} tags={x.reasons.map(because)} act={{ label: t('cutIt'), icon: <Minus />, go: (n) => void take(x.c, n) }} />)}</ul>
    {list.length > shown && <button className="btn full spaced" onClick={() => setShown(shown + 24)}>{t('moreCards', { n: num(list.length - shown) })}</button>}
  </>;
}

/** A card, why it is here, and one thing to do with it. */
export function Entry({ c, art, tags, all, more, act }: { c: Info; art?: Row; tags: string[]; /** Not just the first three. */ all?: boolean; /** Something below them. */ more?: ReactNode; act?: { label: string; icon: ReactNode; go: (name: string) => void } }) {
  const name = c.local ?? c.name;
  return (
    <li><div><button className="pic" onClick={() => peek(c.o, c.p)} aria-label={name}><CardArt sid={art?.sid ?? ''} name={name} type="" size="thumb" img={art?.img ?? false} /></button>
      <span><b>{name}</b><span>{c.localType ?? c.type}</span><span className="wrap why">{(all ? tags : tags.slice(0, 3)).map((y) => <span key={y} className="tag">{y}</span>)}</span>{more}</span>
      {act && <span className="pair"><button className="btn icon" onClick={() => act.go(name)} aria-label={`${name}: ${act.label}`} title={act.label}>{act.icon}</button></span>}</div></li>);
}
