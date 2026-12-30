/**
 * Many translated cards come without their type line. The words for it are known from all the others, so they are
 * learned from those: "Creature — Elf Druid" and "Kreatur — Elf, Druide" say what Elf and Druid are called.
 */
const DASH = ' — ', SIDES = ' // ';
const words = (s: string) => s.split(/[,、・／/]\s*|\s+/).filter(Boolean);

export class TypeWords {
  private front = new Map<string, Map<string, number>>();
  private sub = new Map<string, Map<string, number>>();

  learn(english: string, local: string) {
    const a = english.split(SIDES), b = local.split(SIDES);
    if (a.length !== b.length) return;
    a.forEach((x, i) => {
      const [f, s] = x.split(DASH), [g, t] = b[i]!.split(DASH);
      // Without subtypes on one side only, the line is from times when it was worded quite differently.
      if (!f || !g || !s !== !t) return;
      note(this.front, f, g);
      const en = words(s ?? ''), to = words(t ?? '');
      if (en.length === to.length) en.forEach((w, k) => note(this.sub, w, to[k]!));
    });
  }

  /** Empty if the line cannot be told. A subtype nobody has translated yet stays as it is. */
  translate(english: string): string {
    const sides = english.split(SIDES).map((x) => {
      const [f, s] = x.split(DASH), g = best(this.front.get(f!));
      return g && [g, s && words(s).map((w) => best(this.sub.get(w)) ?? w).join(', ')].filter(Boolean).join(DASH);
    });
    return sides.every(Boolean) ? sides.join(SIDES) : '';
  }
}
function note(all: Map<string, Map<string, number>>, k: string, v: string) {
  const m = all.get(k) ?? new Map<string, number>();
  if (!all.has(k)) all.set(k, m);
  m.set(v, (m.get(v) ?? 0) + 1);
}
const best = (m?: Map<string, number>) => m && [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
