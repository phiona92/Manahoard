/** Whether the lands of a deck give the colours its cards ask for. No table of advice, just the odds of drawing them. */
import { colorsFrom, costOf, identity, rolesOf } from './doctor.ts';
import type { Info } from './doctor.ts';

export const COLORS = ['W', 'U', 'B', 'R', 'G'] as const;
export const BASIC_OF = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] as const;
/** Below this, a card is stuck in the hand too often. The weakest colours of precons lie around it, see docs/DECISIONS.md. */
export const ENOUGH = 0.75;

const logs = [0];
const log = (n: number) => { for (let i = logs.length; i <= n; i++) logs.push(logs[i - 1]! + Math.log(i)); return logs[n]!; };
const ways = (n: number, k: number) => (k < 0 || k > n ? -Infinity : log(n) - log(k) - log(n - k));
/** Exactly k of the `good` ones among `drawn` cards. */
const exactly = (all: number, good: number, drawn: number, k: number) => Math.exp(ways(good, k) + ways(all - good, drawn - k) - ways(all, drawn));

const known = new Map<string, number>();
/** Chance to have `pips` mana of one colour on the turn the card costs, given enough lands to pay for it at all. */
export function chance(deck: number, lands: number, sources: number, pips: number, turn: number): number {
  const s = Math.min(sources, lands), at = Math.max(turn, pips), key = [deck, lands, s, pips, at].join();
  let c = known.get(key);
  if (c === undefined) {
    let enough = 0, good = 0;
    // Seven cards and one more each turn, as everybody draws from the first turn on with several players.
    for (let l = at; l <= Math.min(lands, at + 7); l++) {
      const p = exactly(deck, lands, Math.min(deck, at + 7), l);
      enough += p;
      for (let k = pips; k <= l; k++) good += p * exactly(lands, s, l, k);
    }
    known.set(key, c = enough ? Math.min(1, good / enough) : 0);
  }
  return c;
}

/** Symbols of one colour alone in the cost of the front; what can be paid in another way asks for nothing. */
export const pipsOf = (mana: string) => { const front = mana.split(' // ')[0]!; return COLORS.map((c) => front.split(`{${c}}`).length - 1); };

export interface Need { color: number; /** Lands that give it, and other cards that do. */ lands: number; others: number; /** Symbols on all cards. */ pips: number;
  /** The card hardest to cast because of it. */ worst: { c: Info; pips: number; chance: number } | null; /** Cards that come too rarely in time. */ stuck: number; /** Lands it takes for the hardest card. */ enough: number }
export interface Mana { needs: Need[]; lands: number; /** A better share of the same number of basic lands, by name, if there is one. */ basics: Map<string, number> | null }
type Line = { c: Info; qty: number };

/** Reading a card text takes far longer than counting, and trying out other lands counts hundreds of times. */
const read = new WeakMap<Info, { land: boolean; ramp: boolean; from: Map<number, number>; pips: number[]; turn: number }>();
function look(c: Info, ci: number) {
  let r = read.get(c);
  if (!r) {
    const roles = rolesOf(c);
    // Nobody pays zero for X, so such cards are meant for two turns later.
    read.set(c, r = { land: roles[0] === 'land', ramp: roles.includes('ramp'), from: new Map(), pips: pipsOf(c.mana), turn: Math.max(1, Math.ceil(costOf(c))) + (c.mana.includes('{X}') ? 2 : 0) });
  }
  if (!r.from.has(ci)) r.from.set(ci, colorsFrom(c, ci));
  return { ...r, gives: r.from.get(ci)! };
}

export function manaOf(list: Line[], leaders: Info[], ci = identity(leaders)): Mana {
  const all = list.map((x) => ({ ...x, r: look(x.c, ci) })), land = all.filter((x) => x.r.land), rest = all.filter((x) => !x.r.land);
  const lands = land.reduce((n, x) => n + x.qty, 0), deck = Math.max(60, list.reduce((n, x) => n + x.qty, 0)), spells = [...leaders.map((c) => ({ c, r: look(c, ci) })), ...rest];
  const have = BASIC_OF.map((b) => land.filter((x) => x.c.name === b).reduce((n, x) => n + x.qty, 0));
  const needs = [0, 1, 2, 3, 4].flatMap((i): Need[] => {
    const pips = spells.reduce((n, x) => n + x.r.pips[i]!, 0);
    if (!(ci & (1 << i)) || !pips) return [];
    const sources = land.reduce((n, x) => n + (x.r.gives & (1 << i) ? x.qty : 0), 0);
    let worst: Need['worst'] = null, stuck = 0;
    for (const { c, r } of spells) if (r.pips[i]) { const k = chance(deck, lands, sources, r.pips[i]!, r.turn); if (k < ENOUGH) stuck++; if (!worst || k < worst.chance) worst = { c, pips: r.pips[i]!, chance: k }; }
    let enough = sources;
    if (worst) while (enough < lands && chance(deck, lands, enough, worst.pips, look(worst.c, ci).turn) < ENOUGH) enough++;
    return [{ color: i, lands: sources, others: rest.reduce((n, x) => n + (x.r.ramp && x.r.gives & (1 << i) ? x.qty : 0), 0), pips, worst, stuck, enough }];
  });

  const used = needs.map((n) => n.color), total = have.reduce((a, b) => a + b, 0);
  if (used.length < 2 || total < 2 || !needs.some((n) => n.stuck)) return { needs, lands, basics: null };
  // Many cards ask for the same, so each demand is judged once.
  const asks = needs.map((n) => { const m = new Map<string, [pips: number, turn: number, cards: number]>(); for (const { r } of spells) if (r.pips[n.color]) { const k = `${r.pips[n.color]} ${r.turn}`, a = m.get(k); if (a) a[2]++; else m.set(k, [r.pips[n.color]!, r.turn, 1]); } return [...m.values()]; });
  const fixed = needs.map((n) => n.lands - have[n.color]!);
  const judge = (basics: number[]) => {
    let stuck = 0, risk = 0;
    asks.forEach((a, i) => { let low = 1; for (const [pips, turn, cards] of a) { const k = chance(deck, lands, fixed[i]! + basics[used[i]!]!, pips, turn); if (k < ENOUGH) stuck += cards; low = Math.min(low, k); } risk += Math.max(0, 0.9 - low) * 4; });
    return { stuck, sum: stuck + risk };
  };
  // From the present share, one land at a time to where it helps most, as long as it helps.
  let best = [...have], now = judge(have);
  const before = now.stuck;
  for (let step = 0; step < total; step++) {
    let next: number[] | null = null, low = now;
    for (const a of [0, 1, 2, 3, 4]) if (best[a]! > (used.includes(a) ? 1 : 0)) for (const b of used) if (a !== b) { const x = best.map((n, i) => n - Number(i === a) + Number(i === b)), j = judge(x); if (j.sum < low.sum - 0.05) { low = j; next = x; } }
    if (!next) break;
    best = next;
    now = low;
  }
  // Shifting lands around for a percent or two is not worth anybody's time.
  return { needs, lands, basics: now.stuck < before ? new Map(best.flatMap((n, i) => (n || have[i] ? [[BASIC_OF[i]!, n] as const] : []))) : null };
}
