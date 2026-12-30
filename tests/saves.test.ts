import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { slot } from '../src/domain/decks.ts';
import type { Board, Slot } from '../src/domain/decks.ts';
import { bringBack, changes, linesOf, saveOf, savesOf } from '../src/domain/saves.ts';

const on = (name: string, qty = 1, board: Board = 'main', x: Partial<Slot> = {}): Slot => ({ ...slot('d', board, name, qty), at: '1', ...x });
const list = fc.uniqueArray(fc.record({ name: fc.constantFrom('Fox', 'Owl', 'Elk', 'Ring', 'Forest'), qty: fc.integer({ min: 1, max: 9 }), board: fc.constantFrom<Board>('commander', 'main', 'side', 'maybe') }), { selector: (x) => `${x.board}|${x.name}` }).map((l) => l.map((x) => on(x.name, x.qty, x.board)));

describe('versions of a deck', () => {
  it('come back as they were, whatever happened since', () => fc.assert(fc.property(list, list, (then, now) => {
    const lines = linesOf(then), after = new Map(now.map((s) => [s.id, s as Pick<Slot, 'qty'>]));
    for (const s of bringBack('d', now, lines)) if (s.deleted) after.delete(s.id); else after.set(s.id, s);
    expect(new Map([...after].map(([k, s]) => [k, s.qty]))).toEqual(new Map(then.map((s) => [s.id, s.qty])));
  })));
  it('tell what has changed since', () => {
    expect(changes(linesOf([on('Fox'), on('Forest', 9)]), linesOf([on('Owl'), on('Forest', 7), on('Fox', 1, 'side')]))).toEqual({
      more: [{ name: 'Fox', qty: 1, board: 'side' }, { name: 'Owl', qty: 1, board: 'main' }], less: [{ name: 'Forest', qty: 2, board: 'main' }, { name: 'Fox', qty: 1, board: 'main' }] });
  });
  it('stand newest first and keep the printing', () => {
    const a = saveOf('d', 'First', [on('Fox', 1, 'main', { pin: { set: 'aaa', cn: '1' } })], '2026-01-01T00:00:00Z'), b = saveOf('d', '', [on('Owl')], '2026-02-01T00:00:00Z');
    const saves = savesOf([{ ...a, at: '1' }, { ...b, at: '2' }, on('Elk')], 'd');
    expect(saves.map((s) => s.title)).toEqual(['', 'First']);
    expect(bringBack('d', [], saves[1]!.lines)).toEqual([slot('d', 'main', 'Fox', 1, { set: 'aaa', cn: '1' })]);
  });
});
