import { AlertTriangle, Check, Eye, Hand } from 'lucide-react';
import type { ReactNode } from 'react';
import { commit, saveLocation, useCollection } from '../data/db.ts';
import { AIMS, bracketOf } from '../domain/bracket.ts';
import { bracketOfPair, isPair } from '../domain/combos.ts';
import type { Hint } from '../domain/bracket.ts';
import type { Combo } from '../domain/combos.ts';
import { PLAYED, checkCommander, checkFormat, curve, formatOf, groupOf, slot } from '../domain/decks.ts';
import type { Facts, Format, Issue } from '../domain/decks.ts';
import { BASIC_OF, COLORS, manaOf } from '../domain/mana.ts';
import type { Location } from '../domain/stock.ts';
import { euro, many, num, t } from '../i18n.ts';
import { locale, open, peek, showCombos, toast, usePrefs } from '../store.ts';
import { comboLabel } from './Combo.tsx';
import { CombosPanel, useCombos } from './Combos.tsx';
import { DoctorPanel, useDeck } from './Doctor.tsx';
import { Page } from './Pages.tsx';
import { Mana } from './controls.tsx';
import { useFacts, useFactsOf } from './useFacts.ts';

/** What the deck is checked for, and what is wrong with it; null while the answer is on its way. */
export function useRules(l: Location): { format: Format | null; issues: Issue[] | null; facts: Map<string, Facts> } {
  const list = useCollection((s) => s.slots).filter((s) => s.deck === l.id), format = formatOf(l, list);
  const { map: facts, ready } = useFactsOf(list.map((s) => s.name));
  return { format, facts, issues: !format ? [] : !ready ? null : format === 'commander' ? checkCommander(list, facts) : checkFormat(list, facts, format) };
}

