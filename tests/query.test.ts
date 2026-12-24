import { describe, expect, it } from 'vitest';
import { dissimilar, distance, getFilter, setFilter } from '../src/domain/query.ts';

describe('filter buttons and search text', () => {
  it('adds, replaces and removes a filter without touching the rest', () => {
    expect(setFilter('bolt', 'c', 'r')).toBe('bolt c:r');
    expect(setFilter('bolt c:r t:instant', 'c', 'ru')).toBe('bolt t:instant c:ru');
    expect(setFilter('bolt farbe:rot "exact words"', 'c', null)).toBe('bolt "exact words"');
    expect(setFilter('-c:r', 'c', 'g')).toBe('-c:r c:g');
  });
  it('reads filters under any of their names', () => {
    expect(getFilter('typ:Kreatur', 't')).toBe('Kreatur');
    expect(getFilter('-t:land', 't')).toBeNull();
  });
});

describe('similarity', () => {
  it('counts swapped neighbours as one slip', () => {
    expect(distance('solitde', 'solitude')).toBe(1);
    expect(distance('blot', 'bolt')).toBe(1);
  });
  it('ignores accents and case and accepts half a name', () => {
    expect(dissimilar('todlicher stoss', 'Tödlicher Stoß')).toBe(0);
    expect(dissimilar('zimone', 'Zimone, Quandrix Prodigy')).toBeLessThan(0.1);
  });
});
