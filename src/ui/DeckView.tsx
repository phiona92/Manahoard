import { Copy, Ellipsis, Plus, ScanLine, Sparkles, Swords } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useCollection } from '../data/db.ts';
import { GROUPS, deckText, formatOf, groupOf } from '../domain/decks.ts';
import type { DeckState, Row } from '../domain/decks.ts';
import { cardsText, many, num, t } from '../i18n.ts';
import type { Key } from '../i18n.ts';
import type { Location } from '../domain/stock.ts';
import { open, show, useUi } from '../store.ts';
import { openCard, placeName } from './actions.ts';
import { copyText, listContents, toBuy } from './deckActions.ts';
import { useRules } from './DeckCheck.tsx';
import { DeckMark } from './Nav.tsx';
import { BuyList, PullList } from './Lists.tsx';
import { BackButton, Page } from './Pages.tsx';
import { useFacts } from './useFacts.ts';

const SHOWN = 8;

export function DeckHead({ l, st, phone, count, children }: { l: Location; st?: DeckState; phone: boolean; /** What the cards say about themselves. */ count: string; /** Buttons for the cards, on phones beside the switch. */ children?: ReactNode }) {
  const tab = useUi((s) => s.deckTab);
  const stock = useCollection((s) => s.stock);
  const inside = [...stock.values()].filter((s) => s.loc === l.id).reduce((n, s) => n + s.qty, 0);
  const hasList = !!st?.rows.length;
  const alerts = useRules(l).issues?.length ?? 0;
  const said = tab === 'cards' && phone ? count : `${hasList ? t('listOf', { n: num(st!.want) }) : t('noListYet')}, ${t('insideN', { n: cardsText(inside) })}`;
  const sides = <div className="switch" role="tablist" aria-label={l.name}>{(['list', 'check', 'cards'] as const).map((x) => <button key={x} role="tab" aria-selected={tab === x} onClick={() => useUi.setState({ deckTab: x, tile: null, pile: null, marks: null })}>{t(x === 'list' ? 'tabList' : x === 'check' ? 'tabCheck' : 'tabCards')}{x === 'check' && alerts > 0 && <em className="alerts" aria-label={t('checkAlert', { n: num(alerts) })}>{num(alerts)}</em>}</button>)}</div>;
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
  const st = decks.decks.get(l.id);
  const rows = st?.rows ?? [];
  const facts = useFacts([...rows.map((r) => r.slot.name), ...(st?.extra ?? []).map((x) => x.stack.name ?? '')]);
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
  const size = list.filter((s) => s.board === 'main' || s.board === 'commander').reduce((n, s) => n + s.qty, 0), short = formatOf(l, list) === 'commander' && list.some((s) => s.board === 'commander') ? 100 - size : 0;
  const buying = toBuy(decks, l.id).size > 0;
  return (
    <Page className="deck">
      <div className="deck-main">
        <section className="panel" aria-label={t('stateOf')}>
          <div className="state-head"><h3>{t('inDeckOf', { a: num(st.here), b: num(st.want - st.basic) })}</h3>{st.want - st.basic > st.here && <span className="soft">{t('stillMissing', { n: num(st.want - st.basic - st.here) })}</span>}</div>
          <div className="meter" aria-hidden>{(['here', 'free', 'busy', 'missing'] as const).map((k) => st[k] > 0 && <span key={k} data-k={k} style={{ flexGrow: st[k] }} />)}</div>
          <ul className="legend">{(['here', 'free', 'busy', 'missing'] as const).map((k) => st[k] > 0 && <li key={k}><i data-k={k} />{num(st[k])} {t(`s_${k}`)}</li>)}{st.basic > 0 && <li>{t('basicsAside', { n: num(st.basic) })}</li>}</ul>
          {short !== 0 && <div className="hint flat fill"><p>{many(short > 0 ? 'tooFew' : 'tooMany', Math.abs(short))}</p><button className="btn primary" onClick={() => open({ type: 'doctor', id: l.id, out: short < 0 })}><Sparkles />{t(short > 0 ? 'findCards' : 'cutCards')}</button></div>}
        </section>
        <div className="groups">{groups.map((g) => { const open_ = full.includes(g.id) || g.rows.length <= SHOWN + 2, shown = open_ ? g.rows : g.rows.slice(0, SHOWN); return (
          <section key={g.id} className="panel group-box"><div className="group-head"><h3>{g.title}</h3><span>{num(g.rows.reduce((n, r) => n + r.slot.qty, 0))}</span></div>
            <ul>{shown.map((r) => <li key={r.slot.id}><button onClick={() => open({ type: 'slot', id: r.slot.id })}><span>{r.slot.qty > 1 && `${r.slot.qty}× `}{facts.get(r.slot.name)?.local ?? r.slot.name}</span><Status r={r} places={places} /></button></li>)}</ul>
            {!open_ && <button className="link" onClick={() => setFull([...full, g.id])}>{t('moreCards', { n: num(g.rows.length - SHOWN) })}</button>}
          </section>); })}
          {st.extra.length > 0 && <section className="panel group-box"><div className="group-head"><h3>{t('notOnList')}</h3><span>{num(st.extra.reduce((n, x) => n + x.qty, 0))}</span></div>
            <ul>{st.extra.map((x) => <li key={x.stack.key}><button onClick={() => void openCard(x.stack)}><span>{x.qty > 1 && `${x.qty}× `}{facts.get(x.stack.name ?? '')?.local ?? x.stack.name}</span></button></li>)}</ul><button className="link" onClick={() => void listContents(l, st.extra)}>{t('putOnList')}</button></section>}
        </div>
        <button className="btn" onClick={() => open({ type: 'add', place: l.id, from: 'list' })}><Plus />{t('addToList')}</button>
      </div>
      <aside className="deck-side">
        {(st.free > 0 || buying) && <section className="panel"><h3>{t('pullList')}</h3>{st.free > 0 && <PullList deck={l.id} />}<BuyList deck={l.id} /></section>}
        <button className="btn full" onClick={() => show({ kind: 'scan', check: l.id })}><ScanLine />{t('checkDeck')}</button>
        <button className="btn full" onClick={() => open({ type: 'handoff', id: l.id })}><Swords />{t('toOverboard')}</button>
        <button className="btn full" onClick={() => void copyText(deckText(list), t('copied'))}><Copy />{t('copyList')}</button>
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
