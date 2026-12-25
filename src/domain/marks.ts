/** Where a range starts: the card clicked last, whether that marked it, and what was marked right after. */
export interface Pivot { id: string; on: boolean; base: string[]; /** The marks this led to. Any others mean that something else changed them since. */ marks: string[] }

export function toggled(marks: string[] | null, id: string): Pivot {
  const on = !marks?.includes(id), base = on ? [...(marks ?? []), id] : marks!.filter((x) => x !== id);
  return { id, on, base, marks: base };
}
/**
 * Everything between the pivot and this card gets what the pivot got, as with Shift in a spreadsheet. The pivot stays,
 * so another click makes the range larger or smaller. Null if there is nothing to start from.
 */
export function ranged(pivot: Pivot | null, id: string, order: string[]): Pivot | null {
  const a = pivot ? order.indexOf(pivot.id) : -1, b = order.indexOf(id);
  if (!pivot || a < 0 || b < 0) return null;
  const range = order.slice(Math.min(a, b), Math.max(a, b) + 1), inside = new Set(range);
  const rest = pivot.base.filter((x) => !inside.has(x));
  return { ...pivot, marks: pivot.on ? [...rest, ...range] : rest };
}
