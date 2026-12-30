import { ArrowLeftRight, Check, Copy, CopyPlus, Ellipsis, ListChecks, Plus, Printer, ScanLine, Sparkles, Swords, X } from 'lucide-react';
import { useCollection } from '../data/db.ts';
import { deckText, formatOf, nameOf, slotId } from '../domain/decks.ts';
import type { DeckState, Row } from '../domain/decks.ts';
import { upgradeOf } from '../domain/upgrade.ts';
import { cardsText, many, num, t } from '../i18n.ts';
import type { Location } from '../domain/stock.ts';
import { open, show, useUi } from '../store.ts';
import { placeName } from './actions.ts';
import { copyWithPlan, copyText, listContents, toBuy } from './deckActions.ts';
import { useRules } from './DeckCheck.tsx';
import { DeckBar, DeckCards } from './DeckCards.tsx';
import type { DeckShown } from './deckSearch.ts';
import { DeckMark } from './Nav.tsx';
import { BuyList, PullList } from './Lists.tsx';
import { BackButton, Page } from './Pages.tsx';
import { printPull } from './print.ts';
import { useFacts } from './useFacts.ts';

export function DeckHead({ l, st, phone, found }: { l: Location; st?: DeckState; phone: boolean; /** What a search has found. */ found: DeckShown['found'] }) {
  const tab = useUi((s) => s.deckTab);
  const stock = useCollection((s) => s.stock);
  const inside = [...stock.values()].filter((s) => s.loc === l.id).reduce((n, s) => n + s.qty, 0);
  const hasList = !!st?.rows.length;
  const alerts = useRules(l).issues?.length ?? 0;
  const said = found && tab === 'list' ? t('deckHits', { n: num(found.n), m: num(found.of) }) : `${hasList ? t('listOf', { n: num(st!.want) }) : t('noListYet')}, ${t('insideN', { n: cardsText(inside) })}`;
  const picking = useUi((s) => !!s.picks), pick = tab === 'list' && (hasList || inside > 0) && <button className={phone ? 'btn icon' : 'btn pill'} aria-pressed={picking} aria-label={t('markIt')} onClick={() => useUi.setState({ picks: picking ? null : [] })}><ListChecks aria-hidden />{!phone && t('markIt')}</button>;
  const sides = <div className="switch" role="tablist" aria-label={l.name}>{(['list', 'check'] as const).map((x) => <button key={x} role="tab" aria-selected={tab === x} onClick={() => useUi.setState({ deckTab: x, tile: null, pile: null, marks: null, picks: null })}>{t(x === 'list' ? 'tabList' : 'tabCheck')}{x === 'check' && alerts > 0 && <em className="alerts" aria-label={t('checkAlert', { n: num(alerts) })}>{num(alerts)}</em>}</button>)}</div>;
  return (
    <header className="deck-head">
      {phone && <BackButton />}<DeckMark l={l} /><div className="heading"><h2 className="title">{l.name}</h2><p className="count" role="status">{said}</p></div>
      {!phone && <>{pick}{sides}</>}
      <button className="btn icon" onClick={() => open({ type: 'deckMenu', id: l.id })} aria-label={t('more')}><Ellipsis /></button>
      {phone && <div className="deck-sides">{sides}{pick}</div>}
    </header>
  );
}

