import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { lines, useCatalog } from '../data/client.ts';
import type { Line } from '../data/catalog.ts';
import { useCollection } from '../data/db.ts';
import { RARITIES } from '../data/schema.ts';
import { groupOf, isBasic } from '../domain/decks.ts';
import { inEuro } from '../domain/stock.ts';
import { cardsText, euro, num, t } from '../i18n.ts';
import type { Key } from '../i18n.ts';
import { open, usePrefs } from '../store.ts';
import { placeName } from './actions.ts';
import { Seg } from './controls.tsx';
import { Trend } from './Trend.tsx';
import { Start } from './Start.tsx';
import { copyText } from './deckActions.ts';
import { Page, PageTitle } from './Pages.tsx';

interface Bar { key: string; label: ReactNode; value: number; text: string }
/** One quantity, one colour; every bar carries its name and number. */
function Bars({ title, list }: { title: string; list: Bar[] }) {
  const top = Math.max(1, ...list.map((x) => x.value));
  return <section className="panel"><h3>{title}</h3><ul className="bars">{list.filter((x) => x.value > 0).map((x) => <li key={x.key}><span>{x.label}</span><span className="track" aria-hidden><i style={{ width: `${(x.value / top) * 100}%` }} /></span><em>{x.text}</em></li>)}</ul></section>;
}
const COLOR = 'WUBRG';

