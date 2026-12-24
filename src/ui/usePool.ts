import { useEffect, useState } from 'react';
import { infos, useCatalog } from '../data/client.ts';
import { useCollection } from '../data/db.ts';
import type { Info } from '../domain/doctor.ts';
import { usePrefs } from '../store.ts';

/** The whole collection as the deck doctor reads it. */
export function usePool(): Info[] | null {
  const prefer = usePrefs((s) => s.cards), tiles = useCollection((s) => s.tiles), slots = useCollection((s) => s.slots);
  const ready = useCatalog((s) => s.state === 'ready');
  const [pool, set] = useState<Info[] | null>(null);
  // The worker hears of changes a moment later than this page does.
  useEffect(() => { if (!ready) return; let live = true; const id = setTimeout(() => void infos(null, prefer).then((r) => { if (live) set(r); }), 60); return () => { live = false; clearTimeout(id); }; }, [ready, prefer, tiles, slots]);
  return pool;
}
export function useInfos(names: string[]): Map<string, Info> {
  const prefer = usePrefs((s) => s.cards), ready = useCatalog((s) => s.state === 'ready');
  const [map, set] = useState<Map<string, Info>>(new Map());
  const key = [...new Set(names)].sort().join('\n');
  useEffect(() => { if (!ready || !key) return; let live = true; void infos(key.split('\n'), prefer).then((r) => { if (live) set(new Map(r.map((x) => [x.name, x]))); }); return () => { live = false; }; }, [key, prefer, ready]);
  return map;
}