const NONE: ReadonlySet<string> = new Set();
/** The list against reality: what is in the deck, what waits elsewhere, what is missing. Without a list, simply what lies in it. */
export function DeckView({ l, shown: { rows, extra, found } }: { l: Location; shown: DeckShown }) {
  const { decks, places, slots, stock } = useCollection();
  const st = decks.decks.get(l.id), hasList = !!st?.rows.length;
  const facts = useFacts([...rows.map((r) => r.slot.name), ...extra.map((x) => nameOf(x.stack))]);
  const inside = [...stock.values()].some((s) => s.loc === l.id && s.qty > 0);
  const make = <div className="wrap">{inside && <button className="btn primary" onClick={() => void listContents(l)}>{t('listFromCards')}</button>}<button className={inside ? 'btn' : 'btn primary'} onClick={() => open({ type: 'deckImport', id: l.id })}>{t('pasteList')}</button>{!inside && <button className="btn" onClick={() => open({ type: 'add', place: l.id, from: 'list' })}>{t('addCard')}</button>}</div>;
  if (!st || (!hasList && !inside)) return <Page><div className="empty"><p><b>{t('noListYet')}</b></p><p>{t('listEmptyHint')}</p>{make}</div></Page>;
  const nothing = found && !found.n && <div className="empty"><p><b>{t('none')}</b></p><p>{t('noneHint')}</p></div>;
  if (!hasList) return (
    <Page className="deck">
      <div className="deck-main">
        {!found && <div className="hint flat fill"><p>{t('listFromCardsHint')}</p>{make}</div>}
        <DeckBar />
        {nothing || <DeckCards rows={rows} facts={facts} places={places} leaving={NONE} />}
        <button className="btn" onClick={() => open({ type: 'add', place: l.id })}><Plus />{t('addCards')}</button>
      </div>
      <aside className="deck-side">
        <button className="btn full" onClick={() => show({ kind: 'scan', check: l.id })}><ScanLine />{t('checkDeck')}</button>
        <button className="btn full" onClick={() => open({ type: 'handoff', id: l.id })}><Swords />{t('toOverboard')}</button>
      </aside>
    </Page>);

  const list = slots.filter((s) => s.deck === l.id);
  const size = list.filter((s) => s.board === 'main' || s.board === 'commander').reduce((n, s) => n + s.qty, 0), short = formatOf(l, list) === 'commander' && list.some((s) => s.board === 'commander') ? 100 - size : 0;
  const plan = upgradeOf(slots, l.id), leaving = new Set(plan.outs.map((s) => `${s.board} ${s.name}`)), sum = (x: { qty: number }[]) => num(x.reduce((n, y) => n + y.qty, 0));
  const buying = toBuy(decks, l.id).size > 0, done = !short && st.here >= st.want - st.basic;
  return (
    <Page className="deck">
      <div className="deck-main">
        {!found && l.note && <p className="deck-note">{l.note}</p>}
        {!found && done && <p className="fine deck-done"><Check aria-hidden />{t('deckComplete', { n: num(st.want - st.basic) })}{st.basic > 0 && <span className="soft">{t('basicsAside', { n: num(st.basic) })}</span>}</p>}
        {!found && !done && <section className="panel" aria-label={t('stateOf')}>
          <div className="state-head"><h3>{t('inDeckOf', { a: num(st.here), b: num(st.want - st.basic) })}</h3>{st.want - st.basic > st.here && <span className="soft">{t('stillMissing', { n: num(st.want - st.basic - st.here) })}</span>}</div>
          <div className="meter" aria-hidden>{(['here', 'free', 'busy', 'missing'] as const).map((k) => st[k] > 0 && <span key={k} data-k={k} style={{ flexGrow: st[k] }} />)}</div>
          <ul className="legend">{(['here', 'free', 'busy', 'missing'] as const).map((k) => st[k] > 0 && <li key={k}><i data-k={k} />{num(st[k])} {t(`s_${k}`)}</li>)}{st.basic > 0 && <li>{t('basicsAside', { n: num(st.basic) })}</li>}</ul>
          {short !== 0 && <div className="hint flat fill"><p>{many(short > 0 ? 'tooFew' : 'tooMany', Math.abs(short))}</p><button className="btn primary" onClick={() => open({ type: 'doctor', id: l.id, out: short < 0 })}><Sparkles />{t(short > 0 ? 'findCards' : 'cutCards')}</button></div>}
        </section>}
        {!found && plan.ins.length + plan.outs.length > 0 && <div className="hint flat fill"><p>{t('upWaits', { a: sum(plan.ins), b: sum(plan.outs) })}</p><button className="btn primary" onClick={() => open({ type: 'upgrade', id: l.id })}><ArrowLeftRight />{t('upSee')}</button></div>}
        <DeckBar />
        {nothing || <DeckCards rows={rows} facts={facts} places={places} leaving={leaving} />}
        {extra.length > 0 && <section className="panel group-box"><div className="group-head"><h3>{t('notOnList')}</h3><span>{num(extra.reduce((n, x) => n + x.qty, 0))}</span></div>
            <ul>{extra.map((x) => { const name = nameOf(x.stack), label = facts.get(name)?.local ?? name; return <li key={x.stack.key} className="with-drop"><button onClick={() => open({ type: 'slot', id: slotId(l.id, 'main', name) })}><span>{x.qty > 1 && `${x.qty}× `}{label}{decks.planned.has(x.stack.key) && <em>{t('wantedBy', { d: decks.planned.get(x.stack.key)!.map((y) => placeName(places.get(y.deck))).join(', ') })}</em>}</span></button><button className="drop" onClick={() => open({ type: 'takeOut', id: l.id, extra: [x.stack.key], label })} aria-label={`${label}: ${t('takeOut')}`} title={t('takeOut')}><X aria-hidden /></button></li>; })}</ul>{extra.some((x) => x.stack.name) && <button className="link" onClick={() => void listContents(l, extra)}>{t('putOnList')}</button>}<button className="link" onClick={() => open({ type: 'takeOut', id: l.id, extra: extra.map((x) => x.stack.key) })}>{t('takeOut')}</button></section>}
        <button className="btn" onClick={() => open({ type: 'add', place: l.id, from: 'list' })}><Plus />{t('addToList')}</button>
      </div>
      <aside className="deck-side">
        {(st.free > 0 || buying) && <section className="panel"><div className="pull-head"><h3>{t('pullList')}</h3><button className="btn icon" onClick={() => void printPull(decks, places, l.id)} aria-label={t('printIt')} title={t('printIt')}><Printer aria-hidden /></button></div>{st.free > 0 && <PullList deck={l.id} />}<BuyList deck={l.id} /></section>}
        <button className="btn full" onClick={() => show({ kind: 'scan', check: l.id })}><ScanLine />{t('checkDeck')}</button>
        <button className="btn full" onClick={() => open({ type: 'upgrade', id: l.id })}><ArrowLeftRight />{t('upPlan')}</button>
        <button className="btn full" onClick={() => open({ type: 'handoff', id: l.id })}><Swords />{t('toOverboard')}</button>
        <button className="btn full" onClick={() => void copyText(deckText(list), t('copied'))}><Copy />{t('copyList')}</button>
        <button className="btn full" onClick={() => void copyWithPlan(l)}><CopyPlus />{t('copyWithPlan')}</button>
      </aside>
    </Page>
  );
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
