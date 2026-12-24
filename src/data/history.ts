import { KEEP_DAYS, KEEP_PRICES } from '../domain/history.ts';
import { lines, useCatalog } from './client.ts';
import { db, useCollection } from './db.ts';

let timer: ReturnType<typeof setTimeout>;
/** Notes the value of the collection once per day of prices; later changes on the same day replace it. */
export function recordValue() {
  clearTimeout(timer);
  timer = setTimeout(() => void write().catch(() => undefined), 4000);
}
async function write() {
  const s = useCatalog.getState(), { tiles, ready } = useCollection.getState();
  if (s.state !== 'ready' || !ready || !tiles.length) return;
  const eur = new Map((await lines('en')).map((l) => [l.id, l.eur])), prices: Record<string, number> = {};
  let value = 0, cards = 0;
  for (const x of tiles) {
    const p = eur.get(x.id) ?? 0;
    if (p) prices[x.id] = Math.round(p * 100);
    for (const y of x.stacks) { cards += y.qty; if (!y.traits.includes('proxy')) value += y.qty * p; }
  }
  // Without a single price the file is probably still on its way.
  if (!Object.keys(prices).length) return;
  await db.history.put({ day: s.prices.slice(0, 10), value: Math.round(value * 100) / 100, cards, prices });
  const days = await db.history.orderBy('day').reverse().primaryKeys();
  await db.history.bulkDelete(days.slice(KEEP_DAYS));
  const old = days[KEEP_PRICES];
  if (old) await db.history.where('day').belowOrEqual(old).modify((d) => { delete d.prices; });
}
