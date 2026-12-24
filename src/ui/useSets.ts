import { useEffect, useState } from 'react';
import { sets, useCatalog } from '../data/client.ts';

export interface SetInfo { code: string; name: string; released: string }
let known: { version: string; at: Map<string, SetInfo> } | null = null;
/** Names of all sets, once the catalogue is there. */
export function useSets(): Map<string, SetInfo> {
  const version = useCatalog((s) => (s.state === 'ready' ? s.version : null));
  const [at, set] = useState(known?.at ?? new Map<string, SetInfo>());
  useEffect(() => {
    if (!version) return;
    if (known?.version === version) return set(known.at);
    let live = true;
    void sets().then((l) => { known = { version, at: new Map(l.map((s) => [s.code, s])) }; if (live) set(known.at); });
    return () => { live = false; };
  }, [version]);
  return at;
}
