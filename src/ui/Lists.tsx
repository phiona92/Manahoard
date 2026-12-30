import { Printer, ShoppingCart } from 'lucide-react';
import { useCollection } from '../data/db.ts';
import { euro, num, t } from '../i18n.ts';
import { open, show, usePrefs } from '../store.ts';
import { copyText, errands, fetchCards, toBuy } from './deckActions.ts';
import { placeName } from './actions.ts';
import { printPull } from './print.ts';
import { DeckMark } from './Nav.tsx';
import { Page, PageTitle } from './Pages.tsx';
import { useFacts } from './useFacts.ts';

/** What to fetch from where, for one deck or for all. Ticking a card moves it into its deck. */
export function PullList({ deck }: { deck?: string }) {
  const { decks, places } = useCollection();
  const groups = errands(decks, places, deck);
  const names = useFacts(groups.flatMap((g) => g.items.map((i) => i.pull.stack.name ?? '')));
  if (!groups.length) return <p className="soft">{t('nothingToPull')}</p>;
  return <>{groups.map(({ place, items }) => (
    <section key={place.id} className="pull"><div className="pull-head"><h3>{place.kind === 'deck' && <DeckMark l={place} />}{placeName(place)}</h3>{items.length > 1 && <button className="link" onClick={() => void fetchCards(items, placeName(place))}>{t('allDone')}</button>}</div>
      <ul>{items.map((i) => { const s = i.pull.stack, label = names.get(s.name ?? '')?.local ?? s.name ?? '', to = places.get(i.deck)!; return (
        <li key={`${s.key} ${i.deck}`}><label className="check"><input type="checkbox" checked={false} onChange={() => void fetchCards([i], label)} /><span>{i.pull.qty > 1 && `${i.pull.qty}× `}{label}</span><em>{s.set.toUpperCase()} {s.lang.toUpperCase()}{s.finish !== 'nonfoil' && ' ✦'}</em>{!deck && <DeckMark l={to} />}</label></li>); })}</ul>
    </section>))}</>;
}

export function BuyList({ deck }: { deck?: string }) {
  const decks = useCollection((s) => s.decks);
  const prices = usePrefs((s) => s.prices);
  const buy = toBuy(decks, deck);
  const names = useFacts([...buy.keys()]);
  if (!buy.size) return deck ? null : <p className="soft">{t('nothingToBuy')}</p>;
  const sum = [...buy].reduce((n, [k, q]) => n + q * (names.get(k)?.eur ?? 0), 0);
  return (
    <section className="pull"><div className="pull-head"><h3><ShoppingCart aria-hidden />{t('buy')}</h3>{prices && sum > 0 && <span className="soft">{t('fromPrice', { p: euro(sum) })}</span>}</div>
      <ul>{[...buy].map(([k, q]) => { const x = names.get(k); return <li key={k} className="buy"><span>{q > 1 && `${num(q)}× `}{x?.local ?? k}</span>{prices && <em>{x?.eur != null ? euro(x.eur) : t('noPrice')}</em>}</li>; })}</ul>
      <button className="btn full" onClick={() => void copyText([...buy].map(([k, q]) => `${q} ${k}`).join('\n'), t('copied'))}>{t('copyCardmarket')}</button>
    </section>
  );
}

export function ListsPage() {
  const { decks, places } = useCollection();
  const some = decks.decks.size > 0 && [...decks.decks.values()].some((d) => d.rows.length);
  return (
    <Page>
      <PageTitle>{t('pullList')}</PageTitle>
      {some && <button className="btn print-it" onClick={() => void printPull(decks, places)}><Printer aria-hidden />{t('printIt')}</button>}
      {some ? <div className="two-cols"><section className="panel"><p className="soft">{t('pullHint')}</p><PullList /></section><section className="panel"><BuyList /></section></div>
        : <div className="empty"><p><b>{t('noLists')}</b></p><p>{t('noListsHint')}</p>{[...places.values()].filter((l) => l.kind === 'deck').slice(0, 3).map((l) => <button key={l.id} className="btn" onClick={() => show({ kind: 'place', id: l.id })}>{l.name}</button>)}<button className="btn primary" onClick={() => open({ type: 'location', kind: 'deck' })}>{t('newDeck')}</button></div>}
    </Page>
  );
}
