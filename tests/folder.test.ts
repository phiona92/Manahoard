import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { commit, db, openCollection, snapshot, useCollection } from '../src/data/db.ts';
import { choose, disconnect, openFiles, pickFolder, syncNow, useSync } from '../src/data/sync.ts';
import type { State } from '../src/domain/sync.ts';

const FILE = 'Manahoard.json';
const key = (cn: string) => `aaa|${cn}|en|nonfoil|NM||unsorted`;
const add = (cn: string) => commit('add', 'Fox', [{ qty: 1, from: null, to: key(cn) }]);
const text = async () => JSON.stringify(await snapshot());
const file = (name: string, content: string) => new File([content], name);
const cards = (s: string) => (JSON.parse(s) as State).moves.map((m) => m.to!.split('|')[1]).sort();

/** A folder as the browser hands it out. */
class Folder {
  name = 'Cloud'; files = new Map<string, File>(); time = 1; locked = false;
  put(name: string, content: string) { this.files.set(name, new File([content], name, { lastModified: this.time++ })); }
  text(name: string) { return this.files.get(name)!.text(); }
  names() { return [...this.files.keys()].sort(); }
  queryPermission() { return Promise.resolve('granted'); }
  async getFileHandle(name: string, o?: { create: boolean }) {
    if (!this.files.has(name)) { if (!o?.create) throw new DOMException('', 'NotFoundError'); this.put(name, ''); }
    return {
      kind: 'file', name, getFile: async () => this.files.get(name)!,
      createWritable: async () => { let all = ''; return { write: async (s: string) => { all = s; }, close: async () => this.put(name, all), abort: async () => undefined }; },
    };
  }
  async removeEntry(name: string) { if (this.locked) throw new DOMException('', 'NoModificationAllowedError'); this.files.delete(name); }
  async *values() { for (const n of [...this.files.keys()]) yield await this.getFileHandle(n); }
}

/** What a phone holds after getting `base` and adding a card of its own. */
async function phone(base: string, cn: string) {
  const s = JSON.parse(base) as State, at = s.moves.map((m) => m.at).sort().at(-1)! + 'z', id = `phone${cn}`;
  return JSON.stringify({ ...s, batches: [...s.batches, { id, at, kind: 'add', label: '' }], moves: [...s.moves, { id: `${id}/0`, batch: id, at, qty: 1, from: null, to: key(cn) }] });
}

let f: Folder;
beforeEach(async () => {
  await openCollection();
  await disconnect();
  await Promise.all([db.moves.clear(), db.batches.clear(), db.locations.clear(), db.slots.clear(), db.backups.clear()]);
  await vi.waitFor(() => expect(useCollection.getState().stock.size).toBe(0));
  f = new Folder();
  // The browser stores a real handle; a plain object with functions cannot be cloned.
  const put = db.meta.bulkPut.bind(db.meta);
  vi.spyOn(db.meta, 'bulkPut').mockImplementation(((x: { key: string; value: string }[]) => put(x.map(({ key: k, value }) => ({ key: k, value })))) as never);
  vi.stubGlobal('showDirectoryPicker', () => Promise.resolve(f));
  return () => { vi.restoreAllMocks(); vi.unstubAllGlobals(); };
});

describe('numbered copies in the folder', () => {
  it('takes them in and removes them', async () => {
    await add('1'); await pickFolder();
    const base = await f.text(FILE);
    f.put('Manahoard 2.json', await phone(base, '2'));
    f.put('Manahoard (3).json', await phone(base, '3'));
    await syncNow();
    expect(useSync.getState().trouble).toBe(null);
    expect(f.names()).toEqual([FILE]);
    expect(cards(await f.text(FILE))).toEqual(['1', '2', '3']);
    f.put('Manahoard 2.json', await phone(base, '4'));
    await syncNow();
    expect(f.names()).toEqual([FILE]);
    expect(cards(await f.text(FILE))).toEqual(['1', '2', '3', '4']);
  });
  it('leaves other names and unreadable copies alone', async () => {
    await add('1'); await pickFolder();
    const base = await f.text(FILE);
    f.put('Manahoard alt.json', base); f.put('Manahoard 2.json', '{ broken'); f.put('Manahoard 3.json', ''); f.put('Other 2.json', base);
    await syncNow();
    expect(f.names()).toEqual(['Manahoard 2.json', 'Manahoard 3.json', 'Manahoard alt.json', FILE, 'Other 2.json'].sort());
  });
  it('removes nothing before the question about strangers is answered', async () => {
    await add('1');
    const other = await phone(JSON.stringify({ ...(await snapshot()), moves: [], batches: [] }).replace('"moves":[]', '"moves":[{"id":"x/0","batch":"x","at":"0","qty":1,"from":null,"to":"aaa|9|en|nonfoil|NM||unsorted"}]').replace('"batches":[]', '"batches":[{"id":"x","at":"0","kind":"add","label":""}]'), '2');
    f.put('Manahoard 2.json', other);
    await pickFolder();
    expect(useSync.getState().choice).not.toBe(null);
    expect(f.names()).toEqual(['Manahoard 2.json']);
    await choose('both');
    expect(f.names()).toEqual([FILE]);
    expect(cards(await f.text(FILE))).toEqual(['1', '2', '9']);
  });
  it('carries on if a copy cannot be removed', async () => {
    await add('1'); await pickFolder();
    f.locked = true;
    f.put('Manahoard 2.json', await phone(await f.text(FILE), '2'));
    await syncNow();
    expect(useSync.getState().trouble).toBe(null);
    expect(cards(await f.text(FILE))).toEqual(['1', '2']);
  });
});

describe('several files opened by hand', () => {
  it('has nothing to save if one of them knows everything', async () => {
    await add('1');
    const old = await text(), latest = await phone(old, '2');
    expect(await openFiles([file(FILE, old), file('Manahoard 2.json', latest)])).toBe('even');
  });
  it('has something to save if only all together do', async () => {
    await add('1');
    const old = await text();
    expect(await openFiles([file(FILE, await phone(old, '2')), file('Manahoard 2.json', await phone(old, '3'))])).toBe('ahead');
  });
  it('is not fooled after the question about strangers', async () => {
    await add('1');
    const a = await phone(await text(), '2'), b = await phone(await text(), '3');
    await Promise.all([db.moves.clear(), db.batches.clear()]);
    await add('8');
    expect(await openFiles([file(FILE, a), file('Manahoard 2.json', b)])).toBe(null);
    expect(await choose('file')).toBe('ahead');
  });
});
