import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, Grid2x2, Layers, List, StickyNote, Table2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';
import { ownedRows, useCatalog } from '../data/client.ts';
import type { OwnedRow } from '../data/catalog.ts';
import { useCollection } from '../data/db.ts';
import { groupOf, nameOf } from '../domain/decks.ts';
import type { Facts, Row } from '../domain/decks.ts';
import { GROUPINGS, LOOKS, MOST, OWN, arrange, stateOf } from '../domain/deckview.ts';
import type { DeckPrefs, DeckSort, Grouping, Part } from '../domain/deckview.ts';
import { orderBy } from '../domain/order.ts';
import type { CatalogSort } from '../domain/order.ts';
import { tileId } from '../domain/stock.ts';
import type { Location, Stack } from '../domain/stock.ts';
import { euro, num, t } from '../i18n.ts';
import type { Key } from '../i18n.ts';
import { usePrefs } from '../store.ts';
import { CardArt } from './CardArt.tsx';
import { Mana } from './controls.tsx';
import { Status } from './DeckView.tsx';
import { tagName } from './Words.tsx';
import { usePick } from './Picks.tsx';
import { OrderPick } from './OrderPick.tsx';

const setDeck = (x: Partial<DeckPrefs>) => usePrefs.setState(({ deck }) => ({ deck: { ...deck, ...x } }));
const ICON = { stack: Layers, text: List, table: Table2, grid: Grid2x2 };
const sortsOf = (prices: boolean): DeckSort[] => ['name', 'mv', ...(prices ? ['price' as const] : [])];

/** How the list is shown, grouped and sorted. */
export function DeckBar() {
  const { deck, prices } = usePrefs(), [more, setMore] = useState(false);
  return (
    <div className="deck-bar" data-more={more || undefined}>
      <div className="switch" role="radiogroup" aria-label={t('deckLook')}>{LOOKS.map((x) => { const Icon = ICON[x]; return <button key={x} role="radio" aria-checked={deck.look === x} onClick={() => setDeck({ look: x })}><Icon aria-hidden /><span>{t(`look_${x}`)}</span></button>; })}</div>
      <button className="btn icon deck-more" aria-expanded={more} onClick={() => setMore(!more)} aria-label={t('viewOptions')} title={t('viewOptions')}><ArrowUpDown aria-hidden /></button>
      <label className="deck-by"><span>{t('groupBy')}</span><select className="pill" value={deck.group} onChange={(e) => setDeck({ group: e.target.value as Grouping })}>{GROUPINGS.map((g) => <option key={g} value={g}>{t(`by_${g}`)}</option>)}</select></label>
      <div className="deck-by"><span aria-hidden>{t('sort')}</span><OrderPick<CatalogSort> value={deck.order} options={sortsOf(prices).map((x) => [x, t(`cs_${x}`)])} onChange={(v) => setDeck({ order: v as DeckPrefs['order'] })} /></div>
    </div>);
}

function title(id: string): ReactNode {
  if (id.startsWith(OWN)) return id.slice(OWN.length);
  if (id === 'main') return t('mainDeck');
  if (id === 'commander') return t('commanderCard');
  if (id === 'side') return t('sideboard');
  if (id === 'maybe') return t('maybeboard');
  if (/^\d+$/.test(id)) return t(Number(id) === MOST ? 'mvFrom' : 'mvIs', { n: id });
  if (/^[WUBRG]$/.test(id)) return <><span className="mana" data-c={id} aria-hidden>{id}</span> {t(id as Key)}</>;
  if (id === 'multi') return t('multicolour');
  if (id === 'none') return t('colourless');
  return t((['ramp', 'draw', 'removal', 'wipe'].includes(id) ? `role_${id}` : `g_${id}`) as Key);
}

/** The copy that stands for a line: one in this deck, else one set aside for it, else any other. The printing the list names comes first among equals. */
function copiesFor(rows: Row[], stock: Iterable<Stack>): Map<string, string> {
  const wanted = new Set(rows.map((r) => r.slot.name)), by = new Map<string, Stack[]>();
  for (const s of stock) if (s.qty > 0 && wanted.has(nameOf(s))) { const l = by.get(nameOf(s)); if (l) l.push(s); else by.set(nameOf(s), [s]); }
  const out = new Map<string, string>();
  for (const r of rows) {
    const { deck, name, pin, id } = r.slot, mine = new Set(r.pulls.map((p) => p.stack.key));
    const rank = (s: Stack) => (s.loc === deck ? 0 : mine.has(s.key) ? 2 : 4) + (pin && s.set === pin.set && s.cn === pin.cn ? 0 : 1);
    const best = by.get(name)?.sort((a, b) => rank(a) - rank(b) || (a.key < b.key ? -1 : 1))[0];
    if (best) out.set(id, tileId(best));
  }
  return out;
}
/** What is known of the user's own copies, by tile. Null until the first answer. */
function useCopies(ids: string[]): Map<string, OwnedRow> | null {
  const ready = useCatalog((s) => s.state === 'ready'), tiles = useCollection((s) => s.tiles);
  const [map, set] = useState<Map<string, OwnedRow> | null>(null);
  const key = [...new Set(ids)].sort().join('\n');
  // The worker hears of changes a moment later than this page does.
  useEffect(() => { if (!ready) return; let live = true; const id = setTimeout(() => void ownedRows(key ? key.split('\n') : []).then((r) => { if (live) set(new Map(r.flatMap((x) => (x ? [[x.id, x]] : [])))); }), 60); return () => { live = false; clearTimeout(id); }; }, [ready, key, tiles]);
  return map;
}

