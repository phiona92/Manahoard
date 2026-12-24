import { useEffect, useState } from 'react';
import { facts, useCatalog } from '../data/client.ts';
import type { Facts } from '../domain/decks.ts';
import { usePrefs } from '../store.ts';

/** Catalogue entries for the given names; keeps the last answer while a new one is on its way. */
export function useFacts(names: string[]): Map<string, Facts> {
  const prefer = usePrefs((s) => s.cards);
  const version = useCatalog((s) => (s.state === 'ready' ? s.version : null));
  const [map, set] = useState<Map<string, Facts>>(new Map());
  const key = [...new Set(names)].sort().join('\n');
  useEffect(() => {
    if (!version || !key) return;
    let live = true;
    void facts(key.split('\n'), prefer).then((f) => { if (live) set(new Map(f.map((x) => [x.name, x]))); });
    return () => { live = false; };
  }, [key, prefer, version]);
  return map;
}
