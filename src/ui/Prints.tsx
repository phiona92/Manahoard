import type { ReactNode } from 'react';
import type { Versions } from '../data/client.ts';
import { euro } from '../i18n.ts';
import { usePrefs } from '../store.ts';
import { CardArt } from './CardArt.tsx';

type Print = Versions['prints'][number];
/** Printings of one card to choose from. */
export function PrintList({ prints, name, set, cn, open, onPick }: { prints: Print[]; name: string; set: string; cn: string; /** The one marked is only a guess. */ open?: boolean; onPick: (p: Print) => void }): ReactNode {
  const prices = usePrefs((s) => s.prices);
  return <ul className="versions-list">{prints.map((p) => { const on = p.set === set && p.cn === cn; return <li key={p.p}><button type="button" aria-pressed={on && !open} data-guess={(on && open) || undefined} onClick={() => onPick(p)}>
    <CardArt sid={p.sid} name={name} type="" size="thumb" img={p.img > 0} /><span><b>{p.setName}</b><span>{p.set.toUpperCase()} {p.cn} · {p.released.slice(0, 4)}{prices && p.eur !== null && ` · ${euro(p.eur)}`}</span></span></button></li>; })}</ul>;
}