interface Shown { r: Row; f?: Facts; name: string; sid: string; img: boolean; eur: number | null }
/** One card, however it is drawn. A hook cannot be called in a loop, hence the component. */
const Entry = ({ id, children }: { id: string; children: (p: ReturnType<typeof usePick>) => ReactNode }) => children(usePick(id));

export function DeckCards({ rows, facts, places, leaving }: { rows: Row[]; facts: Map<string, Facts>; places: Map<string, Location>; /** Planned to go, by board and name. */ leaving: ReadonlySet<string> }) {
  const { deck, prices } = usePrefs(), stock = useCollection((s) => s.stock);
  const [shut, setShut] = useState<string[]>([]);
  const [near, setNear] = useState<{ x: Shown; at: DOMRect } | null>(null);
  const tiles = useMemo(() => copiesFor(rows, stock.values()), [rows, stock]), copies = useCopies([...tiles.values()]);
  const cards = useMemo(() => new Map(rows.map((r): [string, Shown] => {
    const f = facts.get(r.slot.name), own = copies?.get(tiles.get(r.slot.id) ?? '');
    const art = own?.img ? own : null;
    return [r.slot.id, { r, f, name: f?.local ?? r.slot.name, sid: copies ? art?.sid ?? f?.sid ?? '' : '', img: !!(art?.sid ?? f?.sid), eur: own?.eur ?? f?.eur ?? null }];
  })), [rows, facts, copies, tiles]);
  // Prices may have been switched off since they were sorted by.
  const by = prices || deck.order.by !== 'price' ? deck.order : orderBy('name') as DeckPrefs['order'];
  const parts = useMemo(() => arrange(rows, facts, { group: deck.group, order: by }, (r) => cards.get(r.slot.id)!.eur), [rows, facts, cards, deck.group, by.by, by.desc]);
  useEffect(() => setNear(null), [deck.look, rows]);

  const noted = (x: Shown) => x.r.slot.note && <small className="note" title={x.r.slot.note}>{x.r.slot.note}</small>;
  const goes = (x: Shown) => leaving.has(`${x.r.slot.board} ${x.r.slot.name}`), leaves = (x: Shown) => goes(x) && <em className="state" data-k="out">{t('upLeaves')}</em>;
  /** Most cards are where they belong, so only the others say where they are. The table has room for all. */
  const todo = (x: Shown) => stateOf(x.r) !== 'here' && <Status r={x.r} places={places} />;
  const box = ({ picking, on }: ReturnType<typeof usePick>) => picking && <i className="pick-box" aria-hidden>{on && <Check />}</i>;
  /** With a mouse, the whole card beside the line it points at. */
  const peek = (x: Shown) => ({ onPointerEnter: (e: PointerEvent) => { if (e.pointerType === 'mouse' && x.sid) setNear({ x, at: e.currentTarget.getBoundingClientRect() }); }, onPointerLeave: () => setNear(null) });
  const count = (x: Shown) => x.r.slot.qty > 1 && <b className="n">{num(x.r.slot.qty)}×</b>;
  const says = (x: Shown) => [x.r.slot.qty > 1 && `${x.r.slot.qty}×`, x.name, x.r.slot.board !== 'maybe' && t(`s_${stateOf(x.r)}`), goes(x) && t('upLeaves')].filter(Boolean).join(' ');
  const art = (x: Shown) => (copies ? <CardArt sid={x.sid} name={x.name} type={x.f?.localType ?? x.f?.type ?? ''} img={x.img} /> : <span className="art wait" />);
  const flip = (id: string) => setShut(shut.includes(id) ? shut.filter((x) => x !== id) : [...shut, id]);
  const sum = (p: Part) => <>{p.mv !== null && <em title={t('avgMvLong')}>{t('avgMv', { n: num(Math.round(p.mv * 10) / 10) })}</em>}{prices && p.eur > 0 && <em className="eur">{euro(p.eur)}</em>}<b>{num(p.qty)}</b></>;
  const head = (p: Part) => <h3 className="part-head"><button aria-expanded={!shut.includes(p.id)} onClick={() => flip(p.id)}><ChevronDown aria-hidden /><span>{title(p.id)}</span>{sum(p)}</button></h3>;
  const of = (p: Part) => (shut.includes(p.id) ? [] : p.rows.map((r) => cards.get(r.slot.id)!));
  const roles = (x: Shown) => (x.r.slot.tag ? tagName(x.r.slot.tag) : x.f && groupOf(x.f.type) !== 'lands' ? x.f.roles.map((r) => t(`role_${r}`)).join(', ') : '');

  const sortHead = (s: DeckSort, label: string) => { const on = by.by === s; return <button onClick={() => setDeck({ order: (on ? { by: s, desc: !by.desc } : orderBy(s)) as DeckPrefs['order'] })}>{label}{on && (by.desc ? <ArrowDown aria-hidden /> : <ArrowUp aria-hidden />)}</button>; };
  const way = (s: DeckSort) => (by.by === s ? (by.desc ? 'descending' : 'ascending') : undefined);
  const wide = prices ? 8 : 7;

  return <>
    {deck.look === 'table' ? (
      <div className="panel deck-table"><table>
        <thead><tr><th className="num">{t('thCount')}</th><th aria-sort={way('name')}>{sortHead('name', t('name'))}</th><th className="pays"><span className="long">{t('thCost')}</span></th><th className="num" aria-sort={way('mv')} title={t('manaValue')}>{sortHead('mv', t('thMv'))}</th><th className="kind">{t('type')}</th><th className="role">{t('by_role')}</th><th className="where">{t('thState')}</th>{prices && <th className="num eur" aria-sort={way('price')}>{sortHead('price', t('cs_price'))}</th>}</tr></thead>
        {parts.map((p) => <tbody key={p.id}>
          <tr className="part"><th colSpan={wide} scope="rowgroup">{head(p)}</th></tr>
          {of(p).map((x) => <Entry key={x.r.slot.id} id={x.r.slot.id}>{(p) => { const { 'aria-pressed': on, ...press } = p.press; return <tr data-picked={on} {...press} {...peek(x)}>
            <td className="num">{num(x.r.slot.qty)}</td><td className="who"><button aria-pressed={on}>{box(p)}<span>{x.name}{noted(x)}</span></button></td>
            <td className="pays">{x.f && <Mana text={x.f.mana} />}</td><td className="num">{x.f && groupOf(x.f.type) !== 'lands' ? num(x.f.mv) : ''}</td>
            <td className="kind">{x.f?.localType ?? x.f?.type}</td><td className="role">{roles(x)}</td><td className="where">{leaves(x) || <Status r={x.r} places={places} />}</td>{prices && <td className="num eur">{x.eur === null ? '–' : euro(x.eur)}</td>}
          </tr>; }}</Entry>)}
        </tbody>)}
      </table></div>
    ) : <div className={`parts as-${deck.look}`}>{parts.map((p) => <section key={p.id} className={deck.look === 'text' ? 'panel part' : 'part'}>{head(p)}
      <ul>{of(p).map((x) => <Entry key={x.r.slot.id} id={x.r.slot.id}>{(pick) => <li data-out={goes(x) || undefined} data-state={x.r.slot.board === 'maybe' ? undefined : stateOf(x.r)}>
        <button {...pick.press} aria-label={deck.look === 'text' ? undefined : says(x)} {...(deck.look === 'grid' ? {} : peek(x))}>
          {deck.look === 'text' ? <>{box(pick)}<b className="n">{num(x.r.slot.qty)}</b><span className="who">{x.name}{noted(x)}</span>{leaves(x) || todo(x)}{x.f?.mana && <span className="pays"><Mana text={x.f.mana.split(' // ')[0]!} /></span>}</>
            : <>{art(x)}{count(x)}{x.r.slot.note && <i className="noted" title={x.r.slot.note} aria-hidden><StickyNote /></i>}{box(pick)}</>}
        </button>
        {deck.look === 'grid' && <span className="card-foot">{leaves(x) || todo(x)}{prices && x.eur !== null && <span>{euro(x.eur)}</span>}</span>}
      </li>}</Entry>)}</ul></section>)}</div>}
    {near && <Near {...near} />}
  </>;
}

const W = 244, H = Math.round((W * 88) / 63);
/** The picture beside what the mouse points at, on the side where there is room. */
function Near({ x, at }: { x: Shown; at: DOMRect }) {
  const left = at.right + 12 + W <= innerWidth ? at.right + 12 : Math.max(8, at.left - 12 - W), top = Math.max(8, Math.min(at.top - 40, innerHeight - H - 8));
  return <span className="closeup" style={{ left, top, width: W }} aria-hidden><CardArt sid={x.sid} name={x.name} type={x.f?.type ?? ''} img={x.img} size="display" /></span>;
}
