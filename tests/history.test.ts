import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enter, leave, viewKey } from '../src/domain/path.ts';
import type { View } from '../src/store.ts';

/** As much of a browser as the history needs: entries, a position, and going back that takes a moment. */
class Browser {
  entries: unknown[] = [null]; at = 0; scrollRestoration = 'auto';
  hear: (e: { state: unknown }) => void = () => undefined;
  get state() { return structuredClone(this.entries[this.at]); }
  replaceState(s: unknown) { this.entries[this.at] = structuredClone(s); }
  pushState(s: unknown) { this.entries.splice(++this.at, Infinity, structuredClone(s)); }
  go(n: number) { setTimeout(() => { const to = this.at + n; if (to < 0 || to >= this.entries.length || !n) return; this.at = to; this.hear({ state: this.state }); }, 5); }
  get ahead() { return this.entries.length - 1 - this.at; }
}
let b: Browser, h: typeof import('../src/history.ts'), stack: View[], dead: boolean;
const all: View = { kind: 'all' }, places: View = { kind: 'places' }, deck: View = { kind: 'place', id: 'deck' }, box: View = { kind: 'place', id: 'box' };
const go = (to: View) => { stack = enter(stack, to, true); h.follow(stack, false); };
const up = () => { stack = leave(stack, true) ?? stack; h.follow(stack, false); };
const rest = () => vi.advanceTimersByTime(1000);
const top = () => (b.state as { manahoard: View[] }).manahoard.at(-1)!;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  b = new Browser();
  vi.stubGlobal('history', b);
  vi.stubGlobal('window', { addEventListener: (_: string, f: Browser['hear']) => { b.hear = f; } });
  h = await import('../src/history.ts');
  stack = [all];
  dead = false;
  h.startHistory((s, d) => { dead = d; if (s.length) stack = d ? enter(s, all, true) : s; h.follow(stack, false); });
  h.follow(stack, false);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the list of folders', () => {
  it('has nothing ahead after coming back from a deck, by the arrow or by the system', () => {
    go(places); go(deck); rest(); up(); rest();
    expect([b.ahead, h.canGoForward(), top().kind]).toEqual([0, false, 'places']);
    go(deck); rest(); b.go(-1); rest();
    expect([b.ahead, h.canGoForward(), stack.map(viewKey)]).toEqual([0, false, ['places']]);
  });
  it('has nothing ahead after a dialog either', () => {
    go(places); rest(); h.follow(stack, true); rest(); h.follow(stack, false); rest();
    expect([b.ahead, top().kind]).toEqual([0, 'places']);
  });
  it('does not make the history longer each time', () => {
    go(places);
    for (let i = 0; i < 20; i++) { go(i % 2 ? deck : box); rest(); if (i % 3) up(); else b.go(-1); rest(); }
    expect(b.entries).toHaveLength(2);
  });
  it('lets one out of the app', () => {
    go(places); go(deck); rest(); up(); rest();
    b.go(-1); rest();
    expect([b.at, stack.map(viewKey)]).toEqual([0, ['places']]);
  });
  it('leads to the cards if the system goes forward from its floor', () => {
    go(places); go(deck); rest(); up(); rest(); b.go(-1); rest(); b.go(1); rest();
    expect([dead, stack.map(viewKey), top().kind]).toEqual([true, ['places', 'all'], 'all']);
  });
});

it('goes back from a deck to the list, whatever came before', () => {
  const views = [all, places, deck, box, { kind: 'lists' }, { kind: 'catalog' }, { kind: 'scan' }] as View[];
  let n = 11;
  const next = () => (n = (n * 1103515245 + 12345) % 2147483648) >> 8;
  for (let i = 0; i < 1500; i++) {
    const what = next() % 6;
    if (what === 0) up(); else if (what === 1) b.go(-1); else if (what === 2) b.go(1); else go(views[next() % views.length]!);
    // Sometimes the next step comes while the browser is still busy.
    vi.advanceTimersByTime([0, 3, 8, 1000][next() % 4]!);
    if (next() % 5) continue;
    rest(); rest();
    expect(viewKey(top())).toBe(viewKey(stack.at(-1)!));
    expect(b.entries.length).toBeLessThanOrEqual(12);
    if (stack.at(-1)!.kind === 'places' && b.at > 0) expect(b.ahead).toBe(0);
  }
});
