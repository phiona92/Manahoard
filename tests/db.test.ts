import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyPlan, commit, db, deleteCollection, deleteLocation, openCollection, readSnapshot, redo, restore, saveLocation, snapshot, undo, useCollection } from '../src/data/db.ts';

const key = (loc = 'unsorted', cn = '1') => `aaa|${cn}|en|nonfoil|NM||${loc}`;
const cards = () => [...useCollection.getState().stock.values()].map((s) => `${s.qty} ${s.key}`).sort();
const until = (want: string[]) => vi.waitFor(() => expect(cards()).toEqual(want));
const add = (qty: number, loc?: string, cn?: string) => commit('add', 'Fox', [{ qty, from: null, to: key(loc, cn) }]);

beforeEach(async () => {
  await openCollection();
  await Promise.all([db.moves.clear(), db.batches.clear(), db.locations.clear(), db.backups.clear()]);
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
