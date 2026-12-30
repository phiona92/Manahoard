import { useState } from 'react';

const kept = new Map<string, string>();
/** Something pasted or typed that outlives its dialog, until it has been used or the app starts anew. */
export function useDraft(key: string): [string, (s: string) => void] {
  const [text, set] = useState(() => kept.get(key) ?? '');
  return [text, (s) => { if (s) kept.set(key, s); else kept.delete(key); set(s); }];
}
