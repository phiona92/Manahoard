import { useEffect, useState } from 'react';
import { sets } from '../data/client.ts';
import { COLORS } from '../data/schema.ts';
import { getFilter, setFilter } from '../domain/query.ts';
import { t } from '../i18n.ts';
import type { Key } from '../i18n.ts';
import { Filter } from './controls.tsx';

const TYPES = ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'planeswalker', 'land', 'battle'] as const;
const FORMATS = ['commander', 'standard', 'pioneer', 'modern', 'legacy', 'vintage', 'pauper'];

/** The buttons only write into the search text, so typing and tapping always agree. */
export function Filters({ text, onChange, ready, own }: { text: string; onChange: (s: string) => void; ready: boolean; own: boolean }) {
  const get = (k: string) => getFilter(text, k)?.toLowerCase() ?? null;
  const set = (k: string, v: string | null) => onChange(setFilter(text, k, v));
  const colour = get('c');
  const type = get('t');
  const code = get('set');
  const format = get('f');
  const known = (TYPES as readonly string[]).includes(type ?? '');
  const toggle = (l: string) => {
    const old = colour && /^[wubrg]+$/.test(colour) ? colour : '';
    const next = [...COLORS.toLowerCase()].filter((x) => (x === l ? !old.includes(x) : old.includes(x))).join('');
    set('c', next || null);
  };
  return (
    <div className="filters">
      {own && <button className="btn pill" aria-pressed={!!get('free')} onClick={() => set('frei', get('free') ? null : 'ja')}>{t('free')}</button>}
      {own && <button className="btn pill" aria-pressed={get('in') === '*'} onClick={() => set('in', get('in') === '*' ? null : '*')}>{t('inDecks')}</button>}
      <Filter label={colour ? `${t('colour')}: ${colour === 'c' ? t('colourless') : colour.toUpperCase()}` : t('colour')} active={!!colour}>
        {() => <div className="colours">
          {[...COLORS].map((l) => <button key={l} className="btn" aria-pressed={!!colour && colour !== 'c' && colour.includes(l.toLowerCase())} onClick={() => toggle(l.toLowerCase())}><span className="mana" data-c={l} aria-hidden>{l}</span>{t(l as Key)}</button>)}
          <button className="btn" aria-pressed={colour === 'c'} onClick={() => set('c', colour === 'c' ? null : 'c')}><span className="mana" aria-hidden>C</span>{t('colourless')}</button>
        </div>}
      </Filter>
      <Filter label={type ? (known ? t(type as Key) : type) : t('type')} active={!!type}>
        {(close) => <Choices value={type} options={TYPES.map((x) => [x, t(x)])} onPick={(v) => { set('t', v); close(); }} />}
      </Filter>
      <Filter label={code ? code.toUpperCase() : t('set')} active={!!code}>
        {(close) => ready && <SetList value={code} onPick={(v) => { set('set', v); close(); }} />}
      </Filter>
      <Filter label={format ? format[0]!.toUpperCase() + format.slice(1) : t('format')} active={!!format}>
        {(close) => <Choices value={format} options={FORMATS.map((x) => [x, x[0]!.toUpperCase() + x.slice(1)])} onPick={(v) => { set('f', v); close(); }} />}
      </Filter>
    </div>
  );
}

function Choices({ value, options, onPick }: { value: string | null; options: [string, string][]; onPick: (v: string | null) => void }) {
  return <ul className="choices">
    <li><button aria-pressed={!value} onClick={() => onPick(null)}>{t('any')}</button></li>
    {options.map(([v, label]) => <li key={v}><button aria-pressed={v === value} onClick={() => onPick(v)}>{label}</button></li>)}
  </ul>;
}

function SetList({ value, onPick }: { value: string | null; onPick: (v: string | null) => void }) {
  const [all, setAll] = useState<{ code: string; name: string; released: string }[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => { void sets().then(setAll); }, []);
  const s = q.trim().toLowerCase();
  const hits = (s ? all.filter((x) => x.code === s || x.name.toLowerCase().includes(s)).sort((a, b) => Number(b.code === s) - Number(a.code === s)) : all).slice(0, 60);
  return <>
    <input className="text" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('findSet')} aria-label={t('findSet')} />
    <Choices value={value} options={hits.map((x) => [x.code, `${x.name} (${x.code.toUpperCase()}, ${x.released.slice(0, 4)})`])} onPick={onPick} />
  </>;
}
