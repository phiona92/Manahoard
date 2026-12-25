import { AlertTriangle, Check, Ellipsis, Hand, Plus, ScanLine } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useCollection } from '../data/db.ts';
import { GROUPS, checkCommander, curve, deckText, groupOf } from '../domain/decks.ts';
import type { DeckState, Facts, Issue, Row } from '../domain/decks.ts';
import { cardsText, euro, num, t } from '../i18n.ts';
import type { Key } from '../i18n.ts';
import type { Location } from '../domain/stock.ts';
import { open, show, usePrefs, useUi } from '../store.ts';
import { placeName } from './actions.ts';
import { copyText, listContents, toBuy } from './deckActions.ts';
import { DoctorPanel } from './Doctor.tsx';
import { DeckMark } from './Nav.tsx';
import { BuyList, PullList } from './Lists.tsx';
import { BackButton, Page } from './Pages.tsx';
import { useFactsOf } from './useFacts.ts';

const SHOWN = 8;

export function DeckHead({ l, st, phone, count, children }: { l: Location; st?: DeckState; phone: boolean; /** What the cards say about themselves. */ count: string; /** Buttons for the cards, on phones beside the switch. */ children?: ReactNode }) {
  const tab = useUi((s) => s.deckTab);
  const stock = useCollection((s) => s.stock);
  const inside = [...stock.values()].filter((s) => s.loc === l.id).reduce((n, s) => n + s.qty, 0);
  const hasList = !!st?.rows.length;
  const said = tab === 'cards' && phone ? count : `${hasList ? t('listOf', { n: num(st!.want) }) : t('noListYet')}, ${t('insideN', { n: cardsText(inside) })}`;
  const sides = <div className="switch" role="tablist" aria-label={l.name}>{(['list', 'cards'] as const).map((x) => <button key={x} role="tab" aria-selected={tab === x} onClick={() => useUi.setState({ deckTab: x, tile: null, pile: null, marks: null })}>{t(x === 'list' ? 'tabList' : 'tabCards')}</button>)}</div>;
  return (
    <header className="deck-head">
      {phone && <BackButton />}<DeckMark l={l} /><div className="heading"><h2 className="title">{l.name}</h2><p className="count">{said}</p></div>
      {!phone && sides}
      <button className="btn icon" onClick={() => open({ type: 'deckMenu', id: l.id })} aria-label={t('more')}><Ellipsis /></button>
      {phone && <div className="deck-sides">{sides}{children}</div>}
    </header>
  );
}

