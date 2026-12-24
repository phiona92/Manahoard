import { toCsv } from './csv.ts';
import type { Condition, Location, Stack } from './stock.ts';

const COND: Record<Condition, string> = { MT: 'mint', NM: 'near_mint', EX: 'excellent', GD: 'good', LP: 'light_played', PL: 'played', PO: 'poor' };
export interface CardInfo { name: string; setName: string; sid: string; rarity: string }

/** ManaBox's own columns, so the file can go back there. Like ManaBox, it names the English print's id. */
export function toManaBox(stacks: Stack[], places: Map<string, Location>, info: (s: Stack) => CardInfo | undefined, words: { unsorted: string; lent: string }): string {
  // Only if needed, because other apps do not know these columns.
  const extra = (['signed', 'proxy'] as const).filter((t) => stacks.some((s) => s.traits.includes(t)));
  const head = ['Binder Name', 'Binder Type', 'Name', 'Set code', 'Set name', 'Collector number', 'Foil', 'Rarity', 'Quantity', 'ManaBox ID', 'Scryfall ID', 'Purchase price', 'Misprint', 'Altered', 'Condition', 'Language', 'Purchase price currency', ...extra.map((t) => t[0]!.toUpperCase() + t.slice(1))];
  return toCsv([head, ...stacks.filter((s) => s.qty > 0).map((s) => {
    const p = places.get(s.loc);
    const i = info(s);
    const place = !p || p.kind === 'unsorted' ? words.unsorted : p.kind === 'lent' ? `${words.lent}: ${p.name}` : p.name;
    return [place, p?.kind === 'deck' ? 'deck' : 'binder', i?.name ?? s.name ?? '', s.set.toUpperCase(), i?.setName ?? '', s.cn, s.finish === 'nonfoil' ? 'normal' : s.finish, i?.rarity ?? '', s.qty, '', i?.sid ?? '',
      s.price ?? '', String(s.traits.includes('misprint')), String(s.traits.includes('altered')), COND[s.cond], s.lang, s.currency ?? '', ...extra.map((t) => String(s.traits.includes(t)))];
  })]);
}

/** Plain list that every deck site reads. */
export function toList(stacks: Stack[], name: (s: Stack) => string): string {
  const lines = new Map<string, number>();
  for (const s of stacks) if (s.qty > 0) {
    const l = `${name(s)} (${s.set.toUpperCase()}) ${s.cn}${s.finish === 'foil' ? ' *F*' : s.finish === 'etched' ? ' *E*' : ''}`;
    lines.set(l, (lines.get(l) ?? 0) + s.qty);
  }
  return [...lines].map(([l, n]) => `${n} ${l}`).join('\n') + '\n';
}
