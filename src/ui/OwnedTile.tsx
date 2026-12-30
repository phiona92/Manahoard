import { Check } from 'lucide-react';
import type { MouseEvent } from 'react';
import type { OwnedRow } from '../data/catalog.ts';
import { useCollection } from '../data/db.ts';
import type { Location, Stack, Tile } from '../domain/stock.ts';
import { stylesOf } from '../data/schema.ts';
import { euro, num, t } from '../i18n.ts';
import { mark as markTile, open, usePrefs, useUi } from '../store.ts';
import type { Scope } from '../store.ts';
import { chosen, minusOne, nextScope, openCard, placeName, plusOne } from './actions.ts';
import { CardArt } from './CardArt.tsx';
import { useHold } from './controls.tsx';
import type { Cell } from './Grid.tsx';

export function where(stacks: Stack[], places: Map<string, Location>): string {
  const sum = (kind: string) => stacks.filter((s) => places.get(s.loc)?.kind === kind).reduce((n, s) => n + s.qty, 0);
  const loose = new Map<string, number>();
  for (const s of stacks) { const p = places.get(s.loc); if (p?.kind !== 'deck' && p?.kind !== 'lent') loose.set(placeName(p), (loose.get(placeName(p)) ?? 0) + s.qty); }
  const decks = sum('deck'), lent = sum('lent');
  const only = new Set(stacks.map((s) => s.loc));
  // One place needs no numbers.
  if (only.size === 1) { const p = places.get(stacks[0]!.loc); return p?.kind === 'deck' ? `Deck ${p.name}` : p?.kind === 'lent' ? `${t('lentOut')}: ${p.name}` : placeName(p); }
  return [decks === 1 ? t('in1') : decks ? t('inN', { n: num(decks) }) : '', ...[...loose].map(([n, q]) => `${num(q)} ${n}`), lent ? t('lentN', { n: num(lent) }) : ''].filter(Boolean).join(', ');
}

/** Coloured tabs on the card's edge: the decks this card lies in. */
function Tabs({ stacks, places, max }: { stacks: Stack[]; places: Map<string, Location>; max: number }) {
  const { planned, short } = useCollection((s) => s.decks);
  const decks = [...new Set(stacks.map((s) => s.loc))].map((l) => places.get(l)).filter((l) => l?.kind === 'deck') as Location[];
  const waiting = [...new Set(stacks.flatMap((s) => (planned.get(s.key) ?? []).map((x) => x.deck)))].filter((id) => !decks.some((d) => d.id === id)).map((id) => places.get(id)).filter((l) => !!l);
  const below = stacks.some((s) => s.qty < 0), scarce = stacks.some((s) => s.name && short.has(s.name));
  const all = [...decks.map((d) => ({ d, wait: false })), ...waiting.map((d) => ({ d, wait: true }))], room = max - (below || scarce ? 1 : 0);
  const shown = all.length > room ? all.slice(0, room - 1) : all;
  return (
    <span className="tabs">
      {shown.map(({ d, wait }) => { const label = wait ? t('plannedFor', { d: d.name }) : `Deck ${d.name}`; return <span key={d.id} className={wait ? 'tab wait' : 'tab'} style={wait ? { color: d.color, borderColor: d.color } : { background: d.color }} role="img" aria-label={label} title={label}>{d.code}</span>; })}
      {all.length > shown.length && <span className="tab rest" title={all.slice(shown.length).map((x) => x.d.name).join(', ')}>+{all.length - shown.length}</span>}
      {(below || scarce) && <span className="tab alarm" role="img" aria-label={t(below ? 'conflict' : 'scarce')} title={t(below ? 'conflict' : 'scarce')}>!</span>}
    </span>
  );
}

export function ScopeButton({ scope, qty, n }: { scope: Scope; qty: number; n: number }) {
  return <button className="btn scope" disabled={qty < 2} onClick={() => nextScope(qty)} aria-label={`${scope === 'all' ? t('all') : scope}, ${t('scope', { n, m: qty })}`}>{scope === 'all' ? t('all') : scope}</button>;
}

/** Last known details, so a changed number does not make pictures blink. */
const seen = new Map<string, OwnedRow>();

export interface Group { tiles: string[]; low: number | null; high: number | null }

