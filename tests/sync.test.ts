import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Clock } from '../src/domain/clock.ts';
import { isNumbered, isSyncFile, merge, meet, newest, same, strangers } from '../src/domain/sync.ts';
import type { State } from '../src/domain/sync.ts';
import { stockOf } from '../src/domain/stock.ts';

const none = (): State => ({ moves: [], batches: [], locations: [], slots: [] });
const key = (loc = 'unsorted') => `aaa|1|en|nonfoil|NM||${loc}`;
const stock = (s: State) => [...stockOf(s.moves).values()].map((x) => `${x.qty} ${x.loc}`).sort();

/** A device as the app behaves: every change is stamped, everything seen moves the clock on. */
class Device {
  s = none(); clock: Clock; time = 1; n = 0; name: string;
  constructor(name: string) { this.name = name; this.clock = new Clock(name, () => this.time); }
  commit(from: string | null, to: string | null, qty = 1, id = `${this.name}${this.n++}`) {
    const at = this.clock.next();
    this.s = { ...this.s, batches: [...this.s.batches.filter((b) => b.id !== id), { id, at, kind: 'move', label: '' }], moves: [...this.s.moves, { id: `${id}/0`, batch: id, at, qty, from: from && key(from), to: to && key(to) }] };
  }
  place(id: string, name: string, deleted?: boolean) { this.s = { ...this.s, locations: [...this.s.locations.filter((l) => l.id !== id), { id, kind: 'box', name, at: this.clock.next(), ...(deleted ? { deleted } : {}) }] }; }
  wipe() { this.s = { ...none(), resetAt: this.clock.next() }; }
  meet(o: State) { this.s = merge(this.s, o); this.clock.see(newest(o)); }
}
const swap = (a: Device, b: Device) => { a.meet(b.s); b.meet(a.s); };

describe('merging two devices', () => {
  it('adds up what both did offline', () => {
    const a = new Device('a'), b = new Device('b');
    a.commit(null, 'unsorted', 3); swap(a, b);
    a.commit('unsorted', 'box'); b.commit('unsorted', 'deck'); b.commit(null, 'unsorted', 2);
    swap(a, b);
    expect(same(a.s, b.s)).toBe(true);
    expect(stock(a.s)).toEqual(['1 box', '1 deck', '3 unsorted']);
  });
  it('counts the same file imported on both only once', () => {
    const a = new Device('a'), b = new Device('b');
    b.time = 5;
    a.commit(null, 'unsorted', 4, 'import-x-0'); b.commit(null, 'unsorted', 4, 'import-x-0');
    expect(strangers(a.s, b.s)).toBe(false);
    swap(a, b);
    expect([stock(a.s), stock(b.s)]).toEqual([['4 unsorted'], ['4 unsorted']]);
  });
  it('takes only one of two imports that came out differently', () => {
    const a = new Device('a'), b = new Device('b');
    a.commit(null, 'unsorted', 4, 'import-x-0');
    a.s.moves.push({ ...a.s.moves[0]!, id: 'import-x-0/1', qty: 9 });
    b.time = 5; b.commit(null, 'unsorted', 1, 'import-x-0');
    swap(a, b);
    expect([stock(a.s), stock(b.s)]).toEqual([['1 unsorted'], ['1 unsorted']]);
  });
  it('shows a card moved to two places below zero instead of making one up', () => {
    const a = new Device('a'), b = new Device('b');
    a.commit(null, 'box'); swap(a, b);
    a.commit('box', 'x'); b.commit('box', 'y'); swap(a, b);
    expect(stock(a.s)).toEqual(['-1 box', '1 x', '1 y']);
  });
  it('carries a deletion over, but keeps what was added later', () => {
    const a = new Device('a'), b = new Device('b');
    a.place('box', 'Box'); a.commit(null, 'box', 5); swap(a, b);
    a.time = 10; a.wipe();
    b.time = 20; b.commit(null, 'box', 2);
    swap(a, b);
    expect(same(a.s, b.s)).toBe(true);
    expect(stock(a.s)).toEqual(['2 box']);
    expect(a.s.locations.map((l) => l.name)).toEqual(['Box']);
    a.wipe(); swap(a, b);
    expect(b.s).toMatchObject({ moves: [], batches: [], locations: [] });
  });
  it('lets the later name win', () => {
    const a = new Device('a'), b = new Device('b');
    a.place('box', 'One'); swap(a, b); a.time = 5; a.place('box', 'Two'); b.time = 9; b.place('box', 'Three'); swap(a, b);
    expect([a.s, b.s].map((s) => s.locations[0]!.name)).toEqual(['Three', 'Three']);
  });
  it('ends the same whatever happens and whoever meets whom', () => {
    const act = fc.record({ who: fc.nat(2), what: fc.constantFrom('add', 'move', 'place', 'gone', 'wipe', 'meet', 'import'), x: fc.nat(2), t: fc.nat(3) });
    return fc.assert(fc.property(fc.array(act, { maxLength: 30 }), (acts) => {
      const d = ['a', 'b', 'c'].map((n) => new Device(n)), L = ['p', 'q', 'r'];
      for (const { who, what, x, t } of acts) {
        const me = d[who]!; me.time += t;
        // Nobody can put cards into a folder they do not know.
        const spot = (k: number) => { const id = L[k % 3]!; if (!me.s.locations.some((l) => l.id === id)) me.place(id, id); return id; };
        if (what === 'add') me.commit(null, spot(x), x + 1);
        if (what === 'move') me.commit(spot(x), spot(x + 1));
        if (what === 'place') me.place(L[x]!, `${me.name}${t}`);
        if (what === 'gone') me.place(L[x]!, '', true);
        if (what === 'wipe') me.wipe();
        if (what === 'import' && !me.s.batches.some((b) => b.id === 'import')) me.commit(null, spot(x), x + 1, 'import');
        if (what === 'meet') me.meet(d[x]!.s);
      }
      const [a, b, c] = d.map((y) => y.s) as [State, State, State];
      const orders = [merge(merge(a, b), c), merge(c, merge(b, a)), merge(a, merge(c, b)), merge(merge(a, c), b)], all = orders[0]!;
      for (const o of orders) {
        // Names of folders older than a deletion may depend on the order, cards never do.
        expect(same({ ...o, locations: [] }, { ...all, locations: [] })).toBe(true);
        expect(stock(o)).toEqual(stock(all));
        for (const s of stockOf(o.moves).values()) expect(o.locations.some((l) => l.id === s.loc)).toBe(true);
        expect(same(merge(o, a), merge(merge(o, a), a))).toBe(true);
      }
      // Once everyone has met everyone, all agree on everything.
      const [x, y, z] = d as [Device, Device, Device];
      swap(x, y); swap(y, z); swap(z, x); swap(x, y); swap(y, z);
      expect(same(x.s, y.s) && same(y.s, z.s)).toBe(true);
    }), { numRuns: 1000 });
  });
});

