import { useEffect, useRef, useState } from 'react';
import { ownedRows, versions } from '../data/client.ts';
import type { Versions } from '../data/client.ts';
import { deleteLocation, locationOf, saveLocation, useCollection } from '../data/db.ts';
import { fitFinish } from '../domain/scans.ts';
import { readNumber } from '../domain/number.ts';
import { deckCode, deckColor } from '../domain/import.ts';
import { CONDITIONS, FINISHES, TRAITS, inEuro, tileId } from '../domain/stock.ts';
import type { Condition, Finish, Location, LocationKind, Trait } from '../domain/stock.ts';
import { close, locale, open, show, toast, up, usePrefs, useUi } from '../store.ts';
import type { Dialog } from '../store.ts';
import { euro, num, t } from '../i18n.ts';
import { edit, editMany, marked, moveMany, moveTo, placeName, removeMany } from './actions.ts';
import type { Goal } from './actions.ts';
import { useChosen } from './Bar.tsx';
import { Modal, Seg } from './controls.tsx';
import { PrintList } from './Prints.tsx';
import { DeckMark } from './Nav.tsx';

/** As one would type it. */
const plainPrice = (n: number) => n.toFixed(2).replace('.', locale() === 'de' ? ',' : '.');
const COLOURS = [['#0b6e75', 'teal'], ['#b4480f', 'rust'], ['#4b3fa8', 'indigo'], ['#2f6b3a', 'forest'], ['#a3285a', 'berry'], ['#1f5fae', 'azure'], ['#7a5a00', 'ochre'], ['#5b4a3f', 'umber'], ['#7d2ea0', 'violet'], ['#38606b', 'slate']] as const;
/** Card languages that can be switched on in the settings. */
export const MORE_LANGUAGES = ['fr', 'it', 'es', 'pt', 'ja', 'ko', 'ru', 'zhs', 'zht'];
export const languages = () => ['en', 'de', ...MORE_LANGUAGES.filter((l) => usePrefs.getState().langs.includes(l))];
export const langName = (l: string) => new Intl.DisplayNames(locale(), { type: 'language' }).of(l === 'zhs' ? 'zh-Hans' : l === 'zht' ? 'zh-Hant' : l) ?? l;

/** How many of a pile, where nothing before the dialog has asked for that. */
function HowMany({ n, of }: { n: number; of: number }) {
  const set = (x: number) => useUi.setState({ scope: x >= of ? 'all' : x });
  return <div className="fields"><label>{t('howMany')}<span className="stepper"><button type="button" className="btn icon" disabled={n < 2} onClick={() => set(n - 1)} aria-label={t('minus1')}>−</button><output>{t('nOfM', { n: num(n), m: num(of) })}</output><button type="button" className="btn icon" disabled={n >= of} onClick={() => set(n + 1)} aria-label={t('plus1')}>+</button></span></label></div>;
}
/** The pile a dialog was opened for. Should it go meanwhile, in another tab or on another device, another one must not take its place. */
function useHeld(on: boolean, back?: Dialog) {
  const c = useChosen(), key = useRef(c?.pile.key), lost = on && !!key.current && c?.pile.key !== key.current;
  useEffect(() => { if (!lost) return; leave(back); toast(t('pileGone')); }, [lost]);
  return lost ? null : c;
}
/** Back to where the dialog was opened from. */
const leave = (back?: Dialog) => { if (back) open(back); else close(); };

