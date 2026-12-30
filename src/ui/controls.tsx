import { ArrowLeft, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent, ReactNode } from 'react';
import { t } from '../i18n.ts';
import { PHONE, layer, useUi } from '../store.ts';
import { redo, undo } from './actions.ts';
import { usePull } from './gestures.ts';

/** What has just been done, and the way back. An open dialog blocks everything behind it, so it shows this itself. */
export function Toast() {
  const toast = useUi((s) => s.toast);
  if (!toast) return null;
  const { undo: way, id } = toast, hide = () => useUi.setState({ toast: null });
  // The second half of a double tap must not hit what the first one has just brought up.
  return <Note key={id} act={way && { text: t(way), go: () => { if (Date.now() - id < 350) return; hide(); void (way === 'redo' ? redo() : undo()); } }} onClose={hide}>{toast.text}</Note>;
}
/** A message that lies over the page. It always can be closed. */
export function Note({ act, onClose, children }: { act?: { text: string; go: () => void }; onClose: () => void; children: ReactNode }) {
  return <div className="toast" role="status"><span>{children}</span>{act && <button onClick={act.go}>{act.text}</button>}<button className="shut" onClick={onClose} aria-label={t('dismiss')}><X aria-hidden /></button></div>;
}

/** When the last dialog went. One that follows at once takes its place instead of coming up again. */
let left = 0;
/** A dialog on large screens, a sheet from the bottom edge on phones, which can be pulled down again. */
export function Modal({ title, wide, back, foot, onClose, children }: { title: ReactNode; wide?: boolean; /** Stays in view however far the content is scrolled. */ foot?: ReactNode; /** Shows an arrow, and is what going back does on the device as well. */ back?: () => void; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const away = useRef(onClose), backed = useRef(onClose);
  away.current = onClose;
  backed.current = back ?? onClose;
  // Closing hands the focus back to where it came from. In a field of a touch screen that would bring up the keyboard.
  const from = useRef<Element | null>(null);
  useLayoutEffect(() => {
    from.current ??= document.activeElement;
    const d = ref.current!;
    return () => { if (!(from.current instanceof HTMLInputElement && matchMedia('(pointer: coarse)').matches)) d.close(); };
  }, []);
  useEffect(() => {
    const d = ref.current!, fresh = performance.now() - left > 80 && !document.querySelector('dialog.modal[open]');
    if (!d.open) d.showModal();
    d.toggleAttribute('data-fresh', fresh);
    const gone = layer(() => backed.current());
    return () => { left = performance.now(); gone(); };
  }, []);
  usePull(ref, matchMedia(PHONE).matches, () => away.current());
  return (
    <dialog ref={ref} className={wide ? 'modal wide' : 'modal'} onCancel={(e) => { e.preventDefault(); backed.current(); }} onClose={(e) => { /* Some browsers close it without asking. */ if (e.target === ref.current) onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="modal-in">
        <header className="modal-head">{back && <button className="btn icon" onClick={back} aria-label={t('back')}><ArrowLeft /></button>}<h2>{title}</h2><button className="btn icon" onClick={onClose} aria-label={t('close')}><X /></button></header>
        <div className="modal-body">{children}</div>
        {foot && <footer className="modal-foot">{foot}</footer>}
      </div>
      <Toast />
    </dialog>
  );
}

export function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <fieldset className="seg"><legend>{label}</legend>
      <div>{options.map(([v, text]) => (
        <label key={v}><input type="radio" name={label} checked={v === value} onChange={() => onChange(v)} /><span>{text}</span></label>
      ))}</div>
    </fieldset>
  );
}

/** Own drawings for mana symbols; the original ones belong to Wizards. */
export function Mana({ text }: { text: string }) {
  return <>{text.split(/(\{[^}]+\})/).map((s, i) => {
    if (!/^\{.+\}$/.test(s)) return s;
    const v = s.slice(1, -1);
    return <span key={i} className="mana" data-c={/^[WUBRG]/.test(v) ? v[0] : undefined} title={s} role="img" aria-label={s}>{v === 'T' ? '↷' : v === 'Q' ? '↶' : v.replaceAll('/', '')}</span>;
  })}</>;
}

/** Holding a finger on something. The tap that would follow is swallowed; mice keep their context menu. */
export function useHold(onHold: () => void) {
  const now = useRef(onHold);
  now.current = onHold;
  const s = useRef<{ timer?: ReturnType<typeof setTimeout>; x: number; y: number; touch: boolean; held: boolean }>({ x: 0, y: 0, touch: false, held: false }).current;
  useEffect(() => () => clearTimeout(s.timer), [s]);
  const end = () => { clearTimeout(s.timer); /* Some browsers send the tap a moment later, others not at all. */ if (s.held) s.timer = setTimeout(() => { s.held = false; }, 400); };
  return {
    /** True for the tap that ends a hold. */ swallow: () => { const h = s.held; s.held = false; return h; },
    on: {
      onPointerDown: (e: PointerEvent) => {
        clearTimeout(s.timer);
        Object.assign(s, { x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', held: false });
        if (s.touch && e.isPrimary) s.timer = setTimeout(() => { s.held = true; navigator.vibrate?.(12); now.current(); }, 420);
      },
      onPointerMove: (e: PointerEvent) => { if (!s.held && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) clearTimeout(s.timer); },
      onPointerUp: end, onPointerCancel: end,
      onContextMenu: (e: MouseEvent) => { if (s.touch) e.preventDefault(); },
    },
  };
}
/** Whether the screen is like this, and stays informed. */
export function useMedia(q: string) {
  const [on, set] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q); const f = () => set(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [q]);
  return on;
}
export function useDebounced<T>(v: T, ms: number): T {
  const [d, set] = useState(v);
  useEffect(() => { const id = setTimeout(() => set(v), ms); return () => clearTimeout(id); }, [v, ms]);
  return d;
}
