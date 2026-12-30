import { create } from 'zustand';
import { FILE, isNumbered, isSyncFile, merge, newest, print, same, strangers } from '../domain/sync.ts';
import type { State } from '../domain/sync.ts';
import { stockOf } from '../domain/stock.ts';
import { absorb, adopt, db, readSnapshot, restore, snapshot, united, useCollection } from './db.ts';

/**
 * Sync through one file in a folder that OneDrive, Google Drive, iCloud Drive or any other service keeps the same
 * on all devices. Every device holds the whole collection, so a file overwritten by an older one is no loss:
 * the next device to come along puts back what is missing.
 */
interface Handle extends FileSystemDirectoryHandle {
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
}
type Picker = (o: { id?: string; mode?: 'readwrite' }) => Promise<Handle>;
const picker = () => (globalThis as { showDirectoryPicker?: Picker }).showDirectoryPicker;
export const canPickFolder = () => !!picker();

export type Trouble = 'badFile' | 'newFile' | 'gone' | 'failed';
export interface Choice { file: State; here: number; there: number; both: number; via: 'folder' | 'file' | 'link'; /** The single files behind it, if picked by hand. */ files?: State[] }
interface Sync {
  mode: 'off' | 'folder' | 'file'; folder: string;
  busy: boolean; /** The browser wants to be asked again before it opens the folder. */ asleep: boolean;
  trouble: Trouble | null; /** When this device last agreed with the file. */ last: number | null;
  /** What the file is known to hold, see `print`. */ mark: string;
  choice: Choice | null;
  /** The settings of the last visit have been read. */ known: boolean;
}
export const useSync = create<Sync>(() => ({ mode: 'off', folder: '', busy: false, asleep: false, trouble: null, last: null, mark: '', choice: null, known: false }));
const set = useSync.setState;

let handle: Handle | null = null;
/** File name to size and time when last read, to leave unchanged files alone. */
let seen = new Map<string, string>();
const stampOf = (f: File) => `${f.lastModified} ${f.size}`;
const entries = (h: Handle) => h.values() as AsyncIterable<FileSystemHandle>;
export const cardsIn = (s: State) => [...stockOf(s.moves).values()].reduce((n, x) => n + x.qty, 0);

class Unreadable extends Error { why: Trouble; constructor(why: Trouble) { super(why); this.why = why; } }
function parse(text: string): State {
  try { const d = readSnapshot(text); return { ...d, slots: d.slots ?? [] }; } catch (e) { throw new Unreadable((e as Error).message === 'version' ? 'newFile' : 'badFile'); }
}
export async function local(): Promise<State> { const s = await snapshot(); return { ...s, slots: s.slots ?? [] }; }
const remember = (mark: string) => { set({ mark, last: Date.now(), trouble: null }); return db.meta.bulkPut([{ key: 'syncMark', value: mark }, { key: 'syncLast', value: String(Date.now()) }]); };

/* ---------- a folder ---------- */

async function read(h: Handle): Promise<{ main: State | null; others: Map<string, State>; files: Map<string, string> }> {
  let main: State | null = null;
  const others = new Map<string, State>(), files = new Map<string, string>();
  for await (const f of entries(h)) {
    if (f.kind !== 'file' || !isSyncFile(f.name)) continue;
    const file = await (f as FileSystemFileHandle).getFile();
    files.set(f.name, stampOf(file));
    // Empty means that another device is just creating it.
    if (!file.size) continue;
    if (f.name === FILE) main = parse(await file.text());
    else if (seen.get(f.name) !== stampOf(file)) try { others.set(f.name, parse(await file.text())); } catch { /* not ours to judge */ }
  }
  return { main, others, files };
}
/** Numbered copies go once the main file holds all they know. Copies with any other name may be someone's own backup. */
async function tidy(h: Handle, now: State, others: Map<string, State>, files: Map<string, string>) {
  for (const [name, s] of others) {
    if (!isNumbered(name) || !same(merge(now, s), now)) continue;
    try {
      if (stampOf(await (await h.getFileHandle(name)).getFile()) !== files.get(name)) continue;
      await h.removeEntry(name);
      files.delete(name);
    } catch { /* it stays, which does no harm */ }
  }
}
const unchanged = async (h: Handle) => {
  let n = 0;
  for await (const f of entries(h)) {
    if (f.kind !== 'file' || !isSyncFile(f.name)) continue;
    n++;
    if (seen.get(f.name) !== stampOf(await (f as FileSystemFileHandle).getFile())) return false;
  }
  return seen.has(FILE) && n === seen.size;
};

