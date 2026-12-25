/** Where the app runs, as far as the safety of its data is concerned. */
export type Runs = 'ios' | 'mac' | 'android' | 'folder' | 'other';
/** move: cards lie where the browser clears them. first: the same, but still empty. install: cleared only when space runs low. sync: only here, but a folder could hold a copy. */
export type Notice = 'move' | 'first' | 'install' | 'sync';

export function runsOn(b: { ua: string; touch: number; folders: boolean }): Runs {
  if (/iPhone|iPad|iPod/.test(b.ua) || (/Macintosh/.test(b.ua) && b.touch > 1)) return 'ios';
  if (/Android/.test(b.ua)) return 'android';
  if (/Macintosh/.test(b.ua) && /Safari\//.test(b.ua) && !/Chrome|Chromium|Edg|OPR|Firefox/.test(b.ua)) return 'mac';
  return b.folders ? 'folder' : 'other';
}

const WEEK = 7 * 864e5;
/** Fewer cards are quickly entered again. */
export const WORTH = 50;
export interface Situation {
  runs: Runs; installed: boolean; cards: number;
  /** The browser promised not to clear the data; null while unknown. */ kept: boolean | null;
  /** Whether syncing is set up; null while unknown. */ synced: boolean | null;
  /** When each notice was closed. */ closed: Partial<Record<Notice, number>>;
}
export function noticeFor(s: Situation, now: number): Notice | null {
  if (s.runs === 'ios' || s.runs === 'mac') {
    if (s.installed) return null;
    if (!s.cards) return s.closed.first ? null : 'first';
    // The danger stays, so the notice comes back.
    return now - (s.closed.move ?? -Infinity) < WEEK ? null : 'move';
  }
  if (s.runs === 'android') return !s.installed && s.cards && s.kept === false && !s.closed.install ? 'install' : null;
  if (s.runs === 'folder') return s.cards >= WORTH && s.synced === false && !s.closed.sync ? 'sync' : null;
  return null;
}
