import { ArrowLeft } from 'lucide-react';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { flushSync } from 'react-dom';
import { leave, viewKey } from '../domain/path.ts';
import { t } from '../i18n.ts';
import { keepScroll, scrolled } from '../scroll.ts';
import { canGoForward } from '../history.ts';
import { show, up, useUi } from '../store.ts';
import type { View } from '../store.ts';
import { EASE, calm, useDrag } from './gestures.ts';

/** How far the page below lags behind the one on top. */
const LAG = 0.28;
/** The edges belong to the system, which goes back and forward there by itself. */
const EDGE = 24;
let slide: (() => void) | null = null;
/** One level up, with the page sliding away on phones. */
export const goUp = () => (slide ?? up)();

/** Which view something is part of. The page underneath is not the one that is open. */
const Here = createContext<string | null>(null);
export const useHere = () => useContext(Here) ?? viewKey(useUi.getState().view);

export function BackButton() {
  return <button className="btn icon back" onClick={goUp} aria-label={t('back')} title={t('back')}><ArrowLeft /></button>;
}
/** The name of a page that belongs to the list of folders. On phones it stays in view, together with the way back. */
export const PageTitle = ({ children }: { children: ReactNode }) => <div className="page-title"><BackButton /><h2 className="title">{children}</h2></div>;

/** Remembers how far something is scrolled. `ready` once its content has its height. */
export function useKeptScroll(ref: RefObject<HTMLElement | null>, key: string | undefined, ready = true) {
  const todo = useRef(true);
  // Lists get their height step by step, so this tries again until the place exists.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!todo.current || !ready || !el || !key) return;
    const top = scrolled(key);
    el.scrollTop = top;
    if (Math.abs(el.scrollTop - top) < 2) todo.current = false;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || !key) return;
    const hear = () => { if (!todo.current) keepScroll(key, el.scrollTop); }, touch = () => { todo.current = false; };
    el.addEventListener('scroll', hear, { passive: true });
    el.addEventListener('touchstart', touch, { passive: true });
    el.addEventListener('wheel', touch, { passive: true });
    return () => { el.removeEventListener('scroll', hear); el.removeEventListener('touchstart', touch); el.removeEventListener('wheel', touch); };
  }, [ref, key]);
}
/** A scrolling page that is found again as it was left. */
export function Page({ className = '', name = 'page', children }: { className?: string; /** Tells several pages of one view apart. */ name?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useKeptScroll(ref, `${useHere()}|${name}`);
  return <div ref={ref} className={`page ${className}`}>{children}</div>;
}

/**
 * The cards or whatever else is open. On phones the page above lies underneath: a new page slides in over it,
 * and swiping to the right, anywhere on the page, uncovers it again. From the list of folders, swiping to the
 * left brings in all cards, just as the two stand side by side in the tab bar.
 */
export function Pages({ phone, below, children }: { phone: boolean; below: (v: View) => ReactNode; children: ReactNode }) {
  const { stack, quiet } = useUi(), marking = useUi((s) => s.marks !== null);
  const key = viewKey(stack.at(-1)!), parent = phone ? leave(stack, true)?.at(-1) : undefined;
  const page = useRef<HTMLElement>(null), under = useRef<HTMLDivElement>(null), shade = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<'still' | 'in' | 'drag'>('still');
  const last = useRef({ key, depth: stack.length }), byHand = useRef(false);

  const place = (x: number, w: number) => {
    page.current!.style.translate = `${x}px 0`;
    if (under.current) under.current.style.translate = `${(x / w - 1) * LAG * 100}% 0`;
    if (shade.current) shade.current.style.opacity = String(1 - x / w);
  };
  const run = (from: number, to: number, ms: number, then: () => void) => {
    const w = page.current!.offsetWidth, o = { duration: calm() ? 0 : ms, easing: EASE };
    const lag = (x: number) => `${(x / w - 1) * LAG * 100}% 0`;
    place(to, w);
    under.current?.animate([{ translate: lag(from) }, { translate: lag(to) }], o);
    shade.current?.animate([{ opacity: 1 - from / w }, { opacity: 1 - to / w }], o);
    page.current!.animate([{ translate: `${from}px 0` }, { translate: `${to}px 0` }], o).onfinish = then;
  };
  const rest = () => { setPhase('still'); if (page.current) page.current.style.translate = ''; };
  const away = (from: number) => {
    const w = page.current!.offsetWidth;
    // Everything in one go, or the old page would flash up once more.
    run(from, w, 120 + 180 * (1 - from / w), () => flushSync(() => { up(); rest(); }));
  };

  // A page opened from the one above it slides in. Where the browser has shown something itself, or while typing, nothing moves.
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { key, depth: stack.length };
    if (before.key === key) return;
    // The finger is already bringing this page in.
    const held = byHand.current;
    byHand.current = false;
    if (!phone || document.activeElement?.tagName === 'INPUT') return;
    page.current?.focus({ preventScroll: true });
    if (parent && !held && !quiet && !calm() && stack.length > before.depth && viewKey(parent) === before.key) setPhase('in');
  }, [key]);
  useLayoutEffect(() => { if (phase === 'in') run(page.current!.offsetWidth, 0, 300, rest); }, [phase === 'in']);

  const can = !!parent && phase === 'still';
  useEffect(() => {
    if (!can) return;
    slide = () => { if (calm()) return up(); flushSync(() => setPhase('drag')); away(0); };
    return () => { slide = null; };
  });
  useDrag(page, {
    axis: 'x', enabled: can && !marking,
    may: (on, at) => (at.clientX >= EDGE || stack.length === 1) && !on.closest('input, textarea, select, [data-still]'),
    // Holding a card in the meantime has begun to mark cards.
    begin: () => { if (useUi.getState().marks) return false; flushSync(() => setPhase('drag')); return true; },
    move: (by) => place(by, page.current!.offsetWidth),
    end: (done, by) => (done ? away(by) : run(by, 0, 240, rest)),
  });
  const width = () => page.current!.offsetWidth;
  useDrag(page, {
    axis: 'x', against: true, enabled: phone && key === 'places' && phase === 'still',
    may: (on, at) => (at.clientX <= width() - EDGE || !canGoForward()) && !on.closest('input, textarea, select, [data-still]'),
    begin: () => { byHand.current = true; flushSync(() => { show({ kind: 'all' }); setPhase('drag'); }); return true; },
    move: (by) => place(Math.max(0, width() - by), width()),
    end: (done, by) => { const x = Math.max(0, width() - by); if (done) run(x, 0, 120 + 180 * (x / width()), rest); else away(x); },
  });

  return (
    <div className="pages" data-phase={phase}>
      {phase !== 'still' && parent && <div className="below" ref={under} inert><Here value={viewKey(parent)}>{below(parent)}</Here></div>}
      {phase !== 'still' && parent && <div className="shade" ref={shade} />}
      <main ref={page} tabIndex={-1}>{children}</main>
    </div>
  );
}
