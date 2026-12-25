import { describe, expect, it } from 'vitest';
import { ranged, toggled } from '../src/domain/marks.ts';

const order = [...'abcdefgh'];
const set = (p: { marks: string[] } | null) => [...(p?.marks ?? [])].sort().join('');

describe('marking a range', () => {
  it('marks everything between two cards, in both directions', () => {
    expect(set(ranged(toggled(null, 'c'), 'f', order))).toBe('cdef');
    expect(set(ranged(toggled([], 'f'), 'c', order))).toBe('cdef');
  });
  it('grows and shrinks around the same start', () => {
    const start = toggled(['h'], 'c'), far = ranged(start, 'f', order), near = ranged(far, 'd', order);
    expect(set(far)).toBe('cdefh');
    expect(set(near)).toBe('cdh');
    expect(set(ranged(near, 'a', order))).toBe('abch');
  });
  it('keeps what was marked before and counts nothing twice', () => {
    expect(set(ranged(toggled(['d', 'h'], 'c'), 'e', order))).toBe('cdeh');
  });
  it('clears a range when the first click took a mark away', () => {
    expect(set(ranged(toggled([...'abcdef'], 'b'), 'd', order))).toBe('aef');
  });
  it('needs a start that is still on the list', () => {
    expect(ranged(null, 'c', order)).toBe(null);
    expect(ranged(toggled(null, 'x'), 'c', order)).toBe(null);
  });
});