/** Everything the app can say about how a deck is built. */
export function DeckCheck({ l }: { l: Location }) {
  const list = useCollection((s) => s.slots).filter((s) => s.deck === l.id), { prices } = usePrefs();
  const { format, issues, facts } = useRules(l), found = useCombos(l.id);
  const bars = curve(list, facts), top = Math.max(1, ...bars), counted = list.filter((s) => s.board !== 'maybe');
  const value = counted.reduce((n, s) => n + s.qty * (facts.get(s.name)?.eur ?? 0), 0);
  const tokens = [...new Map(counted.flatMap((s) => facts.get(s.name)?.tokens ?? []).map((x) => [`${x.name} ${x.pt}`, x])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const main = counted.filter((s) => s.board === 'main').reduce((n, s) => n + s.qty, 0);
  return (
    <Page name="check"><div className="stats">
      <section className="panel"><div className="pull-head"><h3>{t('deckRules')}</h3><FormatSelect l={l} auto={format} /></div>
        {!format ? <p className="soft">{t('noRules')}</p> : !issues ? <p className="soft">{t('opening')}</p>
          : issues.length ? <ul className="issues">{issues.map((i) => <li key={i.kind}><AlertTriangle aria-hidden /><span>{say(i, facts, format, true)}</span></li>)}</ul> : <p className="fine"><Check aria-hidden />{t('rulesFine')}</p>}
        {format === 'commander' && issues && found.state !== 'loading' && <Bracket l={l} deck={counted.filter((s) => s.board !== 'side').flatMap((s) => facts.get(s.name) ?? [])} combos={found.whole} unsure={found.state !== 'ready'} facts={facts} />}</section>
      {format === 'commander' && <DoctorPanel id={l.id} />}
      <ManaPanel l={l} />
      {format === 'commander' && <CombosPanel id={l.id} found={found} />}
      <section className="panel"><h3>{t('manaCurve')}</h3><div className="curve" role="img" aria-label={`${t('manaCurve')}: ${bars.map((n, i) => `${LABELS[i]}: ${n}`).join(', ')}`}>{bars.map((n, i) => <div key={i}><span>{n}</span><i style={{ height: `${Math.round((n / top) * 72)}px`, background: l.color }} /><em>{LABELS[i]}</em></div>)}</div>{prices && value > 0 && <p className="soft">{t('cheapest', { p: euro(value) })}</p>}
        <button className="btn" disabled={main < 7} onClick={() => open({ type: 'hand', id: l.id })}><Hand />{t('testHand')}</button></section>
      {tokens.length > 0 && <section className="panel"><h3>{t('tokensOf')}</h3><div className="wrap">{tokens.map((x) => <span key={x.name + x.pt} className="tag">{x.name}{x.pt && ` ${x.pt}`}</span>)}</div></section>}
    </div></Page>
  );
}
const RULES = 'https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026';
/** The lowest bracket the cards allow, and which of them say so. */
function Bracket({ l, deck, combos, unsure, facts }: { l: Location; deck: Facts[]; combos: Combo[]; unsure: boolean; facts: Map<string, Facts> }) {
  const { least, hints } = bracketOf(deck, combos), pairs = (late: Hint['kind']) => combos.filter((c) => isPair(c) && (late === 'maybe' ? bracketOfPair(c) < 3 : late === 'late' ? bracketOfPair(c) === 3 : bracketOfPair(c) > 3)), aim = l.bracket || 5, say = (n: string) => n.split(' + ').map((x) => facts.get(x)?.local ?? x).join(' + ');
  return (
    <div className="bracket"><p><b>{least === 1 ? t('bracketAny') : t('bracketLeast', { n: num(least), b: t(`b_${least}`) })}</b></p>
      {hints.length > 0 && <ul>{hints.map((h) => <li key={h.kind}><span className={h.bracket > aim ? 'tag warn' : 'tag'} role="img" aria-label={h.bracket ? `Bracket ${h.bracket}` : t('maybeSo')} title={h.bracket ? `Bracket ${h.bracket}` : t('maybeSo')}>{h.bracket || '?'}</span><span>{many(`h_${h.kind}`, h.names.length)}: {h.names.slice(0, 5).map(say).join(', ')}{h.names.length > 5 && ` +${h.names.length - 5}`}{['combo', 'late', 'maybe'].includes(h.kind) && <button className="btn small" onClick={() => showCombos({ deck: l.id, combos: pairs(h.kind) })}><Eye aria-hidden />{comboLabel(pairs(h.kind))}</button>}</span></li>)}</ul>}
      {least > aim && <p className="tag warn">{t('aimOver', { n: num(aim) })}</p>}
      <p className="aim"><AimSelect l={l} /></p>
      <p className="soft">{unsure && `${t('combosOff')} `}{t('bracketNote')} <a href={RULES} target="_blank" rel="noreferrer">{t('bracketRules')}</a></p></div>
  );
}
/** The highest bracket the deck is meant for. Everything that proposes cards keeps to it. */
export function AimSelect({ l }: { l: Location }) {
  return <label>{t('aim')} <select className="pill" value={l.bracket || 0} title={t('aimText')} onChange={(e) => void saveLocation({ ...l, bracket: Number(e.target.value) })}><option value={0}>{t('aimAuto')}</option>{[...AIMS, 5 as const].map((n) => <option key={n} value={n}>{t(`aim_${n}`)}</option>)}</select></label>;
}
const LABELS = ['0–1', '2', '3', '4', '5', '6+'];

/** The format, changed where its result is seen. */
function FormatSelect({ l, auto }: { l: Location; auto: Format | null }) {
  return (
    <select className="pill" aria-label={t('fmt')} value={l.format || (l.loose ? 'none' : '')} onChange={(e) => void saveLocation({ ...l, loose: false, format: e.target.value })}>
      <option value="">{`${t('fmt_auto')}${!l.format && auto ? ` (${t(`fmt_${auto}`)})` : ''}`}</option>
      {PLAYED.map((f) => <option key={f} value={f}>{t(`fmt_${f}`)}</option>)}
      <option value="none">{t('fmt_none')}</option>
    </select>
  );
}

/** Within a dialog, names stay plain text; on the page they lead to the card. */
export function say(i: Issue, facts: Map<string, Facts>, format: Format, link?: boolean): ReactNode {
  if (i.kind === 'noCommander') return t('i_noCommander');
  if ('n' in i) return t(`i_${i.kind}`, { n: num(i.n) });
  const name = (n: string) => { const f = facts.get(n), x = f?.local ?? n; return link && f ? <button className="link" onClick={() => peek(f.o, f.p)}>{x}</button> : x; };
  return <>{t(`i_${i.kind}`, { f: t(`fmt_${format}`) })}: <b>{i.names.slice(0, 6).map((n, k) => <span key={n}>{k > 0 && ', '}{name(n)}</span>)}{i.names.length > 6 && ` +${i.names.length - 6}`}</b></>;
}

/** Whether the lands give the colours the cards ask for, and what to do if they do not. */
function ManaPanel({ l }: { l: Location }) {
  const { leaders, main } = useDeck(l.id), basics = useFacts([...BASIC_OF]);
  if (!main.length) return null;
  // Without a commander, the cards themselves say which colours the deck plays.
  const ci = (leaders.length ? leaders : main.map((x) => x.c).filter((c) => groupOf(c.type) !== 'lands')).reduce((m, c) => m | c.ci, 0);
  const m = manaOf(main, leaders, ci);
  if (!m.needs.length || !m.lands) return null;
  const poor = m.needs.filter((n) => n.stuck), others = Math.max(0, ...m.needs.map((n) => n.others)), name = (b: string) => basics.get(b)?.local ?? b;
  const have = (b: string) => main.filter((x) => x.c.name === b).reduce((n, x) => n + x.qty, 0), swaps = m.basics ? [...m.basics].filter(([b, n]) => n !== have(b)) : [];
  const fix = async () => {
    const pins = new Map(useCollection.getState().slots.filter((s) => s.deck === l.id && s.board === 'main').map((s) => [s.name, s.pin]));
    await commit('edit', l.name, [], { slots: swaps.map(([b, n]) => slot(l.id, 'main', b, n, pins.get(b))) });
    toast(t('manaFixed'), true);
  };
  return (
    <section className="panel"><h3>{t('manaBase')}</h3>
      <ul className="roles colours" aria-label={t('manaPer')}>{m.needs.map((n) => (
        <li key={n.color}><span><Mana text={`{${COLORS[n.color]}}`} /> {t(COLORS[n.color]!)}</span><span className="track" aria-hidden><i style={{ width: `${Math.min(100, (n.lands / Math.max(1, n.enough)) * 100)}%` }} data-low={n.stuck > 0 || undefined} /></span><em>{t('manaOf', { a: num(n.lands), b: num(n.enough) })}</em></li>))}</ul>
      {!poor.length ? <p className="fine"><Check aria-hidden />{t('manaFine')}</p> : <ul className="issues">{poor.map((n) => { const w = n.worst!; return (
        <li key={n.color}><AlertTriangle aria-hidden /><span>{parts('manaStuck', { c: <b>{w.c.local ?? w.c.name}</b>, m: <Mana text={`{${COLORS[n.color]}}`.repeat(w.pips)} />, p: w.chance.toLocaleString(locale(), { style: 'percent' }) })}{n.stuck > 1 && ` ${many('manaMore', n.stuck - 1)}`}</span></li>); })}</ul>}
      {swaps.length > 0 && <div className="hint flat fill"><p>{t('manaShare', { l: swaps.map(([b, n]) => t('manaStep', { n: num(n), c: name(b), o: num(have(b)) })).join(', ') })}</p><button className="btn primary" onClick={() => void fix()}>{t('manaFix')}</button></div>}
      {others > 0 && <p className="soft">{t('manaNote', { n: num(others) })}</p>}
    </section>
  );
}
/** A sentence with something other than text in its gaps. */
function parts(k: 'manaStuck', v: Record<string, ReactNode>): ReactNode {
  return t(k, Object.fromEntries(Object.keys(v).map((x) => [x, `\u0000${x}\u0000`]))).split('\u0000').map((x, i) => (i % 2 ? <span key={i}>{v[x]}</span> : x));
}
