import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { slot } from '../src/domain/decks.ts';
import { absorb, adopt, applyPlan, commit, db, deleteCollection, deleteLocation, openCollection, readSnapshot, redo, restore, saveLocation, snapshot, undo, useCollection } from '../src/data/db.ts';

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
    expect(await db.scans.count()).toBe(0);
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
  });
});