/** Where to put the chosen copies. On phones one dialog offers all kinds of places. */
export function MoveDialog({ to, many, back }: { to: 'folder' | 'deck' | 'lent'; many?: boolean; back?: Dialog }) {
  const c = useHeld(!many, back);
  useUi((x) => x.marks ?? x.picks);
  const places = useCollection((x) => x.places);
  const [kind, setKind] = useState(to);
  const [name, setName] = useState('');
  if (!many && !c) return null;
  const n = many ? marked().cards : c!.n, view = useUi.getState().view;
  const now = many ? (view.kind === 'place' ? view.id : null) : c!.pile.loc;
  const fits = (l: Location) => (kind === 'deck' ? l.kind === 'deck' : kind === 'lent' ? l.kind === 'lent' : ['box', 'binder', 'unsorted'].includes(l.kind));
  const list = [...places.values()].filter(fits).sort((a, b) => placeName(a).localeCompare(placeName(b)));
  const go = async (id: Goal, place: string) => { leave(back); await (many ? moveMany(id, place) : moveTo(c!.pile, c!.n, id, place, c!.label)); };
  const make = async () => {
    const twin = list.find((l) => l.name.toLowerCase() === name.trim().toLowerCase());
    await go(twin?.id ?? locationOf({ kind: kind === 'folder' ? 'box' : kind, name }), name.trim());
  };
  const title = kind === 'lent' ? (n === 1 ? t('lend1') : t('lendN', { n: num(n) })) : n === 1 ? t('move1') : t('moveN', { n: num(n) });
  return (
    <Modal title={<>{title}{!many && <small>{c!.label}</small>}</>} back={back ? () => leave(back) : undefined} onClose={close}>
      {many && <Breakdown />}
      {back && c!.pile.qty > 1 && <HowMany n={c!.n} of={c!.pile.qty} />}
      <Seg label={t('place')} value={kind} options={[['folder', t('folders')], ['deck', t('decks')], ['lent', t('lentOut')]]} onChange={setKind} />
      <ul className="choices places">
        {list.map((l) => <li key={l.id}><button disabled={l.id === now} onClick={() => void go(l.id, placeName(l))}>{l.kind === 'deck' && <DeckMark l={l} />}<span>{placeName(l)}</span>{l.id === now && <em>{t('here')}</em>}</button></li>)}
      </ul>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void make(); }}>
        <input className="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'lent' ? t('person') : kind === 'deck' ? t('newDeck') : t('newFolder')} aria-label={kind === 'lent' ? t('person') : t('name')} maxLength={60} />
        <button className="btn primary" disabled={!name.trim()}>{kind === 'lent' ? t('lend') : t('create')}</button>
      </form>
    </Modal>
  );
}

export function CopyFields({ lang, finish, cond, traits, finishes, onChange }: { lang: string; finish: Finish; cond: Condition; traits: Trait[]; finishes?: Finish[]; onChange: (p: { lang?: string; finish?: Finish; cond?: Condition; traits?: Trait[] }) => void }) {
  return <>
    <div className="fields">
      <label>{t('langs')}<select value={lang} onChange={(e) => onChange({ lang: e.target.value })}>{[...new Set([...languages(), lang])].map((l) => <option key={l} value={l}>{langName(l)}</option>)}</select></label>
      <label>{t('condition')}<select value={cond} onChange={(e) => onChange({ cond: e.target.value as Condition })}>{CONDITIONS.map((x) => <option key={x} value={x}>{`${t(x)} (${x})`}</option>)}</select></label>
    </div>
    <Seg<Finish> label={t('finish')} value={finish} options={(finishes ?? FINISHES).map((f) => [f, t(f)])} onChange={(f) => onChange({ finish: f })} />
    <fieldset className="seg"><legend>{t('traits')}</legend><div>{TRAITS.map((x) => <button type="button" key={x} className="btn" aria-pressed={traits.includes(x)} onClick={() => onChange({ traits: traits.includes(x) ? traits.filter((y) => y !== x) : [...traits, x] })}>{t(x)}</button>)}</div></fieldset>
  </>;
}

export function EditDialog({ back }: { back?: Dialog }) {
  const c = useHeld(true, back);
  const [patch, setPatch] = useState<{ set?: string; cn?: string; lang?: string; finish?: Finish; cond?: Condition; traits?: Trait[] }>({});
  const [paid, setPaid] = useState<string | null>(null), [v, setV] = useState<Versions | null>(null), [picking, setPicking] = useState(false);
  const { cards: prefer, prices } = usePrefs(), at = c && { set: patch.set ?? c.pile.set, cn: patch.cn ?? c.pile.cn };
  useEffect(() => { if (!c) return; let live = true; void versions(c.pile.set, c.pile.cn, prefer).then((r) => { if (live) setV(r); }); return () => { live = false; }; }, [c?.pile.set, c?.pile.cn, prefer]);
  if (!c || !at) return null;
  const print = v?.prints.find((p) => p.set === at.set && p.cn === at.cn), was = c.pile.price !== undefined && inEuro(c.pile) ? plainPrice(c.pile.price) : '', price = paid === null ? undefined : paid.trim() ? readNumber(paid) : null;
  if (picking && v) return (
    <Modal title={t('changePrint')} back={() => setPicking(false)} onClose={close}>
      <PrintList prints={v.prints} name={v.name} {...at} onPick={(p) => { setPatch({ ...patch, set: p.set, cn: p.cn, finish: fitFinish(p.flags, patch.finish ?? c.pile.finish) }); setPicking(false); }} />
    </Modal>);
  const now = { lang: c.pile.lang, finish: c.pile.finish, cond: c.pile.cond, traits: c.pile.traits, ...patch };
  return (
    <Modal title={<>{t('editIt')}<small>{c.n}× {c.label}</small></>} back={back ? () => leave(back) : undefined} onClose={close}>
      {back && c.pile.qty > 1 && <HowMany n={c.n} of={c.pile.qty} />}
      {v && v.prints.length > 1 && <button type="button" className="btn full print-now" onClick={() => setPicking(true)}><span><b>{print?.setName ?? at.set.toUpperCase()}</b> {at.set.toUpperCase()} {at.cn}</span><em>{t('changePrint')}</em></button>}
      <CopyFields {...now} finishes={print && FINISHES.filter((f) => f === now.finish || fitFinish(print.flags, f) === f)} onChange={(p) => setPatch({ ...patch, ...p })} />
      {prices && <div className="fields spaced"><label>{t('paid')} ({t('paidHint')})<input className="text" inputMode="decimal" value={paid ?? was} aria-invalid={(!!paid?.trim() && (price == null || price < 0)) || undefined} onChange={(e) => setPaid(e.target.value)} /></label></div>}
      <div className="foot"><button className="btn" onClick={() => leave(back)}>{t('cancel')}</button><button className="btn primary" disabled={!!paid?.trim() && (price == null || price < 0)} onClick={() => { leave(back); void edit(c.pile, c.n, patch, c.label, paid === null || paid === was ? undefined : price); }}>{t('save')}</button></div>
    </Modal>
  );
}

