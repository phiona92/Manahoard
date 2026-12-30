import { useMemo, useRef, useState } from 'react';
import { db, useCollection } from '../data/db.ts';
import { before, movers, pricesOf, ticks } from '../domain/history.ts';
import { euro, t } from '../i18n.ts';
import { locale, region } from '../store.ts';
import { useLiveQuery } from './live.ts';

const W = 640, H = 200, L = 58, R = 14, T = 12, B = 26;
const dated = (d: string, long = false) => new Date(`${d}T12:00:00`).toLocaleDateString(region(), long ? { dateStyle: 'medium' } : { day: 'numeric', month: 'short' });

/** Values in euro over days, with a cross to read them. */
function Plot({ points: days, label, at, onAt }: { points: { day: string; value: number }[]; label: string; at: number | null; onAt: (i: number | null) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const min = Math.min(...days.map((d) => d.value)), max = Math.max(...days.map((d) => d.value)), axis = ticks(min, max), lo = axis[0]!, hi = axis.at(-1)!, fine = axis.some((v) => v % 1);
  const t0 = Date.parse(days[0]!.day), t1 = Date.parse(days.at(-1)!.day);
  const x = (d: string) => L + ((Date.parse(d) - t0) / (t1 - t0)) * (W - L - R), y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const line = days.map((d, i) => `${i ? 'L' : 'M'}${x(d.day).toFixed(1)} ${y(d.value).toFixed(1)}`).join('');
  const move = (e: { clientX: number }) => { const r = svg.current!.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W; let best = 0; days.forEach((d, i) => { if (Math.abs(x(d.day) - px) < Math.abs(x(days[best]!.day) - px)) best = i; }); onAt(best); };
  const spot = at === null ? null : days[at];
  return (
    <svg ref={svg} data-still viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${euro(days[0]!.value)} – ${euro(days.at(-1)!.value)}`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => onAt(null)}>
      {axis.map((v) => <g key={v}><line className="rule" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{fine ? v.toLocaleString(locale(), { minimumFractionDigits: 2 }) : Math.round(v).toLocaleString(locale())}</text></g>)}
      <text x={L} y={H - 6}>{dated(days[0]!.day)}</text><text x={W - R} y={H - 6} textAnchor="end">{dated(days.at(-1)!.day)}</text>
      <path className="area" d={`${line}L${x(days.at(-1)!.day)} ${y(lo)}L${L} ${y(lo)}Z`} /><path className="line" d={line} />
      {spot && <line className="cross" x1={x(spot.day)} x2={x(spot.day)} y1={T} y2={H - B} />}
      <circle cx={x((spot ?? days.at(-1)!).day)} cy={y((spot ?? days.at(-1)!).value)} r="4.5" />
    </svg>);
}

/** What one of the user's own cards has cost over the last weeks. Nothing is asked of anybody: it is what this device wrote down itself. */
export function PriceTrend({ set, cn }: { set: string; cn: string }) {
  const days = useLiveQuery(() => db.history.orderBy('day').toArray(), []), tiles = useCollection((s) => s.tiles);
  const [at, setAt] = useState<number | null>(null), [pick, setPick] = useState<string | null>(null);
  const mine = useMemo(() => {
    const seen = new Map<string, { id: string; finish: string; points: { day: string; value: number }[] }>();
    for (const x of tiles) if (x.set === set && x.cn === cn && !seen.has(x.finish)) { const points = pricesOf(days ?? [], x.id); if (points.length > 1) seen.set(x.finish, { id: x.id, finish: x.finish, points }); }
    return [...seen.values()];
  }, [tiles, days, set, cn]);
  const one = mine.find((x) => x.finish === pick) ?? mine[0];
  if (!one) return null;
  const spot = one.points[at ?? -1] ?? one.points.at(-1)!, first = one.points[0]!;
  return <details className="trend small"><summary><b>{t('priceTrend')}</b> {euro(one.points.at(-1)!.value)}<span className="soft">{(() => { const d = one.points.at(-1)!.value - first.value; return `, ${d ? `${d > 0 ? '+' : '−'}${euro(Math.abs(d))} ` : `${t('priceSame')} `}${t('sinceDay', { d: dated(first.day) })}`; })()}</span></summary>
    <div className="trend-head"><p className="trend-now"><b>{euro(spot.value)}</b> <span className="soft">{dated(spot.day, true)}</span></p>{mine.length > 1 && <div className="switch" role="radiogroup" aria-label={t('finish')}>{mine.map((x) => <button key={x.finish} role="radio" aria-checked={x === one} onClick={() => { setPick(x.finish); setAt(null); }}>{t(x.finish as 'foil')}</button>)}</div>}</div>
    <Plot points={one.points} label={t('priceTrend')} at={at} onAt={setAt} /></details>;
}
/** Value over time, and which cards moved it. */
export function Trend({ names }: { names: Map<string, string> }) {
  const days = useLiveQuery(() => db.history.orderBy('day').toArray(), []), tiles = useCollection((s) => s.tiles);
  const [at, setAt] = useState<number | null>(null);
  const week = useMemo(() => { const now = days?.at(-1), then = days ? before(days, 7) : null; return now?.prices && then?.prices ? { since: then.day, ...movers(now.prices, then.prices, new Map(tiles.map((x) => [x.id, x.stacks.reduce((n, s) => n + (s.traits.includes('proxy') ? 0 : s.qty), 0)]))) } : null; }, [days, tiles]);
  if (!days) return null;
  const date = dated;
  if (days.length < 2) return <section className="panel trend"><h3>{t('trend')}</h3><p className="soft">{t('trendStart')}</p></section>;
  const spot = at === null ? null : days[at], sign = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${euro(Math.abs(n) / 100)}`;
  return (
    <section className="panel trend"><h3>{t('trend')}</h3>
      <p className="trend-now"><b>{euro((spot ?? days.at(-1)!).value)}</b> <span className="soft">{date((spot ?? days.at(-1)!).day, true)}</span></p>
      <Plot points={days} label={t('trend')} at={at} onAt={setAt} />
      {week && <><p>{t('trendWeek', { d: date(week.since), v: sign(week.total) })}</p>
        <ul className="cardlist">{week.moves.slice(0, 6).map((m) => <li key={m.id} className="buy"><span>{names.get(m.id) ?? m.id}</span><em>{euro(m.then / 100)} → {euro(m.now / 100)}</em></li>)}</ul></>}
      <details><summary>{t('asTable')}</summary><ul className="cardlist">{[...days].reverse().slice(0, 60).map((d) => <li key={d.day} className="buy"><span>{date(d.day, true)}</span><em>{euro(d.value)}</em></li>)}</ul></details>
    </section>
  );
}