async function folderRound(h: Handle): Promise<void> {
  // Someone may save while we read; then the round starts over.
  for (let i = 0; i < 3; i++) {
    if (print(await local()) === useSync.getState().mark && await unchanged(h)) return void await remember(useSync.getState().mark);
    const { main, others, files } = await read(h);
    const there = [main, ...others.values()].filter((x) => !!x).reduce<State | null>((a, b) => (a ? merge(a, b) : b), null);
    if (there) {
      const here = await local();
      if (!useSync.getState().mark && strangers(here, there)) return set({ choice: { file: there, here: cardsIn(here), there: cardsIn(there), both: cardsIn(united(here, there)), via: 'folder' } });
      await absorb(there, !useSync.getState().mark);
    }
    const now = await local();
    if (!main || !same(now, main)) {
      const target = await h.getFileHandle(FILE, { create: true });
      const before = await target.getFile();
      if (files.has(FILE) ? files.get(FILE) !== stampOf(before) : before.size > 0) continue;
      const w = await target.createWritable();
      try { await w.write(JSON.stringify(now)); await w.close(); } catch (e) { await w.abort().catch(() => undefined); throw e; }
      files.set(FILE, stampOf(await target.getFile()));
    }
    await tidy(h, now, others, files);
    seen = files;
    return void await remember(print(now));
  }
}

let again = false;
/** One round. Called often and from many places; does nothing if there is nothing to do. */
export async function syncNow(): Promise<void> {
  if (!handle || useSync.getState().choice) return;
  if (useSync.getState().busy) { again = true; return; }
  set({ busy: true });
  const h = handle;
  const round = async () => {
    try {
      if (await h.queryPermission({ mode: 'readwrite' }) !== 'granted') return set({ asleep: true });
      set({ asleep: false });
      await folderRound(h);
    } catch (e) {
      set({ trouble: e instanceof Unreadable ? e.why : (e as Error).name === 'NotFoundError' ? 'gone' : 'failed' });
    }
  };
  // Two tabs would otherwise write over each other.
  if (navigator.locks) await navigator.locks.request('manahoard.sync', round); else await round();
  set({ busy: false });
  if (again) { again = false; void syncNow(); }
}

/** Has to be called from a tap, or the browser refuses. */
export async function pickFolder(): Promise<void> {
  let h: Handle;
  try { h = await picker()!({ id: 'manahoard', mode: 'readwrite' }); } catch (e) { if ((e as Error).name !== 'AbortError') set({ trouble: 'failed' }); return; }
  handle = h;
  seen = new Map();
  await db.meta.bulkPut([{ key: 'syncMode', value: 'folder' }, { key: 'syncFolder', value: h.name, handle: h }, { key: 'syncMark', value: '' }]);
  set({ mode: 'folder', folder: h.name, mark: '', last: null, trouble: null, asleep: false, choice: null });
  await syncNow();
}
export async function wake(): Promise<void> {
  if (!handle) return;
  try { if (await handle.requestPermission({ mode: 'readwrite' }) === 'granted') await syncNow(); } catch { set({ trouble: 'failed' }); }
}

/* ---------- a file, where browsers cannot open folders ---------- */