export function OwnedTile({ tile, row: fresh, place, piles, cell, group, order }: { /** Those that match the search; null for all. */ piles: ReadonlySet<string> | null; /** All tiles as shown, to mark a range. */ order: string[]; tile: Tile; row?: OwnedRow; place: string | null; cell: Cell; group?: Group }) {
  if (fresh) seen.set(tile.id, fresh);
  const row = fresh ?? seen.get(tile.id);
  const places = useCollection((s) => s.places);
  const prices = usePrefs((s) => s.prices);
  const on = useUi((s) => s.tile === tile.id);
  const marking = useUi((s) => s.marks !== null), mark = useUi((s) => !!s.marks?.includes(tile.id));
  // Like Shift with a mouse. Outside of marking it only begins, so a card looked at earlier starts no range.
  const hold = useHold(() => markTile(tile.id, marking ? order : undefined));
  const scope = useUi((s) => (s.tile === tile.id ? s.scope : 'all'));
  useUi((s) => (s.tile === tile.id ? s.pile : null));
  const name = row ? row.local ?? row.name : tile.name ?? '';
  const stacks = tile.stacks.filter((s) => (!place || s.loc === place) && (!piles || piles.has(s.key)));
  const qty = stacks.reduce((n, s) => n + s.qty, 0);
  const pick = on ? chosen() : null;
  const several = group && group.tiles.length > 1 ? group : null;
  // A proxy is worth nothing, whatever the real card costs.
  const price = stacks.length && stacks.every((s) => s.traits.includes('proxy')) ? t('proxy') : several ? several.low === null ? null : several.low === several.high ? euro(several.low) : t('fromPrice', { p: euro(several.low) }) : row?.eur != null ? euro(row.eur) : null;
  const w = cell.phone ? cell.w - 18 : Math.min(cell.w - 72, 160);
  const style = !several && row ? stylesOf(row.flags)[0] : undefined;
  const extra = !several && tile.finish !== 'nonfoil' ? t(tile.finish) : style ? t(`style_${style}`) : '';
  const edition = several ? t('versions', { n: several.tiles.length }) : `${tile.set.toUpperCase()} · ${tile.lang.toUpperCase()}`;
  const press = (e: MouseEvent) => {
    if (hold.swallow()) return;
    if (marking || e.shiftKey || e.ctrlKey || e.metaKey) return markTile(tile.id, e.shiftKey ? order : undefined);
    // The second click of a double click opens the card instead of taking the choice back.
    const twice = !cell.phone && e.detail === 2;
    useUi.setState({ tile: on && !twice ? null : tile.id, pile: null, scope: 'all' });
    const c = twice ? chosen() : null;
    if (c) void openCard(c.pile);
  };
  return (
    <article className="owned" data-on={on || undefined} data-mark={mark || undefined}>
      {!cell.phone && <div className="rail" role="toolbar" aria-label={name}>{pick && <>
        <ScopeButton scope={scope} qty={pick.pile.qty} n={pick.n} />
        <button className="btn" onClick={() => void plusOne(pick.pile, name)} aria-label={`+1, ${t('plus1')}`}>+1</button>
        <button className="btn" onClick={() => void minusOne(pick.pile, name)} aria-label={`−1, ${t('minus1')}`}>−1</button>
        <button className="btn" onClick={() => open({ type: 'move', to: 'deck' })} aria-label={t('toDeck')}>{t('deckShort')}</button>
        <button className="btn" disabled={!row?.o} onClick={() => void openCard(pick.pile)}>{t('more')}</button>
      </>}</div>}
      <div className="body" style={{ width: w }}>
        <button className="card" {...hold.on} aria-pressed={marking ? mark : on} aria-label={`${name}, ×${qty}, ${several ? edition : `${tile.set.toUpperCase()} ${tile.cn}, ${tile.lang.toUpperCase()}`}${extra ? `, ${extra}` : ''}`} onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); /* or the browser selects text */ }} onClick={press}>
          {row ? <CardArt sid={row.sid} name={name} type={row.type} img={row.img} /> : <span className="art wait" />}
          <span className="badge">×{num(qty)}</span>
          {marking && <span className="tick" aria-hidden>{mark && <Check />}</span>}
        </button>
        <p className="name" title={name}>{name}</p>
        <p className="caption"><span>{edition}{!cell.phone && extra && ` · ${extra}`}{cell.phone && tile.finish !== 'nonfoil' && !several && ' ✦'}</span>{prices && !cell.phone && price && <span className="price" title={several?.low != null && several.high !== several.low ? `${euro(several.low)} – ${euro(several.high!)}` : undefined}>{price}</span>}</p>
        {cell.phone && <p className="price">{prices ? price ?? '–' : ''}</p>}
        {!cell.phone && <p className="where" title={where(stacks, places)}>{where(stacks, places)}</p>}
      </div>
      <Tabs stacks={tile.stacks} places={places} max={cell.phone ? 3 : 5} />
    </article>
  );
}
