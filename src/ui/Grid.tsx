import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { rows } from '../data/client.ts';
import type { Found, Row } from '../data/catalog.ts';
import { CardArt } from './CardArt.tsx';

const PAGE = 60;
const CAPTION = 24;

/** Only the visible rows exist; card details are fetched in pages as they come into view. */
export function Grid({ found, prefer, onOpen, selected }: { found: Found; prefer: string; onOpen: (o: number, p: number) => void; selected: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const phone = width < 600;
  const gap = phone ? 12 : 22;
  const pad = phone ? 16 : 24;
  const inner = Math.max(0, width - 2 * pad);
  const cols = phone ? 3 : Math.max(3, Math.floor((inner + gap) / (156 + gap)));
  const cardW = (inner - gap * (cols - 1)) / cols;
  const rowH = Math.round((cardW * 88) / 63) + CAPTION + gap;
  const v = useVirtualizer({ count: Math.ceil(found.ids.length / cols), getScrollElement: () => box.current, estimateSize: () => rowH, overscan: 3 });
  useEffect(() => v.measure(), [v, rowH]);
  useEffect(() => { box.current?.scrollTo(0, 0); }, [found]);

  const [data, setData] = useState<{ of: Found; at: Map<number, Row> }>({ of: found, at: new Map() });
  const asked = useRef<{ of: Found; prefer: string; pages: Set<number> }>({ of: found, prefer, pages: new Set() });
  const visible = v.getVirtualItems();
  const first = Math.floor(((visible[0]?.index ?? 0) * cols) / PAGE);
  const last = Math.floor((((visible.at(-1)?.index ?? 0) + 1) * cols - 1) / PAGE);
  useEffect(() => {
    if (asked.current.of !== found || asked.current.prefer !== prefer) asked.current = { of: found, prefer, pages: new Set() };
    const mine = asked.current;
    for (let p = first; p <= last; p++) {
      if (mine.pages.has(p) || p * PAGE >= found.ids.length) continue;
      mine.pages.add(p);
      const from = p * PAGE;
      void rows(found.ids.slice(from, from + PAGE), found.prints.slice(from, from + PAGE), prefer).then((r) => {
        if (asked.current !== mine) return;
        setData((d) => { const at = new Map(d.of === found ? d.at : []); r.forEach((x, i) => at.set(from + i, x)); return { of: found, at }; });
      });
    }
  }, [found, prefer, first, last]);

  return (
    <div className="scroll" ref={box}>
      <div className="grid" style={{ height: v.getTotalSize(), margin: `0 ${pad}px` }}>
        {width > 0 && visible.map((line) => (
          <div key={line.key} className="line" style={{ transform: `translateY(${line.start}px)`, gridTemplateColumns: `repeat(${cols}, ${cardW}px)`, columnGap: gap }}>
            {Array.from({ length: Math.min(cols, found.ids.length - line.index * cols) }, (_, i) => {
              const n = line.index * cols + i;
              const r = data.of === found ? data.at.get(n) : undefined;
              const id = found.ids[n]!;
              return r ? (
                <button key={id} className="tile" aria-pressed={selected === id} aria-label={`${r.local ?? r.name}, ${r.set.toUpperCase()} ${r.cn}`} onClick={() => onOpen(id, r.p)}>
                  <CardArt sid={r.sid} name={r.local ?? r.name} type={r.localType || r.type} img={r.img} />
                  <span className="caption">{r.set.toUpperCase()} · {r.lang.toUpperCase()}</span>
                </button>
              ) : <div key={id} className="tile"><span className="art wait" /></div>;
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
