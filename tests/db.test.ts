import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { slot } from '../src/domain/decks.ts';
import { absorb, adopt, applyPlan, commit, db, deleteCollection, deleteLocation, inTurn, openCollection, rankDecks, readSnapshot, redo, restore, saveLocation, snapshot, undo, useCollection } from '../src/data/db.ts';

const key = (loc = 'unsorted', cn = '1') => `aaa|${cn}|en|nonfoil|NM||${loc}`;
const cards = () => [...useCollection.getState().stock.values()].map((s) => `${s.qty} ${s.key}`).sort();
const until = (want: string[]) => vi.waitFor(() => expect(cards()).toEqual(want));
const add = (qty: number, loc?: string, cn?: string) => commit('add', 'Fox', [{ qty, from: null, to: key(loc, cn) }]);

beforeEach(async () => {
  await openCollection();
  await Promise.all([db.moves.clear(), db.batches.clear(), db.locations.clear(), db.slots.clear(), db.backups.clear(), db.meta.delete('resetAt')]);
  await until([]);
});

describe('stored collection', () => {
  it('undoes and redoes step by step', async () => {
    await add(2);
    await add(1, 'unsorted', '2');
    await until([`1 ${key('unsorted', '2')}`, `2 ${key()}`]);
    await undo(); await until([`2 ${key()}`]);
    await undo(); await until([]);
    await redo(); await until([`2 ${key()}`]);
    await redo(); await until([`1 ${key('unsorted', '2')}`, `2 ${key()}`]);
  });
  it('never takes the same step back twice, however fast it is asked', async () => {
    await add(5);
    await add(3, 'unsorted', '2');
    await until([`3 ${key('unsorted', '2')}`, `5 ${key()}`]);
    await commit('remove', 'all', [{ qty: 3, from: key('unsorted', '2'), to: null }]);
    await until([`5 ${key()}`]);
    await Promise.all([undo(), undo()]);
    await until([`5 ${key()}`]);
    await Promise.all([undo(), undo(), undo()]);
    await until([]);
    await Promise.all([redo(), redo(), redo(), redo()]);
    await until([`5 ${key()}`]);
  });
  it('takes back what was just done, not what is on screen', async () => {
    await add(1); await until([`1 ${key()}`]);
    await add(1, 'unsorted', '2');
    expect((await undo())?.label).toBe('Fox');
    await until([`1 ${key()}`]);
  });
  it('makes no step of what changes nothing, but uses up what was scanned', async () => {
    const deck = await saveLocation({ kind: 'deck', name: 'Elves' });
    await vi.waitFor(() => expect(useCollection.getState().places.has(deck)).toBe(true));
    await commit('edit', 'a', [], { slots: [slot(deck, 'main', 'Fox', 1)] });
    const n = await db.batches.count();
    expect(await commit('edit', 'a', [], { slots: [slot(deck, 'main', 'Fox', 1), slot(deck, 'main', 'Owl', 0)] })).toBeNull();
    await saveLocation({ ...useCollection.getState().places.get(deck)! });
    const scan = await db.scans.add({ name: 'Fox' } as never);
    expect(await commit('move', 'b', [], { scans: [scan] })).toBeNull();
    expect(await db.batches.count()).toBe(n);
    expect(await db.scans.count()).toBe(0);
  });
  it('keeps notes and categories when the number changes, and lets go of them when told to', async () => {
    const deck = await saveLocation({ kind: 'deck', name: 'Elves' }), one = () => { const { note, tag, qty } = useCollection.getState().slots[0] ?? {}; return [qty, note, tag]; }, see = (want: unknown[]) => vi.waitFor(() => expect(one()).toEqual(want));
    await commit('edit', 'a', [], { slots: [{ ...slot(deck, 'main', 'Fox', 1), note: 'For Owl', tag: 'Fun' }] }); await see([1, 'For Owl', 'Fun']);
    await commit('edit', 'b', [], { slots: [slot(deck, 'main', 'Fox', 2)] }); await see([2, 'For Owl', 'Fun']);
    await commit('edit', 'c', [], { slots: [{ ...slot(deck, 'main', 'Fox', 2), note: '' }] }); await see([2, undefined, 'Fun']);
    await undo(); await see([2, 'For Owl', 'Fun']);
    await undo(); await undo(); await redo(); await see([1, 'For Owl', 'Fun']);
    await commit('edit', 'd', [], { slots: [slot(deck, 'main', 'Fox', 0)] });
    await commit('edit', 'e', [], { slots: [slot(deck, 'main', 'Fox', 1)] }); await see([1, undefined, undefined]);
    await saveLocation({ ...useCollection.getState().places.get(deck)!, note: 'Go wide' });
    await vi.waitFor(() => expect(useCollection.getState().places.get(deck)?.note).toBe('Go wide'));
    await saveLocation({ ...useCollection.getState().places.get(deck)!, name: 'Birds', note: undefined });
    await vi.waitFor(() => expect(useCollection.getState().places.get(deck)).toMatchObject({ name: 'Birds', note: 'Go wide' }));
  });
  it('takes back a new folder, a new name and another order of decks', async () => {
    const a = await saveLocation({ kind: 'deck', name: 'Elves' }), b = await saveLocation({ kind: 'deck', name: 'Birds' });
    const see = (want: string[]) => vi.waitFor(() => expect([...useCollection.getState().places.values()].slice(1).map((l) => `${l.name} ${l.rank ?? '-'}`).sort()).toEqual(want));
    await see(['Birds -', 'Elves -']);
    await rankDecks([b, a], 'order'); await see(['Birds 0', 'Elves 1']);
    await saveLocation({ id: a, kind: 'deck', name: 'Goblins' }); await see(['Birds 0', 'Goblins 1']);
    await undo(); await see(['Birds 0', 'Elves 1']);
    await undo(); await see(['Birds -', 'Elves -']);
    await undo(); await see(['Elves -']);
  });
  it('lets quick taps count from one another', async () => {
    const see = () => useCollection.getState().tiles.reduce((n, x) => n + x.qty, 0);
    await add(1); await until([`1 ${key()}`]);
    const more = () => inTurn(async () => { await add(see()); });
    await Promise.all([more(), more(), more()]);
    await until([`8 ${key()}`]);
  });
  it('keeps the day a card came through undo', async () => {
    await add(1); await until([`1 ${key()}`]);
    const [before] = useCollection.getState().tiles;
    await commit('remove', 'x', [{ qty: 1, from: key(), to: null }]); await until([]);
    await undo(); await until([`1 ${key()}`]);
    expect(useCollection.getState().tiles[0]!.added).toBe(before!.added);
  });
  it('saves a backup before cards go, even if as many come', async () => {
    await add(2); await until([`2 ${key()}`]);
    const m = (n: number) => ({ id: `x${n}/0`, batch: `x${n}`, at: `zzzzzzzzz-000${n}-b`, qty: 1, from: null, to: key('unsorted', `1${n}`) });
    await absorb({ moves: [m(1), m(2), m(3)], batches: [1, 2, 3].map((n) => ({ id: `x${n}`, at: `zzzzzzzzz-000${n}-b`, kind: 'add' as const, label: '' })), locations: [], slots: [], resetAt: 'zzzzzzzzz-0000-b' });
    expect((await db.backups.toArray()).map((b) => b.cards)).toEqual([2]);
  });
  it('gives the same file the same import on every device, and a new one after taking it back', async () => {
    const plan = { moves: [{ qty: 3, from: null, to: key() }], locations: [], slots: [], plus: 3, minus: 0, same: 0 };
    const a = await applyPlan(plan, 'file', 'content');
    await until([`3 ${key()}`]);
    await undo(); await until([]);
    const b = await applyPlan(plan, 'file', 'content');
    await until([`3 ${key()}`]);
    expect(a).toMatch(/^import-.*-0$/);
    expect(b).toMatch(/^import-.*-1$/);
  });
  it('deletes a folder with or without its cards', async () => {
    const box = await saveLocation({ kind: 'box', name: 'Red' });
    await add(2, box);
    await until([`2 ${key(box)}`]);
    await deleteLocation(useCollection.getState().places.get(box)!, 'keep');
    await until([`2 ${key()}`]);
    await vi.waitFor(() => expect(useCollection.getState().places.has(box)).toBe(false));
  });
  it('undoes changes to a decklist together with the cards moved', async () => {
    const deck = await saveLocation({ kind: 'deck', name: 'Elves' });
    const qty = () => useCollection.getState().slots.map((s) => `${s.qty} ${s.name}`).sort();
    const see = (want: string[]) => vi.waitFor(() => expect(qty()).toEqual(want));
    await commit('edit', 'a', [], { slots: [slot(deck, 'main', 'Fox', 1)] }); await see(['1 Fox']);
    await commit('add', 'b', [{ qty: 1, from: null, to: key(deck), name: 'Fox' }], { slots: [slot(deck, 'main', 'Fox', 3), slot(deck, 'main', 'Owl', 1)] });
    await see(['1 Owl', '3 Fox']);
    expect(useCollection.getState().decks.decks.get(deck)).toMatchObject({ want: 4, here: 1, missing: 3 });
    await undo(); await see(['1 Fox']); await until([]);
    await undo(); await see([]);
    await redo(); await see(['1 Fox']);
    await redo(); await see(['1 Owl', '3 Fox']); await until([`1 ${key(deck)}`]);
    const saved = await snapshot();
    await deleteCollection(); await see([]);
    await restore(saved); await see(['1 Owl', '3 Fox']);
    await deleteLocation(useCollection.getState().places.get(deck)!, 'keep'); await see([]);
  });
  it('brings a deleted deck back with its list, and takes a new folder away with its import', async () => {
    const deck = await saveLocation({ kind: 'deck', name: 'Elves' });
    const there = (id: string, yes: boolean) => vi.waitFor(() => expect(useCollection.getState().places.has(id)).toBe(yes));
    await commit('edit', 'a', [], { slots: [slot(deck, 'main', 'Fox', 1)] }); await there(deck, true);
    await vi.waitFor(() => expect(useCollection.getState().slots).toHaveLength(1));
    await deleteLocation(useCollection.getState().places.get(deck)!, 'keep'); await there(deck, false);
    await undo(); await there(deck, true);
    expect(useCollection.getState().places.get(deck)).toMatchObject({ name: 'Elves', code: 'EL' });
    expect(useCollection.getState().slots).toHaveLength(1);
    await redo(); await there(deck, false);
    await applyPlan({ moves: [{ qty: 1, from: null, to: key('new') }], locations: [{ id: 'new', kind: 'binder', name: 'New' }], slots: [], plus: 1, minus: 0, same: 0 }, 'file', 'folders');
    await there('new', true);
    await undo(); await there('new', false);
    await redo(); await there('new', true);
  });
  it('moves a copy only once, however fast someone taps', async () => {
    await add(2); await until([`2 ${key()}`]);
    const go = () => commit('move', 'Fox', [{ qty: 1, from: key(), to: key('box') }]);
    await Promise.all([go(), go(), go()]);
    await until([`2 ${key('box')}`]);
    // What has just arrived can go on at once, before the screen knows of it.
    await Promise.all([commit('move', 'Fox', [{ qty: 2, from: key('box'), to: key('bag') }]), commit('move', 'Fox', [{ qty: 2, from: key('bag'), to: key() }])]);
    await until([`2 ${key()}`]);
  });
  it('uses up scanned entries together with the change', async () => {
    const scan = await db.scans.add({ at: 1 } as never);
    await commit('add', 'Fox', [{ qty: 1, from: null, to: key() }], { scans: [scan] });
    const pile = async () => (await db.scans.toArray()).filter((x) => !x.used).length;
    expect(await pile()).toBe(0);
    await undo(); expect(await pile()).toBe(1);
    await redo(); expect(await pile()).toBe(0);
    await db.scans.clear();
  });
  it('knows cards by their plain name, also from before they were renamed', async () => {
    const deck = await saveLocation({ kind: 'deck', name: 'Elves' });
    await commit('add', 'a', [{ qty: 1, from: null, to: key(), name: 'Fox // Fox' }], { slots: [slot(deck, 'main', 'Fox // Fox', 1)] });
    await vi.waitFor(() => expect(useCollection.getState().decks.decks.get(deck)?.rows[0]).toMatchObject({ slot: { name: 'Fox' }, pulls: [{ qty: 1 }] }));
    await commit('edit', 'b', [], { slots: [slot(deck, 'main', 'Fox', 3)] });
    await vi.waitFor(() => expect(useCollection.getState().slots.map((s) => `${s.qty} ${s.name}`)).toEqual(['3 Fox']));
  });
  it('takes over what another device did, without offering to undo it', async () => {
    const box = await saveLocation({ kind: 'box', name: 'Red' });
    await add(2, box);
    await until([`2 ${key(box)}`]);
    const at = `zzzzzzzz0-0000-other`;
    const there = { ...await snapshot(), slots: [] };
    there.batches.push({ id: 'b', at, kind: 'add', label: 'Theirs' });
    there.moves.push({ id: 'b/0', batch: 'b', at, qty: 1, from: null, to: key(box) });
    there.locations = [{ ...there.locations[0]!, at, deleted: true }];
    expect(await absorb(there)).toBe(true);
    expect(await absorb(there)).toBe(false);
    await until([`3 ${key(box)}`]);
    expect(useCollection.getState().places.get(box)!.name).toBe('Red');
    expect(useCollection.getState().undo!.label).toBe('Fox');
    // The clock has moved on past the other device.
    await add(1, box);
    expect(useCollection.getState().newest > at || (await vi.waitFor(() => { expect(useCollection.getState().newest > at).toBe(true); return true; }))).toBe(true);
  });
  it('restores and deletes for other devices, too', async () => {
    await add(2); await until([`2 ${key()}`]);
    const old = await snapshot();
    await add(5, 'unsorted', '2'); await until([`2 ${key()}`, `5 ${key('unsorted', '2')}`].sort());
    const other = { ...await snapshot(), slots: [] };
    await restore(old); await until([`2 ${key()}`]);
    await absorb(other); await until([`2 ${key()}`]);
    await deleteCollection(); await until([]);
    await absorb(other); await until([]);
    await adopt(other); await until([`2 ${key()}`, `5 ${key('unsorted', '2')}`].sort());
  });
  it('can bring a deleted collection back from its backup', async () => {
    const deck = await saveLocation({ kind: 'deck', name: 'Elves' });
    await add(4, deck);
    await until([`4 ${key(deck)}`]);
    await deleteCollection();
    await until([]);
    const [b] = await db.backups.toArray();
    expect(b!.cards).toBe(4);
    await restore(b!.data);
    await until([`4 ${key(deck)}`]);
    expect(useCollection.getState().places.get(deck)).toMatchObject({ name: 'Elves', code: 'EL' });
    // Restored entries are newer than the deletion, so other devices will not drop them.
    const reset = (await db.meta.get('resetAt'))!.value;
    expect((await db.moves.toArray()).every((m) => m.at > reset)).toBe(true);
  });
  it('accepts its own backup files only', async () => {
    await add(1);
    expect(readSnapshot(JSON.stringify(await snapshot())).moves).toHaveLength(1);
    expect(() => readSnapshot('{"app":"other"}')).toThrow();
    expect(() => readSnapshot('nonsense')).toThrow();
    // Damaged entries are found before anything makes way for them, and a newer version says so.
    const good = await snapshot();
    expect(() => readSnapshot(JSON.stringify({ ...good, moves: [{ ...good.moves[0], qty: null }] }))).toThrow('format');
    expect(() => readSnapshot(JSON.stringify({ ...good, moves: [good.moves[0], good.moves[0]] }))).toThrow('format');
    expect(() => readSnapshot(JSON.stringify({ ...good, v: 2 }))).toThrow('version');
  });
});
