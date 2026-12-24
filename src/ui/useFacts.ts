import { useEffect, useState } from 'react';
import { facts, useCatalog } from '../data/client.ts';
import type { Facts } from '../domain/decks.ts';
import { usePrefs } from '../store.ts';

/** Catalogue entries for the given names; keeps the last answer while a new one is on its way. */
export const useFacts = (names: string[]) => useFactsOf(names).map;
export function useFactsOf(names: string[]): { map: Map<string, Facts>; /** The answer belongs to exactly these names. */ ready: boolean } {
  const prefer = usePrefs((s) => s.cards);
  const version = useCatalog((s) => (s.state === 'ready' ? s.version : null));
  const [{ map, of }, set] = useState<{ map: Map<string, Facts>; of: string }>({ map: new Map(), of: '' });
  const key = [...new Set(names)].sort().join('\n');
  useEffect(() => {
    if (!version || !key) return;
    let live = true;
    void facts(key.split('\n'), prefer).then((f) => { if (live) set({ map: new Map(f.map((x) => [x.name, x])), of: key }); });
    return () => { live = false; };
  }, [key, prefer, version]);
  return { map, ready: of === key };
}
