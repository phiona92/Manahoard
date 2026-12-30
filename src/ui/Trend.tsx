import { useMemo, useRef, useState } from 'react';
import { db, useCollection } from '../data/db.ts';
import { before, movers, ticks } from '../domain/history.ts';
import { euro, t } from '../i18n.ts';
import { locale, region } from '../store.ts';
import { useLiveQuery } from './live.ts';

const W = 640, H = 200, L = 58, R = 14, T = 12, B = 26;
/** Value over time, and which cards moved it. */
export function Trend({ names }: { names: Map<string, string> }) {
  const days = useLiveQuery(() => db.history.orderBy('day').toArray(), []), tiles = useCollection((s) => s.tiles);
  const [at, setAt] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const week = useMemo(() => { const now = days?.at(-1), then = days ? before(days, 7) : null; return now?.prices && then?.prices ? { since: then.day, ...movers(now.prices, then.prices, new Map(tiles.map((x) => [x.id, x.stacks.reduce((n, s) => n + (s.traits.includes('proxy') ? 0 : s.qty), 0)]))) } : null; }, [days, tiles]);
  if (!days) return null;
  const date = (d: string, long = false) => new Date(`${d}T12:00:00`).toLocaleDateString(region(), long ? { dateStyle: 'medium' } : { day: 'numeric', month: 'short' });
  if (days.length < 2) return <section className="panel trend"><h3>{t('trend')}</h3><p className="soft">{t('trendStart')}</p></section>;
  const min = Math.min(...days.map((d) => d.value)), max = Math.max(...days.map((d) => d.value)), axis = ticks(min, max), lo = axis[0]!, hi = axis.at(-1)!;
  const t0 = Date.parse(days[0]!.day), t1 = Date.parse(days.at(-1)!.day);
  const x = (d: string) => L + ((Date.parse(d) - t0) / (t1 - t0)) * (W - L - R), y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const line = days.map((d, i) => `${i ? 'L' : 'M'}${x(d.day).toFixed(1)} ${y(d.value).toFixed(1)}`).join('');
  const move = (e: { clientX: number }) => { const r = svg.current!.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W; let best = 0; days.forEach((d, i) => { if (Math.abs(x(d.day) - px) < Math.abs(x(days[best]!.day) - px)) best = i; }); setAt(best); };
  const spot = at === null ? null : days[at], sign = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${euro(Math.abs(n) / 100)}`;
  return (
    <section className="panel trend"><h3>{t('trend')}</h3>
      <p className="trend-now"><b>{euro((spot ?? days.at(-1)!).value)}</b> <span className="soft">{date((spot ?? days.at(-1)!).day, true)}</span></p>
      <svg ref={svg} data-still viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${t('trend')}: ${euro(days[0]!.value)} – ${euro(days.at(-1)!.value)}`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
        {axis.map((v) => <g key={v}><line className="rule" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{Math.round(v).toLocaleString(locale())}</text></g>)}
        <text x={L} y={H - 6}>{date(days[0]!.day)}</text><text x={W - R} y={H - 6} textAnchor="end">{date(days.at(-1)!.day)}</text>
        <path className="area" d={`${line}L${x(days.at(-1)!.day)} ${y(lo)}L${L} ${y(lo)}Z`} /><path className="line" d={line} />
        {spot && <line className="cross" x1={x(spot.day)} x2={x(spot.day)} y1={T} y2={H - B} />}
        <circle cx={x((spot ?? days.at(-1)!).day)} cy={y((spot ?? days.at(-1)!).value)} r="4.5" />
      </svg>
      {week && <><p>{t('trendWeek', { d: date(week.since), v: sign(week.total) })}</p>
        <ul className="cardlist">{week.moves.slice(0, 6).map((m) => <li key={m.id} className="buy"><span>{names.get(m.id) ?? m.id}</span><em>{euro(m.then / 100)} → {euro(m.now / 100)}</em></li>)}</ul></>}
      <details><summary>{t('asTable')}</summary><ul className="cardlist">{[...days].reverse().slice(0, 60).map((d) => <li key={d.day} className="buy"><span>{date(d.day, true)}</span><em>{euro(d.value)}</em></li>)}</ul></details>
    </section>
  );
}
