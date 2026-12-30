/** How the list of a deck is laid out: what stands together, and in which order. */
import { BOARDS, GROUPS, groupOf, roleOfTag } from './decks.ts';
import type { Facts, Row } from './decks.ts';
import type { Role } from './doctor.ts';
import type { Order } from './order.ts';

export const LOOKS = ['stack', 'text', 'table', 'grid'] as const;
export type DeckLook = (typeof LOOKS)[number];
export const GROUPINGS = ['role', 'type', 'mv', 'color', 'state', 'none'] as const;
export type Grouping = (typeof GROUPINGS)[number];
export type DeckSort = 'name' | 'mv' | 'price';
export interface DeckPrefs { look: DeckLook; group: Grouping; order: Order<DeckSort> }

export type State = 'here' | 'free' | 'busy' | 'missing';
const STATES: State[] = ['missing', 'busy', 'free', 'here'];
/** The worst that is true of any copy, so nothing that needs doing is overlooked. */
export const stateOf = (r: Row): State => (r.here + r.basic >= r.slot.qty ? 'here' : r.missing ? 'missing' : r.busy.length ? 'busy' : 'free');

/** A card stands in one group only, so with several roles the rarer and more telling one decides. */
const FIRST: Role[] = ['wipe', 'removal', 'ramp', 'draw'];
export const mainRole = (roles: Role[]): Role | undefined => FIRST.find((r) => roles.includes(r));

const COLORS = ['W', 'U', 'B', 'R', 'G', 'multi', 'none'];
const colorOf = (m: number) => (!m ? 'none' : m & (m - 1) ? 'multi' : COLORS[Math.log2(m)]!);
/** From here on, mana values share a group. */
export const MOST = 7;

/** Which group a card belongs to, and all groups there are in the order they are shown. Lands have neither a colour nor a mana value worth telling apart. */
const land = (f: Facts) => groupOf(f.type) === 'lands';
/** Before the name of a category that somebody made up. */
export const OWN = 'own:';
const KEYS: Record<Grouping, { of: (r: Row, f: Facts | undefined) => string; all: string[] }> = {
  role: { of: ({ slot: { tag } }, f) => { if (tag) return roleOfTag(tag) ?? OWN + tag; if (!f) return 'others'; const r = land(f) ? undefined : mainRole(f.roles); return r ?? groupOf(f.type); }, all: ['ramp', 'draw', 'removal', 'wipe', ...GROUPS] },
  type: { of: (_, f) => groupOf(f?.type ?? ''), all: GROUPS },
  mv: { of: (_, f) => (!f ? 'others' : land(f) ? 'lands' : String(Math.min(MOST, Math.floor(f.mv)))), all: [...Array.from({ length: MOST + 1 }, (_, i) => String(i)), 'lands', 'others'] },
  color: { of: (_, f) => (!f ? 'others' : land(f) ? 'lands' : colorOf(f.colors)), all: [...COLORS, 'lands', 'others'] },
  state: { of: stateOf, all: STATES },
  none: { of: () => 'main', all: ['main'] },
};

export interface Part { /** A board, or what the cards have in common. */ id: string; rows: Row[]; qty: number; /** Average mana value of the cards that are no lands; null if there are none. */ mv: number | null; /** What the cards with a known price cost. */ eur: number }

export function arrange(rows: Row[], facts: Map<string, Facts>, { group, order }: Pick<DeckPrefs, 'group' | 'order'>, price: (r: Row) => number | null = (r) => facts.get(r.slot.name)?.eur ?? null): Part[] {
  const named = new Map(rows.map((r) => [r, facts.get(r.slot.name)?.local ?? r.slot.name]));
  const value = (r: Row): number | null => { const f = facts.get(r.slot.name); return order.by === 'price' ? price(r) : order.by === 'mv' ? (f && !land(f) ? f.mv : null) : null; };
  const byName = (a: Row, b: Row) => named.get(a)!.localeCompare(named.get(b)!);
  // What has no price or no mana value stands last either way round.
  const sorted = [...rows].sort((a, b) => {
    if (order.by === 'name') return order.desc ? byName(b, a) : byName(a, b);
    const x = value(a), y = value(b);
    return (x === null ? 1 : 0) - (y === null ? 1 : 0) || (order.desc ? -1 : 1) * ((x ?? 0) - (y ?? 0)) || byName(a, b);
  });
  const { of, all } = KEYS[group], by = new Map<string, Row[]>();
  for (const r of sorted) {
    const id = r.slot.board === 'main' ? of(r, facts.get(r.slot.name)) : r.slot.board, list = by.get(id);
    if (list) list.push(r); else by.set(id, [r]);
  }
  const [first, , ...last] = BOARDS;
  const own = [...by.keys()].filter((id) => id.startsWith(OWN)).sort((a, b) => a.localeCompare(b));
  return [first!, ...own, ...all, ...last].flatMap((id): Part[] => {
    const list = by.get(id);
    if (!list) return [];
    const spells = list.filter((r) => { const f = facts.get(r.slot.name); return f && !land(f); }), n = spells.reduce((k, r) => k + r.slot.qty, 0);
    return [{ id, rows: list, qty: list.reduce((k, r) => k + r.slot.qty, 0), mv: n ? spells.reduce((k, r) => k + r.slot.qty * facts.get(r.slot.name)!.mv, 0) / n : null, eur: list.reduce((k, r) => k + r.slot.qty * (price(r) ?? 0), 0) }];
  });
}