/** Takes in one or more files. Tells whether the device now knows something the files do not. */
export async function openFiles(files: File[]): Promise<'even' | 'ahead' | null> {
  set({ busy: true, trouble: null });
  try {
    const all: State[] = [];
    for (const f of files) all.push(parse(await f.text()));
    const there = all.reduce((a, b) => merge(a, b));
    const here = await local();
    if (!useSync.getState().mark && strangers(here, there)) { set({ choice: { file: there, here: cardsIn(here), there: cardsIn(there), both: cardsIn(united(here, there)), via: 'file', files: all } }); return null; }
    return await take(there, all);
  } catch (e) {
    set({ trouble: e instanceof Unreadable ? e.why : 'failed' });
    return null;
  } finally { set({ busy: false }); }
}
async function take(there: State, files: State[]): Promise<'even' | 'ahead'> {
  await absorb(there, !useSync.getState().mark);
  await useFile();
  const now = await local();
  // One file that knows everything is enough, whatever lies next to it.
  if (files.some((f) => same(now, f))) { await remember(print(now)); return 'even'; }
  // Known to the file is what it held; the rest is waiting to be saved.
  await db.meta.bulkPut([{ key: 'syncMark', value: '-' }]);
  set({ mark: '-' });
  return 'ahead';
}
async function useFile() {
  if (useSync.getState().mode !== 'folder') { await db.meta.put({ key: 'syncMode', value: 'file' }); set({ mode: 'file' }); }
}
/** What to save, prepared ahead: a share sheet only opens right after a tap. */
export async function pack(): Promise<{ text: string; mark: string }> {
  const s = await local();
  return { text: JSON.stringify(s), mark: print(s) };
}
export async function saved(mark: string) { await useFile(); await remember(mark); }

/* ---------- all ways ---------- */

/** Pairing, if this build has it. It registers itself, so nothing here depends on it. */
export const pairing: { on: () => boolean; /** The user has said what to do with two different collections. */ answered: () => Promise<void> } = { on: () => false, answered: () => Promise.resolve() };

export async function choose(how: 'both' | 'file'): Promise<'even' | 'ahead' | null> {
  const c = useSync.getState().choice;
  if (!c) return null;
  const via = c.via, elsewhere = via === 'link' ? useSync.getState().mode !== 'off' : pairing.on();
  // Another way still holds the cards given up here and would bring them back. As a restored state the new one wins there, too.
  if (how === 'both') await absorb(c.file, true); else if (elsewhere) await restore({ app: 'manahoard', v: 1, at: '', ...c.file }); else await adopt(c.file);
  // Any mark but none: the question has been answered.
  if (via === 'link') { set({ choice: null }); await pairing.answered(); return null; }
  set({ choice: null, mark: '-' });
  if (via === 'file') return take(c.file, c.files ?? [c.file]);
  await syncNow();
  return null;
}
export async function disconnect() {
  handle = null;
  seen = new Map();
  await db.meta.bulkDelete(['syncMode', 'syncFolder', 'syncMark', 'syncLast']);
  set({ mode: 'off', folder: '', asleep: false, trouble: null, last: null, mark: '', choice: null });
}

let started = false;
/** Picks up where the last visit ended, and stays with it while the app is open. */
export async function startSync() {
  if (started) return;
  started = true;
  const [mode, folder, mark, last] = await db.meta.bulkGet(['syncMode', 'syncFolder', 'syncMark', 'syncLast']);
  handle = (folder?.handle as Handle | undefined) ?? null;
  const s = await local();
  // Until December 2026 the mark was the time of the latest change.
  if (mark && mark.value === newest(s)) mark.value = print(s);
  set({ mode: (mode?.value as Sync['mode'] | undefined) ?? 'off', folder: folder?.value ?? '', mark: mark?.value ?? '', last: last ? Number(last.value) : null, known: true });
  void syncNow();
  let timer: ReturnType<typeof setTimeout>;
  useCollection.subscribe((c, old) => {
    if (c.print === old.print || c.print === useSync.getState().mark) return;
    clearTimeout(timer);
    timer = setTimeout(() => void syncNow(), 1500);
  });
  document.addEventListener('visibilitychange', () => { if (!useSync.getState().asleep) void syncNow(); });
  setInterval(() => { if (document.visibilityState === 'visible' && !useSync.getState().asleep) void syncNow(); }, 20_000);
}
