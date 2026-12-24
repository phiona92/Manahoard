import { useEffect, useMemo, useState } from 'react';
import { offers, useCatalog } from '../data/client.ts';
import type { Offer } from '../data/client.ts';
import { commit, useCollection } from '../data/db.ts';
import { WISH, slot } from '../domain/decks.ts';
import type { Slot } from '../domain/decks.ts';
import { usePrefs } from '../store.ts';

export interface Wish { s: Slot; offer: Offer | undefined; /** Costs no more than the user would pay. */ cheap: boolean }
export function useWishes(): Wish[] {
  const slots = useCollection((s) => s.slots), prefer = usePrefs((s) => s.cards);
  const prices = useCatalog((s) => (s.state === 'ready' ? `${s.version} ${s.prices}` : null)), tiles = useCollection((s) => s.tiles);
  const list = useMemo(() => slots.filter((s) => s.deck === WISH).sort((a, b) => a.name.localeCompare(b.name)), [slots]);
  const key = JSON.stringify(list.map((s) => (s.exact && s.pin ? { name: s.name, ...s.pin } : { name: s.name })));
  const [got, set] = useState<Map<string, Offer>>(new Map());
  useEffect(() => {
    if (!prices || key === '[]') return;
    let live = true;
    const id = setTimeout(() => void offers(JSON.parse(key), prefer).then((r) => { if (live) set(new Map(r.map((x) => [x.name, x]))); }), 60);
    return () => { live = false; clearTimeout(id); };
  }, [key, prices, prefer, tiles]);
  return useMemo(() => list.map((s) => { const offer = got.get(s.name); return { s, offer, cheap: !!s.max && offer?.eur != null && offer.eur <= s.max }; }), [list, got]);
}

export const wishFor = (name: string) => useCollection.getState().slots.find((s) => s.deck === WISH && s.name === name);
export async function saveWish(name: string, p: { pin?: { set: string; cn: string }; exact?: boolean; max?: number; qty?: number }, label: string) {
  const old = wishFor(name), next = { max: old?.max, exact: old?.exact, ...p };
  await commit('edit', label, [], { slots: [{ ...slot(WISH, 'main', name, p.qty ?? old?.qty ?? 1, p.pin ?? old?.pin), ...(next.max ? { max: next.max } : {}), ...(next.exact ? { exact: true } : {}) }] });
}
