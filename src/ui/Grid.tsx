import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react';
import type { ReactNode } from 'react';
import { ownedRows, rows } from '../data/client.ts';
import type { Found, OwnedFound, OwnedRow, Row } from '../data/catalog.ts';
import type { Tile } from '../domain/stock.ts';
import { stylesOf } from '../data/schema.ts';
import { euro, t } from '../i18n.ts';
import { PHONE, usePrefs } from '../store.ts';
import { CardArt } from './CardArt.tsx';
import { useMedia } from './controls.tsx';
import { OwnedTile } from './OwnedTile.tsx';
import { useHere, useKeptScroll } from './Pages.tsx';

const PAGE = 60;
export interface Cell { w: number; phone: boolean }
interface Shape { /** Narrowest tile on large screens. */ min: number; gap: number; height: (c: Cell) => number }

/** Only visible lines exist, and details are fetched in pages as they come into view. */
function Virtual<R>({ count, of, at, shape, load, children }: { count: number; /** What was asked for; the same question finds its place again. */ at: string; /** A new value starts again from the top. */ of: unknown; shape: Shape; load: (from: number, to: number) => Promise<R[]>; children: (i: number, row: R | undefined, c: Cell) => ReactNode }) {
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

  const phone = useMedia(PHONE) || width < 600;
  const gap = phone ? 6 : shape.gap;
  const pad = phone ? 14 : 24;
  const inner = Math.max(0, width - 2 * pad);
  const cols = phone ? Math.max(3, Math.floor(inner / 124)) : Math.max(2, Math.floor((inner + gap) / (shape.min + gap)));
  const cell: Cell = { w: (inner - gap * (cols - 1)) / cols, phone };
  const rowH = Math.round(shape.height(cell));
  const v = useVirtualizer({ count: Math.ceil(count / cols), getScrollElement: () => box.current, estimateSize: () => rowH, overscan: 3 });
  useEffect(() => v.measure(), [v, rowH]);
  useKeptScroll(box, `${useHere()}|${at}`, width > 0);

  const [data, setData] = useState<{ of: unknown; at: Map<number, R> }>({ of, at: new Map() });
  const asked = useRef<{ of: unknown; pages: Set<number> }>({ of, pages: new Set() });
  const visible = v.getVirtualItems();
  const first = Math.floor(((visible[0]?.index ?? 0) * cols) / PAGE);
  const last = Math.floor((((visible.at(-1)?.index ?? 0) + 1) * cols - 1) / PAGE);
  useEffect(() => {
    if (asked.current.of !== of) asked.current = { of, pages: new Set() };
    const mine = asked.current;
    for (let p = first; p <= last; p++) {
      if (mine.pages.has(p) || p * PAGE >= count) continue;
      mine.pages.add(p);
      void load(p * PAGE, Math.min(count, (p + 1) * PAGE)).then((r) => {
        if (asked.current !== mine) return;
        setData((d) => { const at = new Map(d.of === of ? d.at : []); r.forEach((x, i) => at.set(p * PAGE + i, x)); return { of, at }; });
      });
    }
  }, [of, count, first, last, load]);

  return (
    <div className="scroll" ref={box}>
      <div className="grid" style={{ height: v.getTotalSize(), margin: `0 ${pad}px` }}>
        {width > 0 && visible.map((line) => (
          <div key={line.key} className="line" style={{ transform: `translateY(${line.start}px)`, gridTemplateColumns: `repeat(${cols}, ${cell.w}px)`, columnGap: gap }}>
            {Array.from({ length: Math.max(0, Math.min(cols, count - line.index * cols)) }, (_, i) => {
              const n = line.index * cols + i;
              return children(n, data.of === of ? data.at.get(n) : undefined, cell);
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

const CATALOG: Shape = { min: 156, gap: 22, height: ({ w, phone }) => (w * 88) / 63 + 24 + 17 + 15 + (phone ? 12 : 22) };

export function CatalogGrid({ at, found, prefer, owned, alone, onOpen }: { at: string; found: Found; prefer: string; /** Versions stand on their own, so each says what it is. */ alone?: boolean; owned: (r: Row, cns?: string) => number; onOpen: (o: number, p: number) => void }) {
  const prices = usePrefs((s) => s.prices);
  const [load] = useState(() => new WeakMap<Found, (a: number, b: number) => Promise<Row[]>>());
  if (!load.has(found)) load.set(found, (a, b) => rows(found.ids.slice(a, b), found.prints.slice(a, b), prefer));
  return (
    <Virtual<Row> at={at} count={found.ids.length} of={found} shape={CATALOG} load={load.get(found)!}>
      {(i, r) => {
        const o = found.ids[i]!, id = `${o}-${found.prints[i]}`;
        if (!r) return <div key={id} className="tile"><span className="art wait" /></div>;
        const cns = found.cns?.[i], n = owned(r, cns), versions = cns?.split('|').length ?? 1, style = stylesOf(r.flags)[0];
        const edition = versions > 1 ? t('nVersions', { n: versions }) : alone ? `${r.set.toUpperCase()} ${r.cn}` : `${r.set.toUpperCase()} · ${r.lang.toUpperCase()}`;
        return (
          <button key={id} className="tile" aria-label={`${r.local ?? r.name}, ${r.set.toUpperCase()} ${r.cn}`} onClick={() => onOpen(o, r.p)}>
            <span className="card"><CardArt sid={r.sid} name={r.local ?? r.name} type={r.localType || r.type} img={r.img} />{n ? <span className="badge">×{n}</span> : null}</span>
            <span className="name">{r.local ?? r.name}</span>
            <span className="caption"><span>{edition}</span>{prices && <span className="price">{r.eur !== null ? euro(r.eur) : r.eurAny !== null ? t('fromPrice', { p: euro(r.eurAny) }) : '–'}</span>}</span>
            <span className="style">{alone && style ? t(`style_${style}`) : ''}</span>
          </button>
        );
      }}
    </Virtual>
  );
}

/** Rail on the left, deck tabs on the right; both keep their room, so nothing ever jumps. */
export const RAIL = 48, TABS = 24;
const OWNED: Shape = { min: 216, gap: 0, height: ({ w, phone }) => ((phone ? w - 18 : Math.min(w - RAIL - TABS, 160)) * 88) / 63 + 17 + (phone ? 54 : 62) };

export function OwnedGrid({ at, found, tiles, place }: { at: string; found: OwnedFound; tiles: Map<string, Tile>; place: string | null }) {
  const [load] = useState(() => new WeakMap<OwnedFound, (a: number, b: number) => Promise<(OwnedRow | null)[]>>());
  const piles = useMemo(() => found.piles && new Set(found.piles), [found]);
  if (!load.has(found)) load.set(found, (a, b) => ownedRows(found.tiles.slice(a, b).map((id) => found.groups?.[id]?.tiles[0] ?? id)));
  return (
    <Virtual<OwnedRow | null> at={at} count={found.tiles.length} of={found} shape={OWNED} load={load.get(found)!}>
      {(i, r, cell) => {
        const tile = tiles.get(found.tiles[i]!);
        return tile ? <OwnedTile key={tile.id} tile={tile} row={r ?? undefined} group={found.groups?.[tile.id]} place={place} piles={piles} cell={cell} order={found.tiles} /> : null;
      }}
    </Virtual>
  );
}
