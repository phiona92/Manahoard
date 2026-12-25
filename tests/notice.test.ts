import { describe, expect, it } from 'vitest';
import { noticeFor, runsOn } from '../src/domain/notice.ts';
import type { Situation } from '../src/domain/notice.ts';

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  macFirefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0',
  android: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
};
describe('where the app runs', () => {
  it('tells browsers apart by what they do to the data', () => {
    expect(runsOn({ ua: UA.iphone, touch: 5, folders: false })).toBe('ios');
    expect(runsOn({ ua: UA.mac, touch: 5, folders: false })).toBe('ios'); // an iPad
    expect(runsOn({ ua: UA.mac, touch: 0, folders: false })).toBe('mac');
    expect(runsOn({ ua: UA.macChrome, touch: 0, folders: true })).toBe('folder');
    expect(runsOn({ ua: UA.macFirefox, touch: 0, folders: false })).toBe('other');
    expect(runsOn({ ua: UA.android, touch: 5, folders: true })).toBe('android');
  });
});

describe('the notice about lost cards', () => {
  const now = 1e12, day = 864e5;
  const at = (s: Partial<Situation>) => noticeFor({ runs: 'ios', installed: false, cards: 100, kept: false, synced: false, closed: {}, ...s }, now);
  it('comes back on Apple devices while cards are at risk', () => {
    for (const runs of ['ios', 'mac'] as const) {
      expect(at({ runs })).toBe('move');
      expect(at({ runs, closed: { move: now - 6 * day } })).toBe(null);
      expect(at({ runs, closed: { move: now - 8 * day } })).toBe('move');
      expect(at({ runs, installed: true })).toBe(null);
    }
  });
  it('asks for the app before the first card, once', () => {
    expect(at({ cards: 0 })).toBe('first');
    expect(at({ cards: 0, closed: { first: 1 } })).toBe(null);
    expect(at({ cards: 1, closed: { first: now } })).toBe('move');
  });
  it('leaves Android alone when the data is protected or not yet known to be at risk', () => {
    expect(at({ runs: 'android' })).toBe('install');
    for (const s of [{ kept: true }, { kept: null }, { cards: 0 }, { installed: true }, { closed: { install: 1 } }]) expect(at({ runs: 'android', ...s })).toBe(null);
  });
  it('suggests syncing where a folder can be picked, installed or not', () => {
    expect(at({ runs: 'folder' })).toBe('sync');
    expect(at({ runs: 'folder', installed: true, kept: true })).toBe('sync');
    for (const s of [{ synced: true }, { synced: null }, { cards: 49 }, { closed: { sync: 1 } }]) expect(at({ runs: 'folder', ...s })).toBe(null);
    expect(at({ runs: 'other' })).toBe(null);
  });
});
