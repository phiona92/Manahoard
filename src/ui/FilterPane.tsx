import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { sets } from '../data/client.ts';
import { COLORS, FORMATS, RARITIES } from '../data/schema.ts';
import { NO_FILTERS } from '../domain/filters.ts';
import { readNumber } from '../domain/number.ts';
import type { Filters } from '../domain/filters.ts';
import { CONDITIONS, FINISHES } from '../domain/stock.ts';
import { t } from '../i18n.ts';
import type { Key } from '../i18n.ts';
import { useUi } from '../store.ts';
import { langName, languages } from './Dialogs.tsx';
import { useSets } from './useSets.ts';

const TYPES = ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'planeswalker', 'land', 'battle'] as const;
const STYLES = ['borderless', 'showcase', 'extended', 'retro', 'fullart', 'specialFoil', 'chase', 'serialized'] as const;
const flip = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
export const resetFilters = () => useUi.setState({ filters: NO_FILTERS });

const Group = ({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) => <fieldset className={wide ? 'group wide' : 'group'}><legend>{label}</legend>{children}</fieldset>;
const Chip = ({ on, set, children }: { on: boolean; set: () => void; children: ReactNode }) => <button type="button" className="btn chip" aria-pressed={on} onClick={set}>{children}</button>;

/** Every way to narrow a list down, without having to know any search commands. */
export function FilterPane({ own }: { own: boolean }) {
  const f = useUi((s) => s.filters);
  const set = (p: Partial<Filters>) => useUi.setState({ filters: { ...f, ...p } });
  const odd = (s: string) => (s.trim() && readNumber(s) === null) || undefined;
  const range = (label: string, a: 'mvMin' | 'eurMin' | 'yearMin' | 'powMin' | 'touMin', b: 'mvMax' | 'eurMax' | 'yearMax' | 'powMax' | 'touMax', step: 'numeric' | 'decimal') => (
    <Group label={label}><div className="range">
      <input className="text" inputMode={step} value={f[a]} aria-invalid={odd(f[a])} placeholder={t('from2')} aria-label={`${label}, ${t('from2')}`} onChange={(e) => set({ [a]: e.target.value })} />
      <span aria-hidden>–</span>
      <input className="text" inputMode={step} value={f[b]} aria-invalid={odd(f[b])} placeholder={t('upTo')} aria-label={`${label}, ${t('upTo')}`} onChange={(e) => set({ [b]: e.target.value })} />
    </div></Group>
  );
  return (
    <div className="pane">
      <Group label={t('colour')} wide>
        <div className="wrap">
          {[...COLORS].map((l) => <Chip key={l} on={f.colors.includes(l.toLowerCase())} set={() => set({ colors: flip(f.colors.filter((c) => c !== 'c'), l.toLowerCase()) })}><span className="mana" data-c={l} aria-hidden>{l}</span>{t(l as Key)}</Chip>)}
          <Chip on={f.colors.includes('c')} set={() => set({ colors: f.colors.includes('c') ? [] : ['c'] })}><span className="mana" aria-hidden>C</span>{t('colourless')}</Chip>
        </div>
        {f.colors.length > 0 && (f.colorMode === 'identity' || !f.colors.includes('c')) && <div className="wrap">{(['any', 'exact', 'identity'] as const).map((m) => <Chip key={m} on={f.colorMode === m} set={() => set({ colorMode: m })}>{t(`mode_${m}`)}</Chip>)}</div>}
      </Group>
      <Group label={t('type')} wide><div className="wrap">{TYPES.map((x) => <Chip key={x} on={f.types.includes(x)} set={() => set({ types: flip(f.types, x) })}>{t(x)}</Chip>)}</div></Group>
      <Group label={t('rules')}><input className="text" value={f.text} placeholder={t('rulesHint')} aria-label={t('rules')} onChange={(e) => set({ text: e.target.value })} /></Group>
      <Group label={t('set')}><SetPicker value={f.set} onPick={(v) => set({ set: v })} /></Group>
      {range(t('manaValue'), 'mvMin', 'mvMax', 'numeric')}
      {range(t('priceEur'), 'eurMin', 'eurMax', 'decimal')}
      {range(t('year'), 'yearMin', 'yearMax', 'numeric')}
      {range(t('powerN'), 'powMin', 'powMax', 'numeric')}
      {range(t('toughN'), 'touMin', 'touMax', 'numeric')}
      <Group label={t('format')}><select value={f.format} aria-label={t('format')} onChange={(e) => set({ format: e.target.value })}><option value="">{t('any')}</option>{FORMATS.map((x) => <option key={x} value={x}>{x[0]!.toUpperCase() + x.slice(1)}</option>)}</select></Group>
      <Group label={t('rarity')}><div className="wrap">{(RARITIES.slice(0, 4) as ('common' | 'uncommon' | 'rare' | 'mythic')[]).map((x) => <Chip key={x} on={f.rarity.includes(x)} set={() => set({ rarity: flip(f.rarity, x) })}>{t(x)}</Chip>)}</div></Group>
      <Group label={t('version')}><select value={f.version} aria-label={t('version')} onChange={(e) => set({ version: e.target.value })}><option value="">{t('any')}</option><option value="plain">{t('plainOnes')}</option><option value="special">{t('specialOnes')}</option>{STYLES.map((x) => <option key={x} value={x.toLowerCase()}>{t(`style_${x}`)}</option>)}</select></Group>
      {own && <>
        <Group label={t('place')}><div className="wrap">{([['', 'everywhere'], ['free', 'free'], ['decks', 'inDecks']] as const).map(([v, k]) => <Chip key={k} on={f.place === v} set={() => set({ place: v })}>{t(k)}</Chip>)}</div></Group>
        <Group label={t('finish')}><select value={f.finish} aria-label={t('finish')} onChange={(e) => set({ finish: e.target.value })}><option value="">{t('any')}</option>{FINISHES.map((x) => <option key={x} value={x}>{t(x)}</option>)}</select></Group>
        <Group label={t('langs')}><select value={f.lang} aria-label={t('langs')} onChange={(e) => set({ lang: e.target.value })}><option value="">{t('any')}</option>{[...new Set([...languages(), ...(f.lang ? [f.lang] : [])])].map((x) => <option key={x} value={x}>{langName(x)}</option>)}</select></Group>
        <Group label={t('condition')}><select value={f.cond} aria-label={t('condition')} onChange={(e) => set({ cond: e.target.value })}><option value="">{t('any')}</option>{CONDITIONS.map((x) => <option key={x} value={x}>{t(x)}</option>)}</select></Group>
        <Group label={t('atLeast')}><input className="text" inputMode="numeric" value={f.copies} aria-label={t('atLeast')} onChange={(e) => set({ copies: e.target.value })} /></Group>
      </>}
      <Group label={t('forCommander')}><div className="wrap"><Chip on={f.commander} set={() => set({ commander: !f.commander })}>{t('canLead')}</Chip><Chip on={f.gameChanger} set={() => set({ gameChanger: !f.gameChanger })}>{t('gameChanger')}</Chip></div></Group>
    </div>
  );
}

/** What is filtered for, one after the other; a tap takes it away. */
export function ActiveFilters({ own }: { own: boolean }) {
  const f = useUi((s) => s.filters), names = useSets();
  const drop = (p: Partial<Filters>) => useUi.setState({ filters: { ...f, ...p } });
  const list: [string, Partial<Filters>][] = [], n = (s: string) => readNumber(s) !== null;
  const range = (label: string, a: 'mvMin' | 'eurMin' | 'yearMin' | 'powMin' | 'touMin', b: 'mvMax' | 'eurMax' | 'yearMax' | 'powMax' | 'touMax') => { if (n(f[a]) || n(f[b])) list.push([`${label} ${n(f[a]) && n(f[b]) ? `${f[a].trim()}–${f[b].trim()}` : n(f[a]) ? `≥ ${f[a].trim()}` : `≤ ${f[b].trim()}`}`, { [a]: '', [b]: '' }]); };
  if (f.colors.length) list.push([`${f.colors.map((c) => (c === 'c' ? t('colourless') : t(c.toUpperCase() as Key))).join(', ')}${f.colorMode === 'any' ? '' : ` (${t(`mode_${f.colorMode}`)})`}`, { colors: [], colorMode: 'any' }]);
  for (const x of f.types) list.push([t(x as Key), { types: f.types.filter((y) => y !== x) }]);
  if (f.text.trim()) list.push([`„${f.text.trim()}“`, { text: '' }]);
  if (f.set) list.push([names.get(f.set)?.name ?? f.set.toUpperCase(), { set: '' }]);
  range(t('manaValue'), 'mvMin', 'mvMax'); range(t('priceEur'), 'eurMin', 'eurMax'); range(t('year'), 'yearMin', 'yearMax'); range(t('powerN'), 'powMin', 'powMax'); range(t('toughN'), 'touMin', 'touMax');
  if (f.format) list.push([f.format[0]!.toUpperCase() + f.format.slice(1), { format: '' }]);
  for (const x of f.rarity) list.push([t(x as Key), { rarity: f.rarity.filter((y) => y !== x) }]);
  if (f.version) list.push([f.version === 'plain' ? t('plainOnes') : f.version === 'special' ? t('specialOnes') : t(`style_${STYLES.find((x) => x.toLowerCase() === f.version)!}`), { version: '' }]);
  if (f.commander) list.push([t('canLead'), { commander: false }]);
  if (f.gameChanger) list.push([t('gameChanger'), { gameChanger: false }]);
  if (own) {
    if (f.place) list.push([t(f.place === 'free' ? 'free' : 'inDecks'), { place: '' }]);
    if (f.finish) list.push([t(f.finish as Key), { finish: '' }]);
    if (f.lang) list.push([langName(f.lang), { lang: '' }]);
    if (f.cond) list.push([t(f.cond as Key), { cond: '' }]);
    if (n(f.copies)) list.push([`${t('copies')} ≥ ${f.copies.trim()}`, { copies: '' }]);
  }
  return list.length ? <div className="active-filters" role="group" aria-label={t('filters')}>{list.map(([label, p]) => <button key={label} className="btn chip" onClick={() => drop(p)} aria-label={t('dropFilter', { f: label })}>{label}<X aria-hidden /></button>)}</div> : null;
}

export function SetPicker({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  const [all, setAll] = useState<{ code: string; name: string; released: string }[]>([]);
  const [q, setQ] = useState<string | null>(null);
  useEffect(() => { void sets().then(setAll).catch(() => undefined); }, []);
  const now = all.find((x) => x.code === value);
  const s = (q ?? '').trim().toLowerCase();
  const hits = (s ? all.filter((x) => x.code === s || x.name.toLowerCase().includes(s)).sort((a, b) => Number(b.code === s) - Number(a.code === s)) : all).slice(0, 30);
  if (value && q === null) return <button type="button" className="btn chip picked" aria-pressed onClick={() => { onPick(''); setQ(''); }}>{now?.name ?? value.toUpperCase()} ({value.toUpperCase()})</button>;
  return <>
    <input className="text" type="search" value={q ?? ''} placeholder={t('findSet')} aria-label={t('findSet')} onFocus={() => setQ(q ?? '')} onChange={(e) => setQ(e.target.value)} />
    {q !== null && <ul className="choices short">{hits.map((x) => <li key={x.code}><button type="button" onClick={() => { onPick(x.code); setQ(null); }}>{x.name} ({x.code.toUpperCase()}, {x.released.slice(0, 4)})</button></li>)}</ul>}
  </>;
}