export function StatsPage() {
  const { tiles, places, stock } = useCollection(), { cards: prefer, prices } = usePrefs();
  const ready = useCatalog((s) => s.state === 'ready');
  const [all, setAll] = useState<Line[] | null>(null);
  const [keep, setKeep] = useState<'1' | '2' | '4'>('1');
  useEffect(() => { if (!ready) return; let live = true; const id = setTimeout(() => void lines(prefer).then((l) => { if (live) setAll(l); }), 60); return () => { live = false; clearTimeout(id); }; }, [ready, prefer, tiles, stock]);
  const s = useMemo(() => {
    if (!all) return null;
    const by = (f: (l: Line) => string) => { const m = new Map<string, number>(); for (const l of all) m.set(f(l), (m.get(f(l)) ?? 0) + l.qty); return m; };
    const eur = new Map(all.map((l) => [l.id, l.eur])), worth = new Map<string, number>();
    for (const x of tiles) for (const y of x.stacks) if (!y.traits.includes('proxy')) worth.set(y.loc, (worth.get(y.loc) ?? 0) + y.qty * (eur.get(x.id) ?? 0));
    // What was paid, against what the same cards are worth today.
    const paid = { n: 0, then: 0, now: 0 };
    for (const x of tiles) for (const y of x.stacks) if (y.price !== undefined && inEuro(y) && y.qty > 0 && !y.traits.includes('proxy') && eur.get(x.id) != null) { paid.n += y.qty; paid.then += y.qty * y.price; paid.now += y.qty * eur.get(x.id)!; }
    return {
      paid, copies: all.reduce((n, l) => n + l.qty, 0), names: new Set(all.map((l) => l.o ?? l.id)).size, value: [...worth.values()].reduce((a, b) => a + b, 0), worth,
      color: by((l) => (groupOf(l.type) === 'lands' ? 'land' : l.colors === 0 ? 'none' : l.colors & (l.colors - 1) ? 'multi' : COLOR[Math.log2(l.colors)]!)),
      type: by((l) => groupOf(l.type)), rarity: by((l) => RARITIES[l.rarity] ?? 'common'),
    };
  }, [all, tiles]);
  /** Copies nobody needs: more of a card than one keeps, none of them in or for a deck. The cheapest printings stay. */
  const spare = useMemo(() => {
    const m = new Map<string, Line[]>();
    for (const l of all ?? []) if (l.free > 0 && !isBasic(l.name)) m.set(l.name, [...(m.get(l.name) ?? []), l]);
    const out: { l: Line; qty: number }[] = [];
    for (const g of m.values()) { let extra = g.reduce((n, l) => n + l.free, 0) - Number(keep); for (const l of g.sort((a, b) => (b.eur ?? 0) - (a.eur ?? 0))) { const n = Math.min(extra, l.free); if (n <= 0) break; extra -= n; out.push({ l, qty: n }); } }
    return out.sort((a, b) => (b.l.eur ?? 0) - (a.l.eur ?? 0));
  }, [all, keep]);
  if (!s || !all) return <Page><PageTitle>{t('stats')}</PageTitle><p className="soft">{t('opening')}</p></Page>;
  if (!all.length) return <Page><PageTitle>{t('stats')}</PageTitle><Start /></Page>;
  const real = new Set(tiles.filter((x) => x.stacks.some((y) => y.qty > 0 && !y.traits.includes('proxy'))).map((x) => x.id));
  const best = [...all].filter((l) => l.eur && real.has(l.id)).sort((a, b) => b.eur! - a.eur!).slice(0, 10);
  const count = (m: Map<string, number>, k: string, label: ReactNode): Bar => ({ key: k, label, value: m.get(k) ?? 0, text: num(m.get(k) ?? 0) });
  const row = (l: Line, qty: number) => <li key={l.id}><button disabled={!l.o} onClick={() => l.o && open({ type: 'card', o: l.o, p: l.p! })}><span>{qty > 1 && `${num(qty)}× `}{l.local ?? l.name}</span><em>{l.set.toUpperCase()}{prices && l.eur !== null && `, ${euro(l.eur)}`}</em></button></li>;
  const spareSum = spare.reduce((n, x) => n + x.qty * (x.l.eur ?? 0), 0), spareN = spare.reduce((n, x) => n + x.qty, 0);
  return (
    <Page><PageTitle>{t('stats')}</PageTitle>
      <dl className="kpis"><div><dt>{t('kCards')}</dt><dd>{num(s.copies)}</dd></div><div><dt>{t('kNames')}</dt><dd>{num(s.names)}</dd></div>{prices && <div><dt>{t('kValue')}</dt><dd>{euro(s.value)}</dd></div>}{prices && s.paid.n > 0 && <div><dt>{t('kPaid')}</dt><dd>{euro(s.paid.then)}</dd></div>}</dl>
      {prices && s.paid.n > 0 && <p className="soft">{t('kPaidText', { n: num(s.paid.n), v: euro(s.paid.now), d: `${s.paid.now < s.paid.then ? '−' : '+'}${euro(Math.abs(s.paid.now - s.paid.then))}` })}</p>}
      {prices && <Trend names={new Map(all.map((l) => [l.id, `${l.local ?? l.name} (${l.set.toUpperCase()})`]))} />}
      <div className="stats">
        <Bars title={t('colour')} list={[...[...COLOR].map((c) => count(s.color, c, <><span className="mana" data-c={c} aria-hidden>{c}</span>{t(c as Key)}</>)), count(s.color, 'multi', t('multicolour')), count(s.color, 'none', t('colourless')), count(s.color, 'land', t('g_lands'))]} />
        <Bars title={t('type')} list={(['creatures', 'spells', 'artifacts', 'enchantments', 'planeswalkers', 'battles', 'lands', 'others'] as const).map((k) => count(s.type, k, t(`g_${k}`)))} />
        <Bars title={t('rarity')} list={RARITIES.slice(0, 4).map((k) => count(s.rarity, k, t(k as Key)))} />
        {prices && <Bars title={t('valueByPlace')} list={[...s.worth].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, v]) => ({ key: id, label: placeName(places.get(id)), value: v, text: euro(v) }))} />}
        {prices && best.length > 0 && <section className="panel"><h3>{t('mostValuable')}</h3><ol className="cardlist">{best.map((l) => row(l, 1))}</ol></section>}
        <section className="panel"><h3>{t('spare')}</h3><p className="soft">{t('spareText')}</p>
          <Seg<'1' | '2' | '4'> label={t('keepN')} value={keep} options={[['1', '1'], ['2', '2'], ['4', '4']]} onChange={setKeep} />
          <p><b>{cardsText(spareN)}</b>{prices && spareSum > 0 && `, ${euro(spareSum)}`}</p>
          <ul className="cardlist">{spare.slice(0, 12).map((x) => row(x.l, x.qty))}</ul>
          <button className="btn full" disabled={!spare.length} onClick={() => void copyText(spare.map((x) => `${x.qty} ${x.l.name} (${x.l.set.toUpperCase()}) ${x.l.id.split('|')[1]}${x.l.id.endsWith('|nonfoil') ? '' : x.l.id.endsWith('|etched') ? ' *E*' : ' *F*'}`).join('\n'), t('copied'))}>{t('copySpare')}</button></section>
      </div>
    </Page>
  );
}