/** Changes one thing about many cards; what is left alone stays as it is on each. */
/** Where the marked cards come from and what they are worth, before something happens to all of them. */
function Breakdown() {
  const { piles } = marked(), places = useCollection((s) => s.places), prices = usePrefs((s) => s.prices), [value, setValue] = useState<number | null>(null);
  const ids = [...new Set(piles.map((p) => tileId(p.stack)))].join('\n');
  useEffect(() => { let live = true; void ownedRows(ids.split('\n')).then((r) => { if (!live) return; const eur = new Map(r.flatMap((x) => (x ? [[x.id, x.eur ?? 0] as const] : []))); setValue(piles.reduce((n, p) => n + (p.stack.traits.includes('proxy') ? 0 : p.qty * (eur.get(tileId(p.stack)) ?? 0)), 0)); }); return () => { live = false; }; }, [ids]);
  const from = new Map<string, number>(), foil = piles.reduce((n, p) => n + (p.stack.finish === 'nonfoil' ? 0 : p.qty), 0);
  for (const p of piles) from.set(p.stack.loc, (from.get(p.stack.loc) ?? 0) + p.qty);
  const list = [...from].sort((a, b) => b[1] - a[1]);
  return <p className="soft breakdown">{t('fromPlaces')}: {list.slice(0, 5).map(([l, n]) => `${placeName(places.get(l))} (${num(n)})`).join(', ')}{list.length > 5 && ` +${list.length - 5}`}{foil > 0 && ` · ${t('foil')}: ${num(foil)}`}{prices && !!value && ` · ${t('valued', { v: euro(value) })}`}</p>;
}
export function EditMany() {
  const [p, set] = useState<{ lang?: string; cond?: Condition; finish?: Finish }>({}), [traits, setTraits] = useState<Partial<Record<Trait, boolean>>>({});
  const n = marked().cards;
  const field = <K extends keyof typeof p>(k: K, label: string, options: [string, string][]) => <label>{label}<select value={p[k] ?? ''} onChange={(e) => set({ ...p, [k]: e.target.value || undefined })}><option value="">{t('leaveIt')}</option>{options.map(([v, x]) => <option key={v} value={v}>{x}</option>)}</select></label>;
  return (
    <Modal title={t('editMany', { n: num(n) })} onClose={close}>
      <Breakdown />
      <div className="fields">{field('lang', t('langs'), languages().map((l) => [l, langName(l)]))}{field('cond', t('condition'), CONDITIONS.map((x) => [x, `${t(x)} (${x})`]))}{field('finish', t('finish'), FINISHES.map((x) => [x, t(x)]))}{TRAITS.map((x) => <label key={x}>{t(x)}<select value={traits[x] === undefined ? '' : traits[x] ? 'yes' : 'no'} onChange={(e) => setTraits({ ...traits, [x]: e.target.value ? e.target.value === 'yes' : undefined })}><option value="">{t('leaveIt')}</option><option value="yes">{t('yes')}</option><option value="no">{t('no')}</option></select></label>)}</div>
      <div className="foot"><button className="btn" onClick={close}>{t('cancel')}</button><button className="btn primary" disabled={!Object.values(p).some(Boolean) && !Object.values(traits).some((x) => x !== undefined)} onClick={() => { close(); void editMany({ ...Object.fromEntries(Object.entries(p).filter(([, v]) => v)), traits }); }}>{t('save')}</button></div>
    </Modal>
  );
}
export function RemoveMany() {
  const n = marked().cards;
  return <Modal title={t('removeMany', { n: num(n) })} onClose={close}><Breakdown /><p>{t('removeManyText')}</p><div className="foot"><button className="btn" onClick={close}>{t('cancel')}</button><button className="btn solid-danger" onClick={() => { close(); void removeMany(); }}>{t('removeIt')}</button></div></Modal>;
}

