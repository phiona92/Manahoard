import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';

/** Result of a database query that follows every change. */
export function useLiveQuery<T>(query: () => Promise<T>, deps: unknown[]): T | undefined {
  const [v, set] = useState<T>();
  useEffect(() => {
    const s = liveQuery(query).subscribe({ next: set, error: () => undefined });
    return () => s.unsubscribe();
    // The caller names what the query depends on.
    // eslint-disable-next-line
  }, deps);
  return v;
}