it('knows its file and the copies cloud services make of it', () => {
  expect(['Manahoard.json', 'Manahoard (1).json', 'Manahoard 2.json', 'Manahoard-LAPTOP.json', 'manahoard-2026-12-24.json', 'Manahoard.json.tmp', 'Other.json', 'Manahoards.json'].map(isSyncFile)).toEqual([true, true, true, true, false, false, false, false]);
});
it('tells numbered copies from those someone may have named', () => {
  expect(['Manahoard 2.json', 'Manahoard (1).json', 'Manahoard(3).json', 'Manahoard.json', 'Manahoard-LAPTOP.json', 'Manahoard alt.json', 'Manahoard 2026.json', 'manahoard-2026-12-24.json'].map(isNumbered)).toEqual([true, true, true, false, false, false, false, false]);
});

describe('two collections meeting for the first time', () => {
  const join = (a: Device, b: Device) => { a.clock.see(newest(b.s)); a.s = meet(a.s, b.s, () => a.clock.next()); b.meet(a.s); a.meet(b.s); };
  it('leaves everything in place when the one that joins was emptied before', () => {
    const pc = new Device('p'), phone = new Device('h');
    pc.commit(null, 'unsorted', 9); phone.time = 5; phone.commit(null, 'box', 1); phone.wipe();
    join(phone, pc);
    expect([stock(phone.s), stock(pc.s)]).toEqual([['9 unsorted'], ['9 unsorted']]);
  });
  it('and when the other one was, whichever of them has cards', () => {
    const pc = new Device('p'), phone = new Device('h');
    phone.commit(null, 'box', 2); phone.commit('box', 'unsorted'); pc.time = 5; pc.wipe(); pc.commit(null, 'unsorted', 9);
    expect(strangers(phone.s, pc.s)).toBe(true);
    join(phone, pc);
    expect([stock(phone.s), stock(pc.s)]).toEqual([['1 box', '10 unsorted'], ['1 box', '10 unsorted']]);
    expect(same(phone.s, pc.s)).toBe(true);
  });
  it('keeps what came after a backup that the other one has put back', () => {
    const pc = new Device('p'), phone = new Device('h');
    pc.commit(null, 'unsorted', 9);
    // Going back to a backup gives everything new times after a reset, see `restore`.
    phone.time = 5; const resetAt = phone.clock.next(), at = phone.clock.next();
    phone.s = { ...pc.s, moves: pc.s.moves.map((m) => ({ ...m, at })), batches: pc.s.batches.map((b) => ({ ...b, at })), resetAt };
    pc.commit(null, 'box', 2);
    expect(strangers(phone.s, pc.s)).toBe(true);
    for (const [a, b] of [[phone, pc], [pc, phone]] as const) {
      const was = [a.s, b.s] as const;
      join(a, b);
      expect([stock(a.s), stock(b.s)]).toEqual([['2 box', '9 unsorted'], ['2 box', '9 unsorted']]);
      [a.s, b.s] = was;
    }
  });
});
