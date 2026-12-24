import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { t } from '../i18n.ts';

/** A dialog on large screens, a sheet from the bottom edge on phones. */
export function Modal({ title, wide, onClose, children }: { title: ReactNode; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'modal wide' : 'modal'} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="modal-in">
        <header className="modal-head"><h2>{title}</h2><button className="btn icon" onClick={onClose} aria-label={t('close')}><X /></button></header>
        <div className="modal-body">{children}</div>
      </div>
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

/** A filter button with a small panel below it. */
export function Filter({ label, active, children }: { label: string; active: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const [top, setTop] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    addEventListener('pointerdown', away);
    addEventListener('keydown', key);
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div className="filter" ref={ref}>
      <button ref={button} className="btn pill" data-on={active || undefined} aria-expanded={open} onClick={(e) => { setTop(e.currentTarget.getBoundingClientRect().bottom + 6); setOpen(!open); }}>{label}</button>
      {open && <div className="pop" role="group" aria-label={label} style={{ '--top': `${top}px` } as CSSProperties}>{children(() => { setOpen(false); button.current?.focus(); })}</div>}
    </div>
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

export function useDebounced<T>(v: T, ms: number): T {
  const [d, set] = useState(v);
  useEffect(() => { const id = setTimeout(() => set(v), ms); return () => clearTimeout(id); }, [v, ms]);
  return d;
}
