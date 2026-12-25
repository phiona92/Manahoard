import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

/** The drawer curve of iOS: leaves at once and settles softly. */
export const EASE = 'cubic-bezier(.32,.72,0,1)';
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Drag {
  /** To the right, or down. */ axis: 'x' | 'y'; /** To the left or up instead. */ against?: boolean; enabled: boolean;
  /** Whether a drag may begin here. `now` takes it from the very first movement, before the browser begins to scroll. */
  may: (on: Element, at: Touch) => boolean | 'now';
  begin: () => boolean; move: (by: number) => void; /** `done` if it was far or fast enough. */ end: (done: boolean, by: number) => void;
}

/**
 * Follows a finger in one direction and leaves everything else to the browser. Touch events, because they can
 * still stop a scroll that is about to begin; mice and trackpads are left alone.
 */
export function useDrag(ref: RefObject<HTMLElement | null>, options: Drag) {
  const now = useRef(options);
  now.current = options;
  useEffect(() => {
    const el = ref.current!;
    let s: { x: number; y: number; from: number; on: boolean; eager: boolean; trail: [number, number][] } | null = null;
    const stop = (done: boolean) => { const was = s; s = null; if (was?.on) now.current.end(done, was.trail.at(-1)?.[0] ?? 0); };
    // What the finger touched may leave the page while another one takes its place. It still gets the events, but nobody above it does.
    let on: Element | null = null;
    const lost = (f: (e: TouchEvent) => void) => (e: Event) => { if (!el.contains(on)) f(e as TouchEvent); };
    const start = (e: TouchEvent) => {
      if (e.touches.length > 1) return stop(false);
      follow(e.target as Element);
      const p = e.touches[0]!, may = now.current.enabled && now.current.may(e.target as Element, p);
      s = may ? { x: p.clientX, y: p.clientY, from: 0, on: false, eager: may === 'now', trail: [] } : null;
    };
    const move = (e: TouchEvent) => {
      if (!s) return;
      const p = e.touches[0]!, way = now.current.against ? -1 : 1, dx = way * (p.clientX - s.x), dy = way * (p.clientY - s.y), [along, across] = now.current.axis === 'x' ? [dx, Math.abs(dy)] : [dy, Math.abs(dx)];
      if (!s.on) {
        if (along < 0 || across > 10) { if (Math.abs(along) + across > 3) s = null; return; }
        if (along < (s.eager ? 1 : 10) || along < 1.5 * across) return;
        if (!e.cancelable || !now.current.begin()) { s = null; return; }
        Object.assign(s, { on: true, from: along });
      }
      e.preventDefault();
      const by = Math.max(0, along - s.from);
      s.trail.push([by, e.timeStamp]);
      now.current.move(by);
    };
    const end = (e: TouchEvent) => {
      if (!s?.on) { s = null; return; }
      const by = s.trail.at(-1)![0], size = now.current.axis === 'x' ? el.offsetWidth : el.offsetHeight;
      // How fast the finger was at last, not on average: whoever slows down or turns back has changed their mind.
      const [to, at] = s.trail.at(-1)!, i = Math.min(s.trail.findIndex(([, t]) => at - t < 80), s.trail.length - 2), [b, t] = s.trail[i] ?? [to, at - 1];
      const speed = e.timeStamp - at > 100 ? 0 : (to - b) / Math.max(1, at - t);
      stop(speed > 0.25 ? by > 24 : speed > -0.1 && by > size * 0.4);
    };
    const cancel = () => stop(false);
    const lone = { touchmove: lost(move), touchend: lost(end), touchcancel: lost(cancel) };
    const follow = (next: Element | null) => {
      for (const [k, f] of Object.entries(lone)) { on?.removeEventListener(k, f); next?.addEventListener(k, f, { passive: false }); }
      on = next;
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', cancel);
    return () => { follow(null); el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', cancel); };
  }, [ref]);
}

/** Pulling a sheet down puts it away, from its head or once its content is at the top. */
export function usePull(ref: RefObject<HTMLElement | null>, enabled: boolean, away: () => void) {
  const gone = useRef(false);
  useDrag(ref, {
    axis: 'y', enabled: enabled && !gone.current,
    may: (on) => {
      if (on.closest('input, textarea, select, video, [data-still]')) return false;
      for (let x: Element | null = on; x && x !== ref.current; x = x.parentElement) if (x.scrollTop > 0) return false;
      return 'now';
    },
    begin: () => true,
    move: (by) => { ref.current!.style.translate = `0 ${by}px`; },
    end: (done, by) => {
      const el = ref.current!, to = done ? el.offsetHeight : 0;
      gone.current = done;
      const a = el.animate([{ translate: `0 ${by}px` }, { translate: `0 ${to}px` }], { duration: calm() ? 0 : done ? 200 : 260, easing: EASE });
      el.style.translate = `0 ${to}px`;
      if (done) a.onfinish = () => { away(); /* Still there? Then it wants to stay. */ setTimeout(() => { gone.current = false; if (ref.current) ref.current.style.translate = ''; }, 60); };
    },
  });
}
