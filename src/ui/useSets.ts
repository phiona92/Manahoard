import { useEffect, useState } from 'react';
import { setSizes, sets, useCatalog } from '../data/client.ts';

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

export type SetSize = Awaited<ReturnType<typeof setSizes>>[number];
let counted: { version: string; list: SetSize[] } | null = null;
/** How many cards and tokens each set has; asked for once per catalogue. */
export function useSizes(wanted = true): SetSize[] {
  const version = useCatalog((s) => (s.state === 'ready' ? s.version : null));
  const [list, set] = useState<SetSize[]>(counted?.list ?? []);
  useEffect(() => {
    if (!version || !wanted) return;
    if (counted?.version === version) return set(counted.list);
    let live = true;
    void setSizes().then((l) => { counted = { version, list: l }; if (live) set(l); });
    return () => { live = false; };
  }, [version, wanted]);
  return list;
}
/** Token sets are shown with the set they come from. */
export const homeOf = (code: string, names: Map<string, SetInfo>) => (code[0] === 't' && names.has(code.slice(1)) && / Tokens$/.test(names.get(code)?.name ?? '') ? code.slice(1) : code);