/** The list against reality: what is in the deck, what waits elsewhere, what is missing. */
export function DeckView({ l }: { l: Location }) {
  const { decks, places, slots, stock } = useCollection();
  const { prices } = usePrefs();
  const st = decks.decks.get(l.id);
  const rows = st?.rows ?? [];
  const { map: facts, ready } = useFactsOf([...rows.map((r) => r.slot.name), ...(st?.extra ?? []).map((x) => x.stack.name ?? '')]);
  const [full, setFull] = useState<string[]>([]);
  const inside = [...stock.values()].some((s) => s.loc === l.id && s.qty > 0);
  if (!st || !rows.length) return (
    <Page><div className="empty"><p><b>{t('noListYet')}</b></p><p>{t(inside ? 'listFromCardsHint' : 'listEmptyHint')}</p>
      <div className="wrap">{inside && <button className="btn primary" onClick={() => void listContents(l)}>{t('listFromCards')}</button>}<button className={inside ? 'btn' : 'btn primary'} onClick={() => open({ type: 'deckImport', id: l.id })}>{t('pasteList')}</button><button className="btn" onClick={() => open({ type: 'add', place: l.id, from: 'list' })}>{t('addCard')}</button></div></div></Page>);

  const main = rows.filter((r) => r.slot.board === 'main');
  const groups: { id: string; title: string; rows: Row[] }[] = [
    { id: 'commander', title: t('commanderCard'), rows: rows.filter((r) => r.slot.board === 'commander') },
    ...GROUPS.map((g) => ({ id: g, title: t(`g_${g}` as Key), rows: main.filter((r) => groupOf(facts.get(r.slot.name)?.type ?? '') === g) })),
    { id: 'side', title: t('sideboard'), rows: rows.filter((r) => r.slot.board === 'side') },
    { id: 'maybe', title: t('maybeboard'), rows: rows.filter((r) => r.slot.board === 'maybe') },
  ].filter((g) => g.rows.length);
  const list = slots.filter((s) => s.deck === l.id);
  // A deck of sixty is no unfinished Commander deck.
  const commander = !l.loose && (st.want >= 80 || list.some((s) => s.board === 'commander'));
  const issues = !commander || !ready ? [] : checkCommander(list, facts);
  const changers = list.filter((s) => (s.board === 'main' || s.board === 'commander') && facts.get(s.name)?.gc).length;
  const bars = curve(list, facts), top = Math.max(1, ...bars);
  const tokens = [...new Map(list.filter((s) => s.board !== 'maybe').flatMap((s) => facts.get(s.name)?.tokens ?? []).map((x) => [`${x.name} ${x.pt}`, x])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const value = list.filter((s) => s.board !== 'maybe').reduce((n, s) => n + s.qty * (facts.get(s.name)?.eur ?? 0), 0);
  const buying = toBuy(decks, l.id).size > 0;
  return (
    <Page className="deck">
      <div className="deck-main">
        <section className="panel" aria-label={t('stateOf')}>
          <div className="state-head"><h3>{t('inDeckOf', { a: num(st.here), b: num(st.want - st.basic) })}</h3>{st.want - st.basic > st.here && <span className="soft">{t('stillMissing', { n: num(st.want - st.basic - st.here) })}</span>}</div>
          <div className="meter" aria-hidden>{(['here', 'free', 'busy', 'missing'] as const).map((k) => st[k] > 0 && <span key={k} data-k={k} style={{ flexGrow: st[k] }} />)}</div>
          <ul className="legend">{(['here', 'free', 'busy', 'missing'] as const).map((k) => st[k] > 0 && <li key={k}><i data-k={k} />{num(st[k])} {t(`s_${k}`)}</li>)}{st.basic > 0 && <li>{t('basicsAside', { n: num(st.basic) })}</li>}</ul>
        </section>
        <div className="groups">{groups.map((g) => { const open_ = full.includes(g.id) || g.rows.length <= SHOWN + 2, shown = open_ ? g.rows : g.rows.slice(0, SHOWN); return (
          <section key={g.id} className="panel group-box"><div className="group-head"><h3>{g.title}</h3><span>{num(g.rows.reduce((n, r) => n + r.slot.qty, 0))}</span></div>
            <ul>{shown.map((r) => <li key={r.slot.id}><button onClick={() => open({ type: 'slot', id: r.slot.id })}><span>{r.slot.qty > 1 && `${r.slot.qty}× `}{facts.get(r.slot.name)?.local ?? r.slot.name}</span><Status r={r} places={places} /></button></li>)}</ul>
            {!open_ && <button className="link" onClick={() => setFull([...full, g.id])}>{t('moreCards', { n: num(g.rows.length - SHOWN) })}</button>}
          </section>); })}
          {st.extra.length > 0 && <section className="panel group-box"><div className="group-head"><h3>{t('notOnList')}</h3><span>{num(st.extra.reduce((n, x) => n + x.qty, 0))}</span></div>
            <ul>{st.extra.map((x) => <li key={x.stack.key} className="plain"><span>{x.qty > 1 && `${x.qty}× `}{facts.get(x.stack.name ?? '')?.local ?? x.stack.name}</span></li>)}</ul><button className="link" onClick={() => void listContents(l, st.extra)}>{t('putOnList')}</button></section>}
        </div>
        <button className="btn" onClick={() => open({ type: 'add', place: l.id, from: 'list' })}><Plus />{t('addToList')}</button>
      </div>
      <aside className="deck-side">
        {(st.free > 0 || buying) && <section className="panel"><h3>{t('pullList')}</h3>{st.free > 0 && <PullList deck={l.id} />}<BuyList deck={l.id} /></section>}
        {commander && <DoctorPanel id={l.id} />}
        {commander && ready && <section className="panel"><h3>{t('commanderRules')}</h3>{issues.length ? <ul className="issues">{issues.map((i) => <li key={i.kind}><AlertTriangle aria-hidden /><span>{say(i, facts)}</span></li>)}</ul> : <p className="fine"><Check aria-hidden />{t('rulesFine')}</p>}<p className="soft">{t('changers', { n: num(changers) })}</p></section>}
        <section className="panel"><h3>{t('manaCurve')}</h3><div className="curve" role="img" aria-label={`${t('manaCurve')}: ${bars.map((n, i) => `${LABELS[i]}: ${n}`).join(', ')}`}>{bars.map((n, i) => <div key={i}><span>{n}</span><i style={{ height: `${Math.round((n / top) * 72)}px`, background: l.color }} /><em>{LABELS[i]}</em></div>)}</div>{prices && value > 0 && <p className="soft">{t('cheapest', { p: euro(value) })}</p>}</section>
        {tokens.length > 0 && <section className="panel"><h3>{t('tokensOf')}</h3><div className="wrap">{tokens.map((x) => <span key={x.name + x.pt} className="tag">{x.name}{x.pt && ` ${x.pt}`}</span>)}</div></section>}
        <button className="btn full" onClick={() => show({ kind: 'scan', check: l.id })}><ScanLine />{t('checkDeck')}</button>
        <button className="btn full" disabled={main.length < 7} onClick={() => open({ type: 'hand', id: l.id })}><Hand />{t('testHand')}</button>
        <button className="btn full" onClick={() => open({ type: 'handoff', id: l.id })}>{t('toOverboard')}</button>
        <button className="btn full" onClick={() => void copyText(deckText(list), t('copied'))}>{t('copyList')}</button>
      </aside>
    </Page>
  );
}
const LABELS = ['0–1', '2', '3', '4', '5', '6+'];

function say(i: Issue, facts: Map<string, Facts>): ReactNode {
  if (i.kind === 'count') return t('i_count', { n: num(i.n) });
  if (i.kind === 'noCommander') return t('i_noCommander');
  const names = i.names.map((n) => facts.get(n)?.local ?? n);
  return <>{t(`i_${i.kind}`)}: <b>{names.slice(0, 6).join(', ')}{names.length > 6 && ` +${names.length - 6}`}</b></>;
}

export function Status({ r, places }: { r: Row; places: Map<string, Location> }) {
  const { slot: s } = r;
  if (s.board === 'maybe') return null;
  if (r.here + r.basic >= s.qty) return <span className="state" data-k="here">{r.basic === s.qty ? t('s_basic') : t('s_here')}</span>;
  const part = r.here > 0 ? `${r.here}/${s.qty} ` : '';
  if (r.missing) return <span className="state" data-k="missing">{part || ''}{t('s_missing')}</span>;
  if (r.busy.length) return <span className="state" data-k="busy">{part}{t('inPlace', { p: placeName(places.get(r.busy[0]!.loc)) })}</span>;
  return <span className="state" data-k="free">{part}{placeName(places.get(r.pulls[0]!.stack.loc))}{new Set(r.pulls.map((p) => p.stack.loc)).size > 1 && ' +'}</span>;
}
