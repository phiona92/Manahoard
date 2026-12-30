import { useEffect, useMemo, useState } from 'react';
import { searchDeck } from '../data/client.ts';
import type { DeckFound } from '../data/catalog.ts';
import { useCollection } from '../data/db.ts';
import { nameOf, rowsOf, unlisted } from '../domain/decks.ts';
import type { Pull, Row } from '../domain/decks.ts';
import { tileId } from '../domain/stock.ts';

/** What a deck shows right now. */
export interface DeckShown { rows: Row[]; /** In the deck, but not on its list. */ extra: Pull[]; /** Cards that match and cards there are; null if nothing is searched for. */ found: { n: number; of: number } | null; unknown: string[] }
const sum = (rows: Row[], extra: Pull[]) => [...rows.map((r) => r.slot.qty), ...extra.map((x) => x.qty)].reduce((n, x) => n + x, 0);

/** The search and the filters of the page, applied to an open deck. It has to be asked after the worker has heard of the cards. */
export function useDeckShown(deck: string | null, query: string, ready: boolean): DeckShown | null {
  const { decks, stock, tiles } = useCollection();
  const all = useMemo(() => {
    if (!deck) return null;
    const st = decks.decks.get(deck), rows = rowsOf(deck, st, stock.values());
    return { rows, extra: st?.rows.length ? unlisted(deck, st, stock.values()) : [] };
  }, [deck, decks, stock]);
  const [hit, setHit] = useState<{ asked: string; f: DeckFound } | null>(null), asked = `${deck} ${query}`;
  useEffect(() => {
    if (!deck || !all || !query || !ready) return;
    let live = true;
    void searchDeck(query, deck, all.rows.filter((r) => !r.here).map((r) => r.slot.name)).then((f) => { if (live) setHit({ asked, f }); });
    return () => { live = false; };
  }, [asked, all, tiles, ready]);
  return useMemo(() => {
    if (!all) return null;
    // While somebody types, the last answer stays until the next one is there.
    const f = query && hit?.asked.startsWith(`${deck} `) ? hit.f : null;
    if (!f) return { ...all, found: null, unknown: [] };
    const ids = new Set(f.tiles), names = new Set(f.names);
    for (const s of stock.values()) if (s.loc === deck && ids.has(tileId(s))) names.add(nameOf(s));
    const rows = all.rows.filter((r) => names.has(r.slot.name)), extra = all.extra.filter((x) => ids.has(tileId(x.stack)));
    return { rows, extra, found: { n: sum(rows, extra), of: sum(all.rows, all.extra) }, unknown: f.unknown };
  }, [all, hit, query, deck, stock]);
}