export function LocationDialog({ id, kind: initial = 'box' }: { id?: string; kind?: 'box' | 'deck' }) {
  const { places, stock } = useCollection();
  const old = id ? places.get(id) : undefined;
  const kind: LocationKind = old?.kind ?? initial;
  const [name, setName] = useState(old?.name ?? '');
  const [code, setCode] = useState(old?.code ?? '');
  const [color, setColor] = useState(old?.color ?? (initial === 'deck' && !old ? deckColor([...places.values()].filter((l) => l.kind === 'deck')) : undefined));
  const [ask, setAsk] = useState(false);
  const [note, setNote] = useState(old?.note ?? '');
  const [proxies, setProxies] = useState(!!old?.proxies);
  const deck = kind === 'deck';
  const inside = [...stock.values()].filter((s) => s.loc === id).reduce((n, s) => n + s.qty, 0);
  const taken = [...places.values()].filter((l) => l.kind === 'deck' && l.id !== id).map((l) => l.code ?? '');
  const saving = useRef(false);
  const save = async () => {
    // Tapped twice, there would be two of them.
    if (saving.current) return;
    saving.current = true;
    const x = await saveLocation({ id, kind, name, code, color, note, ...(kind === 'deck' ? { proxies } : {}) }).finally(() => { saving.current = false; });
    close();
    if (!id) show({ kind: 'place', id: x });
  };
  const twin = [...places.values()].some((l) => l.id !== id && l.kind !== 'unsorted' && l.name.trim().toLowerCase() === name.trim().toLowerCase());
  const remove = async (cards: 'keep' | 'remove') => { close(); const { view } = useUi.getState(); if (view.kind === 'place' && view.id === id) up(); if (await deleteLocation(old!, cards)) toast(t('delDone', { c: old!.name }), true); };
  const title = old ? t(old.kind === 'deck' ? 'editDeck' : 'editFolder') : t(deck ? 'newDeck' : 'newFolder');
  return (
    <Modal title={title} onClose={close}>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save(); }}>
        <div className="fields"><label className="wide">{t(kind === 'lent' ? 'person' : 'name')}<input className="text" autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label></div>
        {twin && <p className="soft" role="status">{t('sameName')}</p>}
        {deck && <>
          <div className="fields"><label>{t('code')}<input className="text" value={code} maxLength={2} placeholder={name.trim() ? deckCode(name, taken) : ''} onChange={(e) => setCode(e.target.value.toUpperCase())} /></label></div>
          <fieldset className="seg"><legend>{t('tabColour')}</legend><div className="swatches">{COLOURS.map(([x, tone]) => <label key={x}><input type="radio" name="colour" checked={color === x} onChange={() => setColor(x)} aria-label={t(`tone_${tone}`)} /><span style={{ background: x }}>{code || (name.trim() ? deckCode(name, taken) : '')}</span></label>)}</div></fieldset>
          <label className="check"><input type="checkbox" checked={proxies} onChange={(e) => setProxies(e.target.checked)} />{t('allowProxies')}</label>
          {old && <label className="stack">{t('note')}<textarea rows={3} maxLength={2000} value={note} placeholder={t('deckNoteHint')} onChange={(e) => setNote(e.target.value)} /></label>}
          {!old && <div className="choices"><button type="button" className="btn full" onClick={() => open({ type: 'deckImport', sold: true })}>{t('pickSold')}</button><button type="button" className="btn full" onClick={() => open({ type: 'deckImport' })}>{t('importDeckList')}</button></div>}
        </>}
        <div className="foot">
          {old && !ask && <button type="button" className="btn danger" onClick={() => (inside ? setAsk(true) : void remove('keep'))}>{t('del')}</button>}
          <span className="gap" /><button type="button" className="btn" onClick={close}>{t('cancel')}</button><button className="btn primary" disabled={!name.trim()}>{t(old ? 'save' : 'create')}</button>
        </div>
        {ask && <div className="panel bad"><p>{t('delFolder', { n: num(inside) })}</p><div className="wrap"><button type="button" className="btn" onClick={() => void remove('keep')}>{t('delKeep')}</button><button type="button" className="btn danger" onClick={() => void remove('remove')}>{t('delCards')}</button></div></div>}
      </form>
    </Modal>
  );
}
