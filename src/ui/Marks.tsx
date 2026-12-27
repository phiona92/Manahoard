import type { Ref } from 'react';
import type { Quad } from '../../scanner/image.ts';
import type { Glance } from '../data/turboWorker.ts';
import type { ScanItem } from '../domain/scans.ts';
import { t } from '../i18n.ts';

type Kind = 'good' | 'open' | 'doubt';
const path = (q: Quad) => `M${q.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}Z`;

/**
 * An outline on every card, like traffic lights: green is settled, yellow lacks the printing, red is not recognised.
 * Signs say the same without colours. Everything here can also be reached through the list, so screen readers skip it.
 */
export function Marks({ ref, seen, size: [w, h], of, onPick }: { ref: Ref<SVGSVGElement>; seen: Glance; size: [number, number]; of: (key: number) => ScanItem | undefined; onPick: (x: ScanItem) => void }) {
  return (
    <svg ref={ref} className="marks" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
      {[...seen.cards, ...seen.doubts].map(({ key, quad }) => {
        const x = of(key);
        // Removed from the pile, or not written down yet.
        if (!x) return null;
        const kind: Kind = x.doubt ? 'doubt' : x.open ? 'open' : 'good', d = path(quad), side = Math.hypot(quad[0].x - quad[1].x, quad[0].y - quad[1].y);
        const cx = quad.reduce((s, p) => s + p.x, 0) / 4, cy = quad.reduce((s, p) => s + p.y, 0) / 4, r = Math.min(Math.max(w, h) * 0.018, Math.max(9, side * (kind === 'open' ? 0.075 : 0.1))), text = t('whichOne'), wide = r * 0.62 * (text.length + 1);
        return (
          <g key={key} data-k={kind} onClick={() => onPick(x)}>
            <path className="area" d={d} /><path className="under" d={d} /><path className="line" d={d} />
            {kind === 'open' ? <><rect x={cx - wide} y={cy - r} width={2 * wide} height={2 * r} rx={r} /><text x={cx} y={cy} fontSize={r * 1.2}>{text}</text></> : <><circle cx={cx} cy={cy} r={r} /><text x={cx} y={cy} fontSize={r * 1.3}>{kind === 'good' ? '✓' : '?'}</text></>}
          </g>
        );
      })}
    </svg>
  );
}
